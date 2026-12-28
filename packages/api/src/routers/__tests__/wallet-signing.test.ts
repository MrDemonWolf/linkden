import { beforeEach, describe, expect, it, vi } from "vitest";

const env: Record<string, string | undefined> = {};
vi.mock("@linkden/env/server", () => ({ env }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { siteSettings, user } = await import("@linkden/db/schema/index");
const { appRouter } = await import("../index");
const { eq } = await import("drizzle-orm");

const admin = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);

const CERT = "-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIU\n-----END CERTIFICATE-----";
const KEY = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0B\n-----END PRIVATE KEY-----";

async function stored(key: string) {
	const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key));
	return row?.value;
}

describe("wallet.updateSigningKeys", () => {
	beforeEach(async () => {
		await db.delete(siteSettings);
		for (const k of Object.keys(env)) delete env[k];
	});

	it("stores the PEM the signer reads when the form sends base64-wrapped PEM", async () => {
		// What signing-keys-section.tsx sends: btoa(paste) / readAsDataURL payload.
		await admin.wallet.updateSigningKeys({
			signerCert: btoa(CERT),
			signerKey: btoa(KEY),
			wwdrCert: btoa(CERT),
		});
		expect(await stored("wallet_signer_cert")).toBe(CERT);
		expect(await stored("wallet_signer_key")).toBe(KEY);
		expect(await stored("wallet_wwdr_cert")).toBe(CERT);
	});

	it("rejects material the signer can never load instead of reporting green", async () => {
		await expect(
			admin.wallet.updateSigningKeys({ signerKey: btoa("not a key at all") }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message:
				"The signing key can't be used. Use an RSA private key in PEM format, not a .p12 file.",
		});
		await expect(admin.wallet.updateSigningKeys({ signerCert: btoa(KEY) })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: "The signing certificate can't be used. Use a .pem, .cer or .crt certificate.",
		});
		await expect(admin.wallet.updateSigningKeys({ wwdrCert: btoa(KEY) })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: "The Apple WWDR certificate can't be used. Use a .pem, .cer or .crt certificate.",
		});
		expect(await stored("wallet_signer_key")).toBeUndefined();
	});

	it("refuses a certificate together with its key, and stores neither", async () => {
		for (const signerCert of [`${CERT}\n${KEY}`, btoa(`${KEY}\n${CERT}`)]) {
			await expect(
				admin.wallet.updateSigningKeys({ signerCert, teamId: "ABCDE12345" }),
			).rejects.toMatchObject({
				code: "BAD_REQUEST",
				message: "That text holds more than one certificate or key. Add one to each field.",
			});
		}
		expect(await stored("wallet_signer_cert")).toBeUndefined();
		expect(await stored("wallet_team_id")).toBeUndefined();
	});

	it("allows clearing a stored value with an empty string", async () => {
		await admin.wallet.updateSigningKeys({ signerCert: CERT });
		await admin.wallet.updateSigningKeys({ signerCert: "" });
		expect(await stored("wallet_signer_cert")).toBe("");
	});
});

describe("wallet.getSigningStatus", () => {
	beforeEach(async () => {
		await db.delete(siteSettings);
		for (const k of Object.keys(env)) delete env[k];
	});

	it("flags a stored value the signer can't load (it shadows env)", async () => {
		env.WALLET_SIGNER_KEY = KEY;
		// A legacy bad row saved before write-time validation existed.
		await db.insert(siteSettings).values({ key: "wallet_signer_key", value: "garbage" });
		const status = await admin.wallet.getSigningStatus();
		expect(status.signerKey).toBe(false);
		expect(status.source.signerKey).toBe("settings");
	});

	it("reports env material as OK, including base64-wrapped PEM", async () => {
		env.WALLET_SIGNER_CERT = btoa(CERT);
		env.WALLET_SIGNER_KEY = KEY;
		const status = await admin.wallet.getSigningStatus();
		expect(status.signerCert).toBe(true);
		expect(status.signerKey).toBe(true);
		expect(status.wwdrCert).toBe(false);
	});

	it("reports an item the signer refuses, with its reason, as not usable", async () => {
		env.WALLET_SIGNER_CERT = CERT;
		env.WALLET_SIGNER_KEY = "shadowed by the saved key";
		env.WALLET_TEAM_ID = "ABCDE12345";
		await db.insert(siteSettings).values([
			{ key: "wallet_signer_key", value: KEY },
			{ key: "wallet_wwdr_cert", value: "garbage" },
			{ key: "wallet_pass_type_id", value: "pass.com.example.card" },
		]);
		const checkWalletSigning = vi.fn(() => ({
			signerKey: "otherCertificate",
			teamId: "otherTeam",
			passTypeId: "otherPassType",
		}));
		const status = await appRouter
			.createCaller({
				session: { user: { id: "u1" } },
				headers: new Headers(),
				checkWalletSigning,
			} as never)
			.wallet.getSigningStatus();

		expect(checkWalletSigning).toHaveBeenCalledWith({
			signerCertPem: CERT,
			signerKeyPem: KEY,
			wwdrCertPem: "garbage",
			teamIdentifier: "ABCDE12345",
			passTypeIdentifier: "pass.com.example.card",
		});
		expect(status).toMatchObject({
			signerCert: true,
			signerKey: false,
			wwdrCert: false,
			teamId: false,
			passTypeId: false,
		});
		// The signer's reasons, plus the format check's for the item it had none for.
		expect(status.problem).toEqual({
			signerKey: "otherCertificate",
			wwdrCert: "unreadable",
			teamId: "otherTeam",
			passTypeId: "otherPassType",
		});
		expect(JSON.stringify(status)).not.toMatch(/BEGIN|garbage/);
	});

	it("works without the signer check", async () => {
		env.WALLET_SIGNER_CERT = CERT;
		env.WALLET_SIGNER_KEY = "garbage";
		env.WALLET_TEAM_ID = "ABCDE12345";
		const status = await admin.wallet.getSigningStatus();
		expect(status).toMatchObject({
			signerCert: true,
			signerKey: false,
			wwdrCert: false,
			teamId: true,
			passTypeId: false,
		});
		// A missing item has no problem: its source says "missing".
		expect(status.problem).toEqual({ signerKey: "unreadable" });
	});
});

describe("wallet.updateConfig", () => {
	it("rejects a malformed relevantDate (Wallet refuses such a pass)", async () => {
		await expect(admin.wallet.updateConfig({ relevantDate: "next friday" })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		await admin.wallet.updateConfig({ relevantDate: "2026-10-07T18:00:00.000Z" });
		expect(await stored("wallet_relevant_date")).toBe("2026-10-07T18:00:00.000Z");
	});
});

describe("wallet.updateConfig fields", () => {
	beforeEach(async () => {
		await db.delete(siteSettings);
	});

	it("stores stripped fields and names a key that strips to nothing", async () => {
		await admin.wallet.updateConfig({
			headerFields: [{ key: "tier<b></b>", label: "<i>Tier</i>", value: "Gold" }],
		});
		expect(JSON.parse((await stored("wallet_header_fields")) ?? "[]")).toEqual([
			{ key: "tier", label: "Tier", value: "Gold" },
		]);

		await expect(
			admin.wallet.updateConfig({
				organizationName: "Acme",
				headerFields: [{ key: "<b>", label: "Tier", value: "Gold" }],
			}),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringMatching(/header field 1/),
		});
		// Nothing from the rejected save was written.
		expect(await stored("wallet_organization_name")).toBeUndefined();
	});
});

describe("wallet.getSigningKeys", () => {
	beforeEach(async () => {
		await db.delete(siteSettings);
	});

	it("reports which files are saved and never returns them", async () => {
		expect(await admin.wallet.getSigningKeys()).toEqual({
			hasSignerCert: false,
			hasSignerKey: false,
			hasWwdrCert: false,
			teamId: "",
			passTypeId: "",
		});
		await admin.wallet.updateSigningKeys({
			signerCert: CERT,
			signerKey: KEY,
			wwdrCert: CERT,
			teamId: "ABCDE12345",
			passTypeId: "pass.com.example.card",
		});
		const keys = await admin.wallet.getSigningKeys();
		expect(keys).toEqual({
			hasSignerCert: true,
			hasSignerKey: true,
			hasWwdrCert: true,
			teamId: "ABCDE12345",
			passTypeId: "pass.com.example.card",
		});
		expect(JSON.stringify(keys)).not.toMatch(/BEGIN|MIIEvQIBADANBgkqhkiG9w0B/);
	});
});

describe("wallet.generatePreview", () => {
	beforeEach(async () => {
		await db.delete(siteSettings);
		await db.delete(user);
		await db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
	});

	it("falls back to the profile and default colors", async () => {
		const preview = await admin.wallet.generatePreview();
		expect(preview.primaryFields.map((f) => f.value)).toEqual(["Ada"]);
		expect(preview.secondaryFields.map((f) => f.value)).toEqual(["ada@example.com"]);
		expect(preview.backgroundColor).toBe("#091533");
		expect(preview.showQrCode).toBe(true);
	});

	it("follows the saved toggles and color", async () => {
		await db.insert(siteSettings).values([
			{ key: "wallet_show_name", value: "false" },
			{ key: "wallet_show_qr_code", value: "false" },
			{ key: "wallet_background_color", value: "#112233" },
		]);
		const preview = await admin.wallet.generatePreview();
		expect(preview.primaryFields).toEqual([]);
		expect(preview.showQrCode).toBe(false);
		expect(preview.backgroundColor).toBe("#112233");
	});
});
