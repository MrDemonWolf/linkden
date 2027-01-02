import { beforeEach, describe, expect, it, vi } from "vitest";

// blocks.publishAll: which drafts reach the page. blocks.update: the check against
// the values the editor opened with. Position, status and merged config rules live in packages/api/src/__tests__/blocks-*.test.ts.
vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { auditLog, block, siteSettings, socialNetwork } = await import("@linkden/db/schema/index");
const { MAX_BLOCKS, parseBlockConfig, validateEmbedUrl } = await import(
	"@linkden/validators/blocks"
);
const { appRouter } = await import("../index");
const { eq } = await import("drizzle-orm");

const caller = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);
const anonymous = appRouter.createCaller({ session: null, headers: new Headers() } as never);

type Row = typeof block.$inferInsert;
let position = 0;
const draft = (id: string, fields: Partial<Row> = {}): Row => ({
	id,
	type: "link",
	title: id,
	url: "https://example.com",
	position: position++,
	status: "draft",
	...fields,
});

async function published() {
	const rows = await db.select().from(block);
	return rows
		.filter((row) => row.status === "published")
		.map((row) => row.id)
		.sort();
}

beforeEach(async () => {
	await db.delete(block);
});

const row = async (id: string) => (await db.select().from(block)).find((b) => b.id === id);

describe("blocks.update with base", () => {
	const CHANGED = { code: "CONFLICT", message: "This block changed since you opened it." };

	it("writes while the changed fields still hold their old values", async () => {
		await db.insert(block).values(draft("a", { title: "Old" }));
		const saved = await caller.blocks.update({ id: "a", title: "New", base: { title: "Old" } });
		expect(saved).toMatchObject({ id: "a", title: "New", url: "https://example.com" });
	});

	it("refuses a stale base and changes nothing", async () => {
		await db.insert(block).values(draft("a", { title: "Newer" }));
		const before = await row("a");
		await expect(
			caller.blocks.update({
				id: "a",
				title: "Mine",
				url: "https://mine.example",
				base: { title: "Old", url: "https://example.com" },
			}),
		).rejects.toMatchObject(CHANGED);
		// The path that reads the row first, for a merged check, answers the same.
		await expect(
			caller.blocks.update({ id: "a", config: '{"description":"x"}', base: { config: "{}" } }),
		).rejects.toMatchObject(CHANGED);
		expect(await row("a")).toEqual(before);
	});

	it("matches every column type, and null only with null", async () => {
		const scheduledStart = new Date("2026-02-01T00:00:00.000Z");
		await db.insert(block).values(draft("a", { scheduledStart, icon: null, isEnabled: true }));
		await caller.blocks.update({
			id: "a",
			icon: "lucide:star",
			isEnabled: false,
			scheduledStart: null,
			base: { icon: null, isEnabled: true, scheduledStart: scheduledStart.toISOString() },
		} as never);
		expect(await row("a")).toMatchObject({
			icon: "lucide:star",
			isEnabled: false,
			scheduledStart: null,
		});
		await expect(
			caller.blocks.update({ id: "a", icon: "lucide:x", base: { icon: null } }),
		).rejects.toMatchObject(CHANGED);
		await expect(
			caller.blocks.update({ id: "a", scheduledStart: null, base: { scheduledStart } }),
		).rejects.toMatchObject(CHANGED);
	});

	it("doesn't mind a reorder or a change to a field outside the request", async () => {
		await db.insert(block).values([draft("a", { title: "Old" }), draft("b")]);
		await caller.blocks.reorder([
			{ id: "a", position: 1 },
			{ id: "b", position: 0 },
		]);
		await caller.blocks.toggleEnabled({ id: "a", isEnabled: false });
		await caller.blocks.update({ id: "a", title: "New", base: { title: "Old" } });
		expect(await row("a")).toMatchObject({ title: "New", isEnabled: false, position: 1 });
	});

	it("lets only one of two saves from the same base through", async () => {
		await db.insert(block).values(draft("a", { title: "Old" }));
		const results = await Promise.allSettled(
			["One", "Two"].map((title) =>
				caller.blocks.update({ id: "a", title, base: { title: "Old" } }),
			),
		);
		expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
	});

	it("writes without a base, whatever the row holds", async () => {
		await db.insert(block).values(draft("a", { title: "Newer" }));
		expect(await caller.blocks.update({ id: "a", title: "Mine" })).toMatchObject({ title: "Mine" });
	});

	it("refuses a base for other fields than the ones sent", async () => {
		await db.insert(block).values(draft("a", { title: "Old" }));
		await expect(
			caller.blocks.update({ id: "a", title: "New", base: { url: "https://example.com" } }),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		expect(await row("a")).toMatchObject({ title: "Old" });
	});

	it.each(["type first", "config first"])(
		"refuses a new type when the config changed after it was checked (%s)",
		async (order) => {
			await db.insert(block).values(draft("a", { config: "{}" }));
			const saves = [
				() => caller.blocks.update({ id: "a", type: "divider", base: { type: "link" } }),
				// Fine for a link, not for a divider.
				() =>
					caller.blocks.update({
						id: "a",
						config: '{"description":"x","style":"nope"}',
						base: { config: "{}" },
					}),
			];
			if (order === "config first") saves.reverse();
			const results = await Promise.allSettled(saves.map((save) => save()));
			const refused = results.filter((result) => result.status === "rejected");
			expect(refused).toHaveLength(1);
			expect(refused[0]?.reason).toMatchObject(CHANGED);
			const stored = await row("a");
			expect(parseBlockConfig(stored!.type as never, stored!.config).ok).toBe(true);
		},
	);

	it.each(["type first", "address first"])(
		"lets only one of two saves through when each changes one half of an embed (%s)",
		async (order) => {
			await db.insert(block).values(
				draft("a", {
					type: "embed",
					url: null,
					embedType: "youtube",
					embedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
				}),
			);
			// Each fits the stored other half, but not the other save.
			const saves = [
				() => caller.blocks.update({ id: "a", embedType: "custom" }),
				() =>
					caller.blocks.update({
						id: "a",
						embedUrl: "http://www.youtube.com/watch?v=dQw4w9WgXcQ",
					}),
			];
			if (order === "address first") saves.reverse();
			const results = await Promise.allSettled(saves.map((save) => save()));
			const refused = results.filter((result) => result.status === "rejected");
			expect(refused).toHaveLength(1);
			expect(refused[0]?.reason).toMatchObject(CHANGED);
			const stored = await row("a");
			expect(validateEmbedUrl(stored!.embedType as never, stored!.embedUrl as string)).toBe(true);
		},
	);

	it("says when the block is gone, with a base, without one and for the switch", async () => {
		const gone = { code: "NOT_FOUND", message: "This block no longer exists." };
		await expect(caller.blocks.update({ id: "x", title: "New" })).rejects.toMatchObject(gone);
		await expect(
			caller.blocks.update({ id: "x", title: "New", base: { title: "Old" } }),
		).rejects.toMatchObject(gone);
		await expect(caller.blocks.update({ id: "x", config: "{}" })).rejects.toMatchObject(gone);
		await expect(caller.blocks.toggleEnabled({ id: "x", isEnabled: false })).rejects.toMatchObject(
			gone,
		);
	});
});

describe("blocks.update schedule", () => {
	const scheduledStart = new Date("2026-02-01T00:00:00.000Z");
	const scheduledEnd = new Date("2026-03-01T00:00:00.000Z");
	const april = new Date("2026-04-01T00:00:00.000Z");
	const january = new Date("2026-01-01T00:00:00.000Z");

	it("checks one new date against the stored other one", async () => {
		await db.insert(block).values(draft("a", { scheduledStart, scheduledEnd }));
		for (const change of [{ scheduledStart: april }, { scheduledEnd: january }])
			await expect(caller.blocks.update({ id: "a", ...change })).rejects.toMatchObject({
				code: "BAD_REQUEST",
			});
		expect(await row("a")).toMatchObject({ scheduledStart, scheduledEnd });
		// Clearing the end makes the later start fine.
		await caller.blocks.update({ id: "a", scheduledStart: april, scheduledEnd: null });
		expect(await row("a")).toMatchObject({ scheduledStart: april, scheduledEnd: null });
	});

	it.each([true, false])(
		"lets only one of two saves through when each changes one half of the schedule (base: %s)",
		async (withBase) => {
			await db.insert(block).values(draft("a", { scheduledStart, scheduledEnd }));
			// Each fits the stored other half, but not the other save.
			const results = await Promise.allSettled([
				caller.blocks.update({
					id: "a",
					scheduledStart: new Date("2026-02-20T00:00:00.000Z"),
					...(withBase && { base: { scheduledStart } }),
				}),
				caller.blocks.update({
					id: "a",
					scheduledEnd: new Date("2026-02-10T00:00:00.000Z"),
					...(withBase && { base: { scheduledEnd } }),
				}),
			]);
			expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
			expect(results.find((result) => result.status === "rejected")?.reason).toMatchObject({
				code: "CONFLICT",
			});
			const stored = await row("a");
			expect(stored!.scheduledStart!.getTime()).toBeLessThan(stored!.scheduledEnd!.getTime());
		},
	);

	it("leaves an old reversed schedule alone when only the title changes", async () => {
		await db
			.insert(block)
			.values(draft("a", { scheduledStart: scheduledEnd, scheduledEnd: scheduledStart }));
		expect(await caller.blocks.update({ id: "a", title: "New" })).toMatchObject({ title: "New" });
	});
});

describe("blocks.reorder", () => {
	const positions = async () =>
		Object.fromEntries((await db.select().from(block)).map((b) => [b.id, b.position]));

	beforeEach(async () => {
		await db
			.insert(block)
			.values([
				draft("a", { position: 0 }),
				draft("b", { position: 1 }),
				draft("c", { position: 2 }),
			]);
	});

	it("refuses a place that a block outside the list holds, and moves nothing", async () => {
		for (const list of [
			[{ id: "a", position: 1 }],
			[
				{ id: "a", position: 1 },
				{ id: "b", position: 2 },
			],
		])
			await expect(caller.blocks.reorder(list)).rejects.toMatchObject({
				code: "CONFLICT",
				message: "The order of your blocks changed somewhere else. Check it, then try again.",
			});
		expect(await positions()).toEqual({ a: 0, b: 1, c: 2 });
	});

	it("keeps an order that another tab made and this one never saw", async () => {
		await db.insert(block).values([draft("d", { position: 3 }), draft("e", { position: 4 })]);
		await caller.blocks.delete({ id: "a" });
		// Tab one read B1 C2 D3 E4. Tab two swaps D and E.
		await caller.blocks.reorder([
			{ id: "e", position: 3, from: 4 },
			{ id: "d", position: 4, from: 3 },
		]);
		// Tab one, "Move to bottom" on B, from its old list: every row it passes is in the request.
		await expect(
			caller.blocks.reorder([
				{ id: "c", position: 1, from: 2 },
				{ id: "d", position: 2, from: 3 },
				{ id: "e", position: 3, from: 4 },
				{ id: "b", position: 4, from: 1 },
			]),
		).rejects.toMatchObject({
			code: "CONFLICT",
			message: "The order of your blocks changed somewhere else. Check it, then try again.",
		});
		expect(await positions()).toEqual({ b: 1, c: 2, e: 3, d: 4 });
		// "Move down" on B passes C only, so it goes through and D and E stay as tab two put them.
		await caller.blocks.reorder([
			{ id: "c", position: 1, from: 2 },
			{ id: "b", position: 2, from: 1 },
			{ id: "gone", position: 9, from: 0 },
		]);
		expect(await positions()).toEqual({ c: 1, b: 2, e: 3, d: 4 });
	});

	it("moves the listed blocks, ignores deleted ones and leaves the rest alone", async () => {
		await caller.blocks.reorder([
			{ id: "a", position: 1 },
			{ id: "b", position: 0 },
			{ id: "gone", position: 7 },
		]);
		expect(await positions()).toEqual({ a: 1, b: 0, c: 2 });
	});
});

describe("blocks.delete", () => {
	it("returns the row it took out, so that Undo can put it back", async () => {
		await db.delete(auditLog);
		const scheduledStart = new Date("2026-02-01T00:00:00.000Z");
		await db.insert(block).values([
			draft("a", {
				position: 0,
				title: "Mine",
				isEnabled: false,
				scheduledStart,
				status: "published",
			}),
			draft("b", { position: 1 }),
		]);
		const stored = await row("a");
		const { success, block: removed } = await caller.blocks.delete({ id: "a" });
		expect(success).toBe(true);
		expect(removed).toEqual(stored);
		expect(await row("a")).toBeUndefined();

		const { createdAt: _createdAt, updatedAt: _updatedAt, ...fields } = removed!;
		await caller.blocks.create({
			id: fields.id,
			type: "link",
			title: fields.title ?? undefined,
			url: fields.url ?? undefined,
			isEnabled: fields.isEnabled,
			scheduledStart: fields.scheduledStart,
			position: fields.position,
			status: fields.status as "published",
		});
		expect(await row("a")).toMatchObject(fields);

		await caller.blocks.delete({ id: "a" });
		expect(await caller.blocks.delete({ id: "a" })).toEqual({ success: true, block: null });
		// Two real deletes. The third took nothing out.
		expect(await db.$count(auditLog)).toBe(2);
	});
});

describe("one address rule", () => {
	const LOGIN = "https://user:secret@example.com";
	const login = { code: "BAD_REQUEST", message: "Take out the part before the @ in this link." };
	const shape = { code: "BAD_REQUEST", message: "Enter a web address, like https://example.com" };
	const card = (url: string, label = "Site") => JSON.stringify({ urls: [{ label, url }] });
	const UPLOAD = "/api/images/block_image/3f2b8c1e-aaaa-4bbb-8ccc-123456789abc.webp";
	const IMAGES = [
		["image", "src"],
		["link", "thumbnail"],
		["vcard", "photo"],
	] as const;

	it("refuses a new address with a login or a space", async () => {
		const create = (fields: object) =>
			caller.blocks.create({ id: "a", type: "link", position: 0, ...fields });
		await expect(create({ url: LOGIN })).rejects.toMatchObject(login);
		await expect(create({ url: "https://example.com/a b" })).rejects.toMatchObject(shape);
		await expect(create({ type: "embed", embedType: "custom", embedUrl: LOGIN })).rejects.toThrow(
			login.message,
		);
		await expect(
			create({ type: "embed", embedType: "youtube", embedUrl: "https://youtu.be/dQw4w9WgXcQ?a b" }),
		).rejects.toMatchObject(shape);
		for (const [type, key] of IMAGES)
			await expect(
				create({ type, config: JSON.stringify({ [key]: `${LOGIN}/x.png` }) }),
			).rejects.toMatchObject(login);
		expect(await db.$count(block)).toBe(0);
		// An uploaded image has a path, not a web address.
		const config = JSON.stringify({ src: UPLOAD });
		await create({ type: "image", config });
		expect(await row("a")).toMatchObject({ config });
	});

	it.each(["draft", "published"] as const)(
		"takes it back for Undo and Duplicate (%s)",
		async (status) => {
			await caller.blocks.create({ id: "a", type: "link", position: 0, url: LOGIN, status });
			expect(await row("a")).toMatchObject({ url: LOGIN, status });
			for (const [id, embedUrl] of [
				["b", LOGIN],
				["c", "http://example.com/x"],
			] as const) {
				await caller.blocks.create({
					id,
					type: "embed",
					position: 1,
					embedType: "custom",
					embedUrl,
					status,
				});
				expect(await row(id)).toMatchObject({ embedUrl, status });
			}
		},
	);

	it("refuses a new one in an update, also inside the settings, and writes nothing", async () => {
		await db
			.insert(block)
			.values([
				draft("a"),
				draft("place", { type: "location", url: null, config: "{}" }),
				draft("card", { type: "vcard", url: null, config: card("https://example.com") }),
			]);
		const before = await db.select().from(block);
		for (const change of [
			{ id: "a", url: LOGIN, base: { url: "https://example.com" } },
			{ id: "a", url: LOGIN },
			{ id: "place", config: JSON.stringify({ customLinkUrl: LOGIN }), base: { config: "{}" } },
			{ id: "card", config: card(LOGIN), base: { config: card("https://example.com") } },
		])
			await expect(caller.blocks.update(change)).rejects.toMatchObject(login);
		expect(await db.select().from(block)).toEqual(before);
	});

	it("lets a stored one be when something else changes", async () => {
		await db
			.insert(block)
			.values([
				draft("a", { url: LOGIN }),
				draft("card", { type: "vcard", url: null, config: card(LOGIN) }),
			]);
		await caller.blocks.update({ id: "a", title: "New", base: { title: "a" } });
		await caller.blocks.update({
			id: "a",
			title: "Newer",
			url: LOGIN,
			base: { title: "New", url: LOGIN },
		});
		const config = card(LOGIN, "Home");
		await caller.blocks.update({ id: "card", config, base: { config: card(LOGIN) } });
		expect(await row("a")).toMatchObject({ title: "Newer", url: LOGIN });
		expect(await row("card")).toMatchObject({ config });
	});

	it("never sends a stored login to visitors", async () => {
		await db.insert(siteSettings).values({ key: "vcard_enabled", value: "true" });
		const live = { status: "published" } as const;
		await db.insert(block).values([
			draft("link", { ...live, url: `${LOGIN}/x` }),
			draft("video", { ...live, type: "embed", embedType: "custom", embedUrl: LOGIN }),
			draft("place", {
				...live,
				type: "location",
				url: null,
				config: JSON.stringify({ customLinkUrl: LOGIN }),
			}),
			draft("card", { ...live, type: "vcard", url: null, config: card(LOGIN) }),
			...IMAGES.map(([type, key]) =>
				draft(key, { ...live, type, url: null, config: JSON.stringify({ [key]: LOGIN }) }),
			),
			draft("upload", {
				...live,
				type: "image",
				url: null,
				config: JSON.stringify({ src: UPLOAD }),
			}),
		]);
		await db
			.insert(socialNetwork)
			.values({ slug: "github", url: "https://user:secret@github.com/a", isActive: true });
		const page = await anonymous.public.getPage();
		await db.delete(siteSettings);
		await db.delete(socialNetwork);
		expect(page.blocks).toHaveLength(8);
		expect(page.blocks[0]?.url).toBe("https://example.com/x");
		expect(page.blocks[7]?.config).toBe(JSON.stringify({ src: UPLOAD }));
		expect(page.socialNetworks.map((social) => social.url)).toEqual(["https://github.com/a"]);
		expect(JSON.stringify(page)).not.toContain("secret");
	});
});

describe("blocks.create", () => {
	it("gives the last free place to one of two at the same time", async () => {
		const rows = Array.from({ length: MAX_BLOCKS - 1 }, (_, i) => draft(`block-${i}`));
		for (let i = 0; i < rows.length; i += 50) await db.insert(block).values(rows.slice(i, i + 50));
		const create = (id: string) =>
			caller.blocks.create({ id, type: "divider", position: 0, title: id });
		const results = await Promise.allSettled([create("one"), create("two")]);
		const refused = results.filter((result) => result.status === "rejected");
		expect(refused).toHaveLength(1);
		expect(refused[0]?.reason).toMatchObject({
			code: "BAD_REQUEST",
			message: `Page is limited to ${MAX_BLOCKS} blocks. Delete some, then try again.`,
		});
		expect(await db.$count(block)).toBe(MAX_BLOCKS);
	});
});

describe("blocks.publishAll", () => {
	it("adds every finished draft without input and counts the unfinished ones", async () => {
		await db
			.insert(block)
			.values([
				draft("ready"),
				draft("line", { type: "divider", url: null }),
				draft("no-address", { url: null }),
				draft("no-text", { type: "text", url: null, config: '{"body":" "}' }),
			]);
		expect(await caller.blocks.publishAll()).toEqual({ success: true, published: 2, skipped: 2 });
		expect(await published()).toEqual(["line", "ready"]);
		// The unfinished drafts are still there to finish.
		expect(await caller.blocks.hasDraft()).toEqual({ hasDraft: true });
	});

	it("adds only the drafts named in ids", async () => {
		await db
			.insert(block)
			.values([draft("a"), draft("b"), draft("c"), draft("blank", { url: null })]);
		expect(await caller.blocks.publishAll({ ids: ["a", "a", "blank", "missing"] })).toEqual({
			success: true,
			published: 1,
			skipped: 1,
		});
		expect(await published()).toEqual(["a"]);
	});

	it("adds nothing for an empty list, and never treats it as all drafts", async () => {
		await db.insert(block).values([draft("a"), draft("blank", { url: null })]);
		expect(await caller.blocks.publishAll({ ids: [] })).toEqual({
			success: true,
			published: 0,
			skipped: 0,
		});
		expect(await published()).toEqual([]);
	});

	/** Runs `change` after publishAll checked the drafts and before it writes. */
	function changeBeforeWrite(change: () => Promise<unknown>) {
		const run = db.batch.bind(db);
		return vi.spyOn(db, "batch").mockImplementationOnce((async (writes: never) => {
			await change();
			return run(writes);
		}) as never);
	}

	it("never adds a draft that lost its address between the check and the write", async () => {
		await db.insert(block).values([draft("a"), draft("b")]);
		const update = vi.spyOn(db, "update");
		const batch = changeBeforeWrite(() =>
			db.update(block).set({ url: null }).where(eq(block.id, "a")),
		);
		const result = await caller.blocks.publishAll();
		// One write by the test and one by publishAll: nothing is published and then taken back.
		expect(update).toHaveBeenCalledTimes(2);
		update.mockRestore();
		batch.mockRestore();
		expect(result).toEqual({ success: true, published: 1, skipped: 1 });
		expect(await published()).toEqual(["b"]);
	});

	it("checks a draft again when it changed between the check and the write", async () => {
		await db.insert(block).values([draft("a"), draft("b")]);
		const batch = changeBeforeWrite(() =>
			db.update(block).set({ title: "New title" }).where(eq(block.id, "a")),
		);
		const result = await caller.blocks.publishAll({ ids: ["a", "b"] });
		batch.mockRestore();
		expect(result).toEqual({ success: true, published: 2, skipped: 0 });
		expect(await published()).toEqual(["a", "b"]);
	});

	it("leaves a block alone that a restore put on the page between the check and the write", async () => {
		await db.insert(block).values([draft("a"), draft("b")]);
		const restored = { url: "https://restored.example", status: "published" } as const;
		const batch = changeBeforeWrite(() => db.update(block).set(restored).where(eq(block.id, "a")));
		const result = await caller.blocks.publishAll();
		batch.mockRestore();
		expect(result).toEqual({ success: true, published: 1, skipped: 0 });
		const [row] = await db.select().from(block).where(eq(block.id, "a"));
		expect(row).toMatchObject(restored);
	});

	it("adds drafts with long and unusual text", async () => {
		const body = `"\\\n\u0001'\u2028漢😀`.repeat(1000);
		const config = JSON.stringify({ body });
		// More than one parameter's worth, so this also covers splitting the write.
		for (let i = 0; i < 30; i++)
			await db.insert(block).values(draft(`t${i}`, { type: "text", url: null, config }));
		expect(await caller.blocks.publishAll()).toEqual({ success: true, published: 30, skipped: 0 });
	});

	it("leaves blocks already on the page alone, finished or not", async () => {
		const updatedAt = new Date("2026-01-01T00:00:00Z");
		await db
			.insert(block)
			.values([
				draft("live", { status: "published", updatedAt }),
				draft("live-blank", { status: "published", url: null, updatedAt }),
			]);
		expect(await caller.blocks.publishAll({ ids: ["live", "live-blank"] })).toEqual({
			success: true,
			published: 0,
			skipped: 0,
		});
		expect(await published()).toEqual(["live", "live-blank"]);
		for (const row of await db.select().from(block)) expect(row.updatedAt).toEqual(updatedAt);
	});

	it("handles a full page in one call and refuses more ids than a page can hold", async () => {
		const rows = Array.from({ length: MAX_BLOCKS }, (_, i) => draft(`block-${i}`));
		for (let i = 0; i < rows.length; i += 50) await db.insert(block).values(rows.slice(i, i + 50));
		const ids = rows.map((row) => row.id);
		expect(await caller.blocks.publishAll({ ids })).toEqual({
			success: true,
			published: MAX_BLOCKS,
			skipped: 0,
		});
		await expect(caller.blocks.publishAll({ ids: [...ids, "extra"] })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
	});

	it("is refused without a session", async () => {
		await db.insert(block).values(draft("a"));
		for (const input of [undefined, { ids: ["a"] }])
			await expect(anonymous.blocks.publishAll(input)).rejects.toMatchObject({
				code: "UNAUTHORIZED",
			});
		expect(await published()).toEqual([]);
	});
});
