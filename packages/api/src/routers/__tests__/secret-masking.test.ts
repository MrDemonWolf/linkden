import { beforeEach, describe, expect, it, vi } from "vitest";

// Router-level guarantee behind the settings forms: they send back the masked
// value they received, so losing the mask filter would overwrite real secrets.
vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { siteSettings } = await import("@linkden/db/schema/index");
const { SECRET_MASK } = await import("@linkden/validators/settings-registry");
const { appRouter } = await import("../index");
const { eq } = await import("drizzle-orm");

const admin = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);
const anon = appRouter.createCaller({ session: null, headers: new Headers() } as never);

const API_KEY = "re_live_123";
const EMAIL_KEYS = {
	email_api_key: API_KEY,
	brevo_api_key: "xkeysib-live-123",
	cloudflare_email_token: "cf-live-123",
} as const;
const EMAIL_KEY_NAMES = Object.keys(EMAIL_KEYS) as (keyof typeof EMAIL_KEYS)[];
const SIGNER_KEY = "-----BEGIN PRIVATE KEY-----\nSECRETPEMBODY\n-----END PRIVATE KEY-----";

async function stored(key: string) {
	const [row] = await db.select().from(siteSettings).where(eq(siteSettings.key, key));
	return row?.value;
}

describe("secret settings never leave the server and survive a masked re-save", () => {
	beforeEach(async () => {
		await db.delete(siteSettings);
		await db
			.insert(siteSettings)
			.values([
				...EMAIL_KEY_NAMES.map((key) => ({ key, value: EMAIL_KEYS[key] })),
				{ key: "wallet_signer_key", value: SIGNER_KEY },
				{ key: "email_from", value: "old@example.com" },
			]);
	});

	it("masks secrets in settings.get / getAll and wallet.getConfig", async () => {
		const all = await admin.settings.getAll();
		const one = [];
		for (const key of EMAIL_KEY_NAMES) {
			expect(all[key]).toBe(SECRET_MASK);
			one.push(await admin.settings.get({ key }));
		}
		const wallet = await admin.wallet.getConfig();
		expect(wallet.wallet_signer_key).toBe(SECRET_MASK);
		expect(wallet).not.toHaveProperty("email_from");
		expect(wallet).not.toHaveProperty("email_api_key");
		for (const payload of [all, one, wallet]) {
			const text = JSON.stringify(payload);
			for (const key of Object.values(EMAIL_KEYS)) expect(text).not.toContain(key);
			expect(text).not.toContain("SECRETPEMBODY");
		}
	});

	it("ignores a re-submitted mask in update and updateBulk", async () => {
		await admin.settings.updateBulk([
			...EMAIL_KEY_NAMES.map((key) => ({ key, value: SECRET_MASK })),
			{ key: "email_from", value: "new@example.com" },
		]);
		for (const key of EMAIL_KEY_NAMES) {
			await admin.settings.update({ key, value: SECRET_MASK });
			expect(await stored(key)).toBe(EMAIL_KEYS[key]);
		}
		expect(await stored("email_from")).toBe("new@example.com");
	});

	it("keeps secrets out of backups and the public page", async () => {
		const exported = JSON.stringify(await admin.backup.export());
		const page = JSON.stringify(await anon.public.getPage());
		for (const text of [exported, page]) {
			for (const key of Object.values(EMAIL_KEYS)) expect(text).not.toContain(key);
			expect(text).not.toContain("SECRETPEMBODY");
		}
	});
});
