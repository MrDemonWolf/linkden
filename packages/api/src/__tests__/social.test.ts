import { beforeEach, describe, expect, it, vi } from "vitest";

// social.updateBulk: one atomic batch that upserts set networks, deletes
// cleared ones and stores the order; getPage only shows the active ones.
vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { socialNetwork } = await import("@linkden/db/schema/index");
const { appRouter } = await import("../routers/index");

const admin = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);
const visitor = appRouter.createCaller({ session: null, headers: new Headers() } as never);

describe("social.updateBulk", () => {
	it("upserts, keeps inactive URLs, and deletes cleared networks", async () => {
		await admin.social.updateBulk([
			{ slug: "github", url: "https://github.com/ada", isActive: true },
			{ slug: "x", url: "https://x.com/ada", isActive: false },
		]);
		await admin.social.updateBulk([
			{ slug: "github", url: "https://github.com/ada-l", isActive: true },
			{ slug: "x", url: "", isActive: false },
		]);
		const all = await admin.social.list();
		expect(all.map((s) => [s.slug, s.url])).toEqual([["github", "https://github.com/ada-l"]]);
		const page = await visitor.public.getPage();
		expect(page.socialNetworks.map((s) => s.slug)).toEqual(["github"]);
	});
});

describe("social.updateBulk order", () => {
	const urls = {
		github: "https://github.com/ada",
		mastodon: "https://mastodon.example/@ada",
		x: "https://x.com/ada",
		youtube: "https://youtube.com/@ada",
	};
	const row = (slug: keyof typeof urls, isActive = true) => ({ slug, url: urls[slug], isActive });
	const pageOrder = async () =>
		(await visitor.public.getPage()).socialNetworks.map((network) => network.slug);

	beforeEach(async () => {
		await db.delete(socialNetwork);
	});

	it("puts the page's links in the given order and changes nothing else", async () => {
		await admin.social.updateBulk([row("github"), row("mastodon"), row("x")]);
		const before = await admin.social.list();
		const batch = vi.spyOn(db, "batch");
		await admin.social.updateBulk({ changes: [], order: ["x", "github", "mastodon"] });
		expect(batch).toHaveBeenCalledTimes(1);
		batch.mockRestore();
		expect(await pageOrder()).toEqual(["x", "github", "mastodon"]);
		const fields = (rows: typeof before) => rows.map((r) => [r.slug, r.url, r.isActive]);
		expect(fields(await admin.social.list())).toEqual(fields(before));
	});

	it("saves changes and the order in one batch, and ignores ids with no saved row", async () => {
		await admin.social.updateBulk([row("github"), row("mastodon")]);
		const batch = vi.spyOn(db, "batch");
		await admin.social.updateBulk({
			changes: [row("x"), { slug: "mastodon", url: "", isActive: false }],
			order: ["youtube", "x", "mastodon", "github"],
		});
		expect(batch).toHaveBeenCalledTimes(1);
		batch.mockRestore();
		expect(await pageOrder()).toEqual(["x", "github"]);
		expect((await admin.social.list()).map((r) => r.slug)).toEqual(["github", "x"]);
	});

	it("puts a network added later, without an order, last", async () => {
		await admin.social.updateBulk([row("x"), row("youtube")]);
		await admin.social.updateBulk({ changes: [], order: ["youtube", "x"] });
		await admin.social.updateBulk([row("github")]);
		// An edit keeps its place.
		await admin.social.updateBulk([{ ...row("youtube"), url: "https://youtube.com/@new" }]);
		expect(await pageOrder()).toEqual(["youtube", "x", "github"]);
	});

	it("orders links with the same time by slug", async () => {
		const addedAt = new Date("2026-01-01T00:00:00Z");
		await db.insert(socialNetwork).values([
			{ ...row("x"), addedAt },
			{ ...row("github"), addedAt },
			{ ...row("mastodon"), addedAt: new Date(addedAt.getTime() - 1) },
		]);
		expect(await pageOrder()).toEqual(["mastodon", "github", "x"]);
	});

	it("refuses a repeated or unknown id and writes nothing", async () => {
		await admin.social.updateBulk([row("github"), row("x")]);
		for (const order of [
			["x", "github", "x"],
			["x", "myspace"],
		])
			await expect(
				admin.social.updateBulk({ changes: [row("youtube")], order: order as never }),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect((await admin.social.list()).map((r) => r.slug)).toEqual(["github", "x"]);
	});

	it("refuses a new address of another site and writes nothing", async () => {
		await admin.social.updateBulk([row("github")]);
		await expect(
			admin.social.updateBulk({
				changes: [row("x"), { ...row("github"), url: "https://github.com.example.org/ada" }],
				order: ["x", "github"],
			}),
		).rejects.toMatchObject({ code: "BAD_REQUEST", message: "Check your GitHub link." });
		expect((await admin.social.list()).map((r) => r.url)).toEqual([urls.github]);
	});

	it.each([
		["github", "https://example.org/ada"],
		["youtube", "https://youtube.com/?a=1"],
		["tumblr", "https://ada.dev.tumblr.com"],
	] as const)(
		"keeps a saved %s address the rule refuses, until it is removed: %s",
		async (slug, url) => {
			const old = { slug, url };
			await expect(
				admin.social.updateBulk([{ ...old, isActive: true }]),
				"as a new address",
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
			await db.insert(socialNetwork).values([old, row("x")]);
			expect(await admin.social.list()).toContainEqual(expect.objectContaining(old));
			expect((await visitor.public.getPage()).socialNetworks).toContainEqual(
				expect.objectContaining(old),
			);
			await admin.social.updateBulk({
				changes: [{ ...old, isActive: false }],
				order: ["x", slug],
			});
			await admin.social.updateBulk([{ ...old, isActive: true }]);
			expect(await pageOrder()).toEqual(["x", slug]);
			await expect(
				admin.social.updateBulk([{ ...old, url: `${url}#new`, isActive: true }]),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
			await admin.social.updateBulk([{ ...old, url: "", isActive: false }]);
			expect(await pageOrder()).toEqual(["x"]);
		},
	);

	it("is refused without a session", async () => {
		await expect(visitor.social.updateBulk({ changes: [], order: ["x"] })).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
	});
});

describe("social.list", () => {
	it("returns inactive networks too, while the public page shows active ones", async () => {
		await admin.social.updateBulk([
			{ slug: "x", url: "https://x.com/ada", isActive: false },
			{ slug: "github", url: "https://github.com/ada", isActive: true },
		]);
		const all = await admin.social.list();
		expect(all.map((s) => [s.slug, s.isActive])).toEqual([
			["github", true],
			["x", false],
		]);
		const page = await visitor.public.getPage();
		expect(page.socialNetworks.map((s) => s.slug)).toEqual(["github"]);
	});
});
