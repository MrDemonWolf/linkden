import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	return { db: (await createTestDb()).db };
});

const { db } = await import("@linkden/db");
const { siteSettings } = await import("@linkden/db/schema/index");
const { appRouter } = await import("../index");
const admin = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);

const withLogin = "https://ada:secret@example.com/p";
const refused = {
	code: "BAD_REQUEST",
	message: "Take out the part before the @ in this link.",
};
async function stored() {
	const rows = await db.select().from(siteSettings);
	return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}

beforeEach(async () => {
	await db.delete(siteSettings);
});

describe("web addresses in settings", () => {
	it("refuses a new address with a login and writes nothing", async () => {
		await expect(
			admin.settings.update({ key: "branding_pp_url", value: withLogin }),
		).rejects.toMatchObject(refused);
		await expect(
			admin.settings.updateBulk([
				{ key: "branding_text", value: "Ada" },
				{ key: "branding_pp_url", value: withLogin },
			]),
		).rejects.toMatchObject(refused);
		expect(await stored()).toEqual({});
	});

	it("keeps an address saved before the rule, but refuses it in another field", async () => {
		await db.insert(siteSettings).values({ key: "branding_pp_url", value: withLogin });
		await admin.settings.update({ key: "branding_pp_url", value: withLogin });
		await admin.settings.updateBulk([
			{ key: "branding_pp_url", value: withLogin },
			{ key: "branding_text", value: "Ada" },
		]);
		const saved = { branding_pp_url: withLogin, branding_text: "Ada" };
		expect(await stored()).toEqual(saved);
		await expect(
			admin.settings.updateBulk([
				{ key: "branding_pp_url", value: withLogin },
				{ key: "branding_tos_url", value: withLogin },
			]),
		).rejects.toMatchObject(refused);
		expect(await stored()).toEqual(saved);
	});

	it.each([
		"/api/images/avatar/3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e.png",
		"",
		"https://example.com",
	])("accepts %j", async (value) => {
		await admin.settings.update({ key: "avatar_url", value });
		await admin.settings.updateBulk([{ key: "seo_og_image", value }]);
		expect(await stored()).toEqual({ avatar_url: value, seo_og_image: value });
	});
});
