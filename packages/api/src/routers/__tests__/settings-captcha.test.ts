import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	return { db: (await createTestDb()).db };
});

const { db } = await import("@linkden/db");
const { siteSettings } = await import("@linkden/db/schema/index");
const { SECRET_MASK } = await import("@linkden/validators/settings-registry");
const { appRouter } = await import("../index");
const admin = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);

type Trio = [provider: string, site: string, secret: string];
const T: Trio = ["turnstile", "T-SITE", "T-SECRET"];
const H: Trio = ["hcaptcha", "H-SITE", "H-SECRET"];
const KEYS = ["captcha_provider", "captcha_site_key", "captcha_secret_key"] as const;
const store = async (trio: Trio) => {
	await db.delete(siteSettings);
	await db.insert(siteSettings).values(KEYS.map((key, i) => ({ key, value: trio[i] as string })));
};
const stored = async () => {
	const rows = await db.select().from(siteSettings);
	return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
};
const trio = async () => {
	const all = await stored();
	return KEYS.map((key) => all[key]);
};
/** As the page sends it: the service and the site key with the values it read, a secret if typed. */
const save = (to: [string, string, string?], was: string[]) =>
	admin.settings.updateBulk([
		{ key: "branding_text", value: "Ada" },
		{ key: "captcha_provider", value: to[0], was: was[0] },
		{ key: "captcha_site_key", value: to[1], was: was[1] },
		...(to[2] === undefined ? [] : [{ key: "captcha_secret_key" as const, value: to[2] }]),
	]);
const changed = {
	code: "CONFLICT",
	message: "Your spam protection settings changed in another tab or on another device.",
};

describe("the spam check's service and two keys", () => {
	beforeEach(() => store(T));

	it.each<[string, [string, string, string?]]>([
		["a typed secret", ["turnstile", "T-SITE", "T-NEW"]],
		["a site key", ["turnstile", "T-NEW"]],
		["another service", ["recaptcha", "R-SITE", "R-SECRET"]],
		["turning it off", ["none", "T-SITE"]],
	])("refuses %s read before another tab saved its own, and writes nothing", async (_, to) => {
		await store(H);
		await expect(save(to, T)).rejects.toMatchObject(changed);
		expect(await trio()).toEqual(H);
		expect(await stored()).not.toHaveProperty("branding_text");
	});

	it("refuses a write read under another site key of the same service", async () => {
		await store(["turnstile", "T-OTHER", "T-OTHER-SECRET"]);
		await expect(save(["turnstile", "T-SITE", "T-NEW"], T)).rejects.toMatchObject(changed);
		expect(await trio()).toEqual(["turnstile", "T-OTHER", "T-OTHER-SECRET"]);
	});

	it("saves when nothing changed since the read", async () => {
		await save(["turnstile", "T-SITE", "T-NEW"], T);
		expect(await trio()).toEqual(["turnstile", "T-SITE", "T-NEW"]);
		await save(H, T);
		expect(await trio()).toEqual(H);
		await save(["none", "H-SITE"], H);
		expect(await trio()).toEqual(["none", "H-SITE", "H-SECRET"]);
	});

	it("counts no row, an empty value and none as the same service, and ignores outer spaces", async () => {
		await db.delete(siteSettings);
		await save(T, ["none", ""]);
		expect(await trio()).toEqual(T);
		await store(["", " T-SITE ", "T-SECRET"]);
		await save(["turnstile", "T-SITE"], ["none", "T-SITE"]);
		expect(await trio()).toEqual(["turnstile", "T-SITE", "T-SECRET"]);
	});

	it("compares a saved site key with any outer space a paste can bring", async () => {
		await store(["turnstile", "\ufeffT-SITE\u2003", "T-SECRET"]);
		await save(["turnstile", "T-SITE"], ["turnstile", "\ufeffT-SITE\u2003"]);
		expect(await trio()).toEqual(T);
	});

	it.each([
		[[{ key: "captcha_secret_key", value: "X" }]],
		[[{ key: "captcha_site_key", value: "X" }]],
		[[{ key: "captcha_provider", value: "hcaptcha" }]],
		[
			[
				{ key: "captcha_provider", value: "hcaptcha" },
				{ key: "captcha_site_key", value: "X" },
				{ key: "captcha_secret_key", value: SECRET_MASK },
			],
		],
		[
			[
				{ key: "captcha_provider", value: "hcaptcha", was: "turnstile" },
				{ key: "captcha_site_key", value: "X", was: "T-SITE" },
			],
		],
		[
			[
				{ key: "captcha_provider", value: "none" },
				{ key: "captcha_provider", value: "hcaptcha" },
			],
		],
	] as const)("refuses a part that doesn't say what it was read beside (%j)", async (entries) => {
		await expect(admin.settings.updateBulk([...entries])).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(await trio()).toEqual(T);
	});

	it("takes all three at once, or only turning it off", async () => {
		await admin.settings.updateBulk(KEYS.map((key, i) => ({ key, value: H[i] as string })));
		expect(await trio()).toEqual(H);
		await admin.settings.update({ key: "captcha_provider", value: "none" });
		expect(await trio()).toEqual(["none", "H-SITE", "H-SECRET"]);
		await expect(
			admin.settings.update({ key: "captcha_secret_key", value: "X" }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
	});
});
