import { beforeEach, describe, expect, it, vi } from "vitest";

// The account tab blocks the magic-link switch without email or with 2FA on;
// the router enforces the same rule so the setting can't be written anyway.
vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	return { db: (await createTestDb()).db };
});

const { db } = await import("@linkden/db");
const { siteSettings, user } = await import("@linkden/db/schema/index");
const { SECRET_MASK } = await import("@linkden/validators/settings-registry");
const { eq } = await import("drizzle-orm");
const { appRouter } = await import("../index");
const { resolveEmailTransport } = await import("../../utils/email");
const { buildSettingsMap } = await import("../../utils/settings");
const admin = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);

const email = {
	email_provider: "resend",
	email_api_key: "re_test_configured",
	email_from: "owner@example.com",
};
const ACCOUNT = "0123456789abcdef0123456789abcdef";
/** What each other service needs beside the from address. */
const OTHERS: Record<string, string>[] = [
	{ email_provider: "brevo", brevo_api_key: "xkeysib-test" },
	{
		email_provider: "cloudflare",
		cloudflare_email_token: "cf-test",
		cloudflare_account_id: ACCOUNT,
	},
];
async function seed(settings: Record<string, string>) {
	await db
		.insert(siteSettings)
		.values(Object.entries(settings).map(([key, value]) => ({ key, value })));
}
async function stored(key: string) {
	return (await db.select().from(siteSettings).where(eq(siteSettings.key, key)))[0]?.value;
}

beforeEach(async () => {
	await db.delete(siteSettings);
	await db.delete(user);
	await db.insert(user).values({ id: "u1", name: "Admin", email: "admin@example.com" });
});

describe("magic-link settings policy", () => {
	it("refuses enabling without a usable email configuration", async () => {
		await expect(
			admin.settings.update({ key: "magic_link_enabled", value: "true" }),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringMatching(/Choose an email service/),
		});
		await expect(
			admin.settings.updateBulk([{ key: "magic_link_enabled", value: "true" }]),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringMatching(/Choose an email service/),
		});
		expect(await stored("magic_link_enabled")).toBeUndefined();
	});

	it("refuses enabling while two-factor is on", async () => {
		await seed(email);
		await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, "u1"));
		await expect(
			admin.settings.update({ key: "magic_link_enabled", value: "true" }),
		).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/two-factor/) });
		await expect(
			admin.settings.updateBulk([{ key: "magic_link_enabled", value: "true" }]),
		).rejects.toMatchObject({ code: "BAD_REQUEST", message: expect.stringMatching(/two-factor/) });
		expect(await stored("magic_link_enabled")).toBeUndefined();
	});

	it.each(["brevo", "cloudflare", "sendgrid"])(
		"refuses %s with only a Resend key",
		async (provider) => {
			await seed({ ...email, email_provider: provider });
			await expect(
				admin.settings.update({ key: "magic_link_enabled", value: "true" }),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
		},
	);

	it.each(OTHERS)("accepts $email_provider with its own key", async (own) => {
		await seed({ ...email, ...own });
		await admin.settings.update({ key: "magic_link_enabled", value: "true" });
		expect(await stored("magic_link_enabled")).toBe("true");
	});

	it("accepts the default Resend transport and retained credentials behind a mask", async () => {
		await seed({ ...email, email_provider: "" });
		await admin.settings.updateBulk([
			{ key: "email_api_key", value: SECRET_MASK },
			{ key: "magic_link_enabled", value: "true" },
		]);
		expect(await stored("email_api_key")).toBe(email.email_api_key);
		expect(await stored("magic_link_enabled")).toBe("true");
	});

	it("accepts email setup and magic-link enablement in either bulk order", async () => {
		await admin.settings.updateBulk([
			{ key: "magic_link_enabled", value: "true" },
			...Object.entries(email).map(([key, value]) => ({ key: key as keyof typeof email, value })),
		]);
		expect(await stored("magic_link_enabled")).toBe("true");
		expect(await stored("email_from")).toBe(email.email_from);
		// Once saved, a later request that only flips the switch uses the stored transport.
		await expect(
			admin.settings.updateBulk([{ key: "magic_link_enabled", value: "true" }]),
		).resolves.toEqual({ success: true });
	});

	it("does not treat an unsaved mask as credentials or partially save a rejected bulk request", async () => {
		await expect(
			admin.settings.updateBulk([
				{ key: "email_from", value: email.email_from },
				{ key: "email_api_key", value: SECRET_MASK },
				{ key: "magic_link_enabled", value: "true" },
			]),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect(await db.select().from(siteSettings)).toHaveLength(0);
	});

	it("checks the final bulk values rather than a key or sender being cleared", async () => {
		await seed(email);
		await expect(
			admin.settings.updateBulk([
				{ key: "email_api_key", value: "re_test_replacement" },
				{ key: "magic_link_enabled", value: "true" },
				{ key: "email_api_key", value: "" },
			]),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect(await stored("email_api_key")).toBe(email.email_api_key);
		await expect(
			admin.settings.updateBulk([
				{ key: "magic_link_enabled", value: "true" },
				{ key: "email_from", value: "" },
			]),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect(await stored("email_from")).toBe(email.email_from);
	});

	it("allows disabling magic links without email or while two-factor is on", async () => {
		await expect(
			admin.settings.updateBulk([{ key: "magic_link_enabled", value: "false" }]),
		).resolves.toEqual({ success: true });
		await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, "u1"));
		await admin.settings.update({ key: "magic_link_enabled", value: "false" });
		expect(await stored("magic_link_enabled")).toBe("false");
	});
});

describe("magic-link backup policy", () => {
	it("skips enabled magic links during two-factor without discarding other valid settings", async () => {
		await seed(email);
		await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, "u1"));
		const result = await admin.backup.import({
			mode: "merge",
			data: { settings: { magic_link_enabled: "true", profile_name: "Restored profile" } },
		});
		expect(result.skipped.settings).toBe(1);
		expect(await stored("magic_link_enabled")).toBeUndefined();
		expect(await stored("profile_name")).toBe("Restored profile");
	});

	it.each(["brevo", "cloudflare"])(
		"a merge that brings %s beside a Resend key keeps magic links off and sends nothing",
		async (provider) => {
			await seed(email);
			const fetchMock = vi.fn();
			vi.stubGlobal("fetch", fetchMock);
			const result = await admin.backup.import({
				mode: "merge",
				data: { settings: { magic_link_enabled: "true", email_provider: provider } },
			});
			expect(result.skipped.settings).toBe(1);
			expect(await stored("email_provider")).toBe(provider);
			expect(await stored("magic_link_enabled")).toBeUndefined();
			expect(await admin.settings.sendTestEmail()).toMatchObject({ result: "notSetUp" });
			expect(fetchMock).not.toHaveBeenCalled();
			vi.unstubAllGlobals();
		},
	);

	it("does not count the sender that replace removes, while retaining the secret key", async () => {
		await seed(email);
		const result = await admin.backup.import({
			mode: "replace",
			data: { settings: { magic_link_enabled: "true" } },
		});
		expect(result.skipped.settings).toBe(1);
		expect(await stored("email_api_key")).toBe(email.email_api_key);
		expect(await stored("email_from")).toBeUndefined();
		expect(await stored("magic_link_enabled")).toBeUndefined();
	});

	it("keeps an unsupported provider on replace, so its key never goes to Resend", async () => {
		await seed({ ...email, email_provider: "cloudflare" });
		const result = await admin.backup.import({
			mode: "replace",
			data: { settings: { magic_link_enabled: "true", email_from: email.email_from } },
		});
		expect(result.skipped.settings).toBe(1);
		expect(await stored("email_provider")).toBe("cloudflare");
		expect(await stored("magic_link_enabled")).toBeUndefined();
	});

	it.each(OTHERS)("keeps $email_provider on a replace that doesn't name a service", async (own) => {
		// The old Resend key is what email would fall back to.
		await seed({ ...email, ...own });
		await admin.backup.import({ mode: "replace", data: { settings: { profile_name: "Ada" } } });
		for (const [key, value] of Object.entries(own)) expect(await stored(key), key).toBe(value);

		await admin.backup.import({
			mode: "replace",
			data: { settings: { email_from: email.email_from, magic_link_enabled: "true" } },
		});
		expect(await stored("magic_link_enabled")).toBe("true");
		expect(resolveEmailTransport(await buildSettingsMap())?.provider).toBe(own.email_provider);

		// A service in the file still wins.
		await admin.backup.import({
			mode: "replace",
			data: { settings: { email_provider: "resend", email_from: email.email_from } },
		});
		expect(resolveEmailTransport(await buildSettingsMap())?.provider).toBe("resend");
	});

	it("cannot enable email by smuggling a secret into a backup", async () => {
		const result = await admin.backup.import({
			mode: "merge",
			data: { settings: { ...email, magic_link_enabled: "true" } },
		});
		expect(result.skipped.settings).toBe(2);
		expect(await stored("email_api_key")).toBeUndefined();
		expect(await stored("magic_link_enabled")).toBeUndefined();
	});
});
