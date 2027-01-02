import { type SocialSlug, socialAddressProblem } from "@linkden/validators/social";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The backup router imports the D1 `db` singleton; point it at an in-memory
// libsql database with every migration applied (same wiring as the other
// router integration tests).
vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { auditLog, block, contactSubmission, linkClick, siteSettings, socialNetwork, user } =
	await import("@linkden/db/schema/index");
const { MAX_BLOCKS, MAX_IMPORT_CONTACTS } = await import("@linkden/validators");
const { appRouter } = await import("../index");
const { asc, eq } = await import("drizzle-orm");

const caller = appRouter.createCaller({
	session: { user: { id: "u1" } },
	headers: new Headers(),
} as never);

const T0 = new Date("2026-01-02T03:04:05.678Z");
const START = new Date("2026-02-01T00:00:00.000Z");
const END = new Date("2026-03-01T00:00:00.000Z");

async function wipe() {
	await db.delete(linkClick);
	await db.delete(block);
	await db.delete(contactSubmission);
	await db.delete(socialNetwork);
	await db.delete(siteSettings);
	await db.delete(user);
}

async function seed() {
	await db.insert(block).values({
		id: "b1",
		type: "link",
		title: "Site",
		url: "https://example.com",
		position: 0,
		isEnabled: true,
		status: "published",
		scheduledStart: START,
		scheduledEnd: END,
		createdAt: T0,
		updatedAt: T0,
	});
	await db.insert(contactSubmission).values({
		id: "c1",
		name: "Ada",
		email: "ada@example.com",
		message: "Hello",
		isRead: true,
		createdAt: T0,
		updatedAt: T0,
	});
	await db
		.insert(socialNetwork)
		.values({ slug: "github", url: "https://github.com/ada", isActive: true, addedAt: T0 });
	await db.insert(siteSettings).values([
		{ key: "profile_name", value: "Ada" },
		{ key: "email_api_key", value: "re_live_secret" },
	]);
}

/** What the browser actually downloads: no tRPC transformer, so Dates → ISO strings. */
async function exportOverTheWire() {
	return JSON.parse(JSON.stringify(await caller.backup.export()));
}

describe("backup export → import round-trip", () => {
	beforeEach(async () => {
		await wipe();
		await seed();
	});

	it("restores a real export into an empty database (merge) with timestamps intact", async () => {
		const wire = await exportOverTheWire();
		expect(typeof wire.data.blocks[0].createdAt).toBe("string");
		await wipe();

		const result = await caller.backup.import({ mode: "merge", data: wire.data });
		expect(result.skipped).toEqual({
			blocks: 0,
			socialNetworks: 0,
			settings: 0,
			contactSubmissions: 0,
		});

		const [b] = await db.select().from(block);
		expect(b?.scheduledStart?.toISOString()).toBe(START.toISOString());
		expect(b?.scheduledEnd?.toISOString()).toBe(END.toISOString());
		expect(b?.createdAt.toISOString()).toBe(T0.toISOString());
		const [c] = await db.select().from(contactSubmission);
		expect(c).toMatchObject({ id: "c1", name: "Ada", isRead: true });
		expect(c?.createdAt.toISOString()).toBe(T0.toISOString());
		const [s] = await db.select().from(socialNetwork);
		expect(s?.addedAt.toISOString()).toBe(T0.toISOString());
	});

	it("reads the whole backup in one batch", async () => {
		const spy = vi.spyOn(db, "batch");
		try {
			await caller.backup.export();
			expect(spy).toHaveBeenCalledTimes(1);
			expect(spy.mock.calls[0]?.[0]).toHaveLength(4);
		} finally {
			spy.mockRestore();
		}
	});

	it.each(["merge", "replace"] as const)("refuses two messages with one ID (%s)", async (mode) => {
		await wipe();
		const message = { id: "m1", name: "Ada", email: "ada@example.com" };
		await expect(
			caller.backup.import({
				mode,
				data: {
					contactSubmissions: [
						{ ...message, message: "old", createdAt: T0 },
						{ ...message, message: "new", createdAt: START },
					],
				},
			}),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringContaining("Two messages in this backup have the same ID"),
		});
		expect(await db.select().from(contactSubmission)).toHaveLength(0);
	});

	it.each(["merge", "replace"] as const)("refuses two blocks with one ID (%s)", async (mode) => {
		const copy = { id: "b1", type: "link", url: "https://example.com" };
		await expect(
			caller.backup.import({
				mode,
				data: {
					blocks: [
						{ ...copy, title: "First", position: 0 },
						{ ...copy, title: "Second", position: 1 },
					],
				},
			}),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringContaining("Two blocks in this backup have the same ID"),
		});
		expect(await db.select().from(block)).toMatchObject([{ id: "b1", title: "Site" }]);
	});

	it.each(["merge", "replace"] as const)("refuses one social network twice (%s)", async (mode) => {
		await expect(
			caller.backup.import({
				mode,
				data: {
					socialNetworks: [
						{ slug: "github", url: "https://github.com/first" },
						{ slug: "github", url: "https://github.com/second" },
					],
				},
			}),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: expect.stringContaining("One social network is in this backup twice"),
		});
		expect(await db.select().from(socialNetwork)).toMatchObject([
			{ slug: "github", url: "https://github.com/ada" },
		]);
	});

	it("restores a social address saved before the address rule", async () => {
		const old = [
			{ slug: "tumblr", url: "https://ada.dev.tumblr.com", isActive: false },
			{ slug: "youtube", url: "https://youtube.com/?a=1", isActive: true },
		];
		for (const { slug, url } of old)
			expect(socialAddressProblem(slug as SocialSlug, url), url).toEqual({ kind: "account" });
		await db.insert(socialNetwork).values(old);
		const wire = await exportOverTheWire();
		for (const mode of ["merge", "replace"] as const) {
			await db.delete(socialNetwork);
			const result = await caller.backup.import({ mode, data: wire.data });
			expect(result.skipped.socialNetworks, mode).toBe(0);
			expect(await db.select().from(socialNetwork), mode).toEqual(
				expect.arrayContaining(old.map((row) => expect.objectContaining(row))),
			);
		}
	});

	it("restores a setting's address exactly as saved, and the owner can load it", async () => {
		const old = { key: "branding_pp_url", value: "https://ada:secret@example.com/x" };
		await db.insert(siteSettings).values(old);
		const wire = await exportOverTheWire();
		for (const mode of ["merge", "replace"] as const) {
			await db.delete(siteSettings).where(eq(siteSettings.key, old.key));
			const result = await caller.backup.import({ mode, data: wire.data });
			expect(result.skipped.settings, mode).toBe(0);
			expect((await caller.settings.getAll())[old.key], mode).toBe(old.value);
		}
	});

	it("export leaves secrets out and lists referenced images", async () => {
		await db
			.insert(siteSettings)
			.values({ key: "avatar_url", value: "https://site.test/api/images/avatar/a1.png" });
		const wire = await exportOverTheWire();
		expect(JSON.stringify(wire)).not.toContain("re_live_secret");
		expect(wire.images).toEqual(["avatar/a1.png"]);
		expect(wire.notes).toMatch(/images are not included/i);
		expect(wire.notes).toContain("at least 24 hours old");
	});

	it("replace keeps secrets and the click history of restored blocks, drops the rest", async () => {
		await db.insert(linkClick).values({ id: "k1", blockId: "b1" });
		const wire = await exportOverTheWire();
		// Content created after the export must not survive a replace.
		await db.insert(block).values({ id: "b-extra", type: "divider", position: 1 });

		await caller.backup.import({ mode: "replace", data: wire.data });

		const ids = (await db.select({ id: block.id }).from(block).orderBy(asc(block.id))).map(
			(r) => r.id,
		);
		expect(ids).toEqual(["b1"]);
		expect(await db.select().from(linkClick)).toHaveLength(1);
		const [secret] = await db
			.select()
			.from(siteSettings)
			.where(eq(siteSettings.key, "email_api_key"));
		expect(secret?.value).toBe("re_live_secret");
	});

	it("skips secret keys and invalid rows instead of writing them", async () => {
		const wire = await exportOverTheWire();
		wire.data.settings.email_api_key = "attacker_key";
		wire.data.settings.custom_primary = "red";
		wire.data.blocks.push({
			...wire.data.blocks[0],
			id: "evil",
			url: "javascript:alert(1)",
		});

		const result = await caller.backup.import({ mode: "merge", data: wire.data });
		expect(result.skipped.settings).toBe(2);
		expect(result.skipped.blocks).toBe(1);
		const [secret] = await db
			.select()
			.from(siteSettings)
			.where(eq(siteSettings.key, "email_api_key"));
		expect(secret?.value).toBe("re_live_secret");
		expect(await db.select().from(block).where(eq(block.id, "evil"))).toHaveLength(0);
	});

	it("does not restore enabled magic links while two-factor authentication is on", async () => {
		await db
			.insert(user)
			.values({ id: "u1", name: "Admin", email: "admin@example.com", twoFactorEnabled: true });
		// seed() stores the API key; add a sender so two-factor is the only reason to refuse.
		await db.insert(siteSettings).values({ key: "email_from", value: "owner@example.com" });
		const wire = await exportOverTheWire();
		wire.data.settings.magic_link_enabled = "true";

		const result = await caller.backup.import({ mode: "merge", data: wire.data });
		expect(result.skipped.settings).toBe(1);
		expect(
			await db.select().from(siteSettings).where(eq(siteSettings.key, "magic_link_enabled")),
		).toHaveLength(0);

		await db.update(user).set({ twoFactorEnabled: false });
		const allowed = await caller.backup.import({ mode: "merge", data: wire.data });
		expect(allowed.skipped.settings).toBe(0);
		expect(
			await db.select().from(siteSettings).where(eq(siteSettings.key, "magic_link_enabled")),
		).toEqual([{ key: "magic_link_enabled", value: "true" }]);
	});

	it("maps a legacy form block to connect and never persists socialIcons", async () => {
		const result = await caller.backup.import({
			mode: "merge",
			data: {
				blocks: [
					{
						id: "legacy",
						type: "form",
						position: 2,
						config: '{"preset":"contact"}',
						...({ socialIcons: "x".repeat(5000) } as object),
					},
					{ id: "icons", type: "social_icons", position: 3 },
				],
			},
		});
		expect(result.skipped.blocks).toBe(1);
		const [row] = await db.select().from(block).where(eq(block.id, "legacy"));
		expect(row?.type).toBe("connect");
		expect(row?.socialIcons).toBeNull();
	});

	it("writes the newest contacts up to the cap and reports the rest", async () => {
		await wipe();
		const contacts = Array.from({ length: MAX_IMPORT_CONTACTS + 1 }, (_, i) => ({
			id: `c${i}`,
			name: "N",
			email: "n@example.com",
			message: "m",
			createdAt: new Date(T0.getTime() + i * 1000).toISOString(),
		}));
		const result = await caller.backup.import({
			mode: "merge",
			data: { contactSubmissions: contacts },
		});
		expect(result.skipped.contactSubmissions).toBe(1);
		// c0 is the oldest, so it is the one left out.
		expect(
			await db.select().from(contactSubmission).where(eq(contactSubmission.id, "c0")),
		).toHaveLength(0);
	});

	it("replace never deletes stored messages that are in the backup, even past the cap", async () => {
		await wipe();
		await db.insert(contactSubmission).values(
			Array.from({ length: MAX_IMPORT_CONTACTS + 1 }, (_, i) => ({
				id: `c${i}`,
				name: "N",
				email: "n@example.com",
				message: "m",
				createdAt: new Date(T0.getTime() + i * 1000),
			})),
		);
		const wire = await exportOverTheWire();
		// Arrived after the export: a replace removes it.
		await db
			.insert(contactSubmission)
			.values({ id: "late", name: "L", email: "l@example.com", message: "m" });
		// Changed after the export: a replace restores the backup's copy.
		await db.update(contactSubmission).set({ isRead: true }).where(eq(contactSubmission.id, "c9"));

		const result = await caller.backup.import({ mode: "replace", data: wire.data });

		const rows = await db.select().from(contactSubmission);
		expect(rows).toHaveLength(MAX_IMPORT_CONTACTS + 1);
		expect(rows.some((r) => r.id === "late")).toBe(false);
		expect(rows.some((r) => r.id === "c0")).toBe(true);
		expect(rows.find((r) => r.id === "c9")?.isRead).toBe(false);
		// c0 is past the cap but still stored, so nothing is actually missing.
		expect(result.skipped.contactSubmissions).toBe(0);
	});

	it("replace into an empty database reports the over-cap messages it could not write", async () => {
		await wipe();
		const contacts = Array.from({ length: MAX_IMPORT_CONTACTS + 2 }, (_, i) => ({
			id: `c${i}`,
			name: "N",
			email: "n@example.com",
			message: "m",
			createdAt: new Date(T0.getTime() + i * 1000).toISOString(),
		}));
		const result = await caller.backup.import({
			mode: "replace",
			data: { contactSubmissions: contacts },
		});
		expect(result.skipped.contactSubmissions).toBe(2);
		expect(await db.select().from(contactSubmission)).toHaveLength(MAX_IMPORT_CONTACTS);
	});

	it("refuses a merge that would push the page past MAX_BLOCKS", async () => {
		await db.insert(block).values(
			Array.from({ length: MAX_BLOCKS - 1 }, (_, i) => ({
				id: `fill${i}`,
				type: "divider" as const,
				position: i + 1,
			})),
		);
		await expect(
			caller.backup.import({
				mode: "merge",
				data: {
					blocks: [{ id: "one-too-many", type: "divider", position: 999 }],
					settings: { profile_name: "Not written" },
				},
			}),
		).rejects.toMatchObject({
			code: "BAD_REQUEST",
			// Settings, Data calls this a restore, so the words must not name an import.
			message: `This backup would put ${MAX_BLOCKS + 1} blocks on your page, and it can hold ${MAX_BLOCKS}. Delete some blocks, then try again.`,
		});
		expect(await db.$count(block)).toBe(MAX_BLOCKS);
		const [name] = await db.select().from(siteSettings).where(eq(siteSettings.key, "profile_name"));
		expect(name?.value).toBe("Ada");
	});

	it("refuses the second of two merges that race for the last free place", async () => {
		await db.insert(block).values(
			Array.from({ length: MAX_BLOCKS - 2 }, (_, i) => ({
				id: `fill${i}`,
				type: "divider" as const,
				position: i + 1,
			})),
		);
		const add = (id: string) =>
			caller.backup.import({
				mode: "merge",
				data: { blocks: [{ id, type: "divider", position: 0 }] },
			});
		const results = await Promise.allSettled([add("one"), add("two")]);
		expect(results.filter((r) => r.status === "rejected")).toEqual([
			{ status: "rejected", reason: expect.objectContaining({ code: "BAD_REQUEST" }) },
		]);
		expect(await db.$count(block)).toBe(MAX_BLOCKS);
		// At exactly the cap, restoring a block that is already there still works.
		await expect(
			caller.backup.import({
				mode: "merge",
				data: { blocks: [{ id: "b1", type: "divider", position: 0 }] },
			}),
		).resolves.toMatchObject({ success: true });
	});

	it("replace keeps the live copy of rows and settings it could not read", async () => {
		await db.insert(siteSettings).values([
			{ key: "custom_primary", value: "#0FACED" },
			{ key: "magic_link_enabled", value: "true" },
		]);
		await db.insert(block).values({ id: "gone", type: "divider", position: 1 });
		await db.insert(socialNetwork).values([
			{ slug: "x", url: "https://x.com/ada" },
			{ slug: "youtube", url: "https://youtube.com/@ada" },
		]);
		const result = await caller.backup.import({
			mode: "replace",
			data: {
				blocks: [{ id: "b1", type: "link", url: "javascript:alert(1)", position: 0 }],
				settings: { custom_primary: "red", magic_link_enabled: "maybe" },
				socialNetworks: [
					{ slug: "github", url: "javascript:alert(1)" },
					{ slug: "x", url: "" },
				],
			},
		});
		expect(result.skipped).toMatchObject({ blocks: 1, socialNetworks: 1, settings: 2 });
		expect((await db.select().from(block)).map((b) => [b.id, b.url])).toEqual([
			["b1", "https://example.com"],
		]);
		expect((await db.select().from(socialNetwork)).map((s) => [s.slug, s.url])).toEqual([
			["github", "https://github.com/ada"],
		]);
		expect(await db.select().from(siteSettings).orderBy(asc(siteSettings.key))).toEqual([
			{ key: "custom_primary", value: "#0FACED" },
			{ key: "email_api_key", value: "re_live_secret" },
		]);
	});

	it("replace gives a skipped block the backup's place, so no position is shared", async () => {
		await db.update(block).set({ position: 1 }).where(eq(block.id, "b1"));
		await db.insert(block).values({ id: "b2", type: "divider", position: 0 });
		const result = await caller.backup.import({
			mode: "replace",
			data: {
				blocks: [
					{ id: "b1", type: "link", url: "javascript:alert(1)", position: 0 },
					{ id: "b2", type: "divider", position: 1 },
				],
			},
		});
		expect(result.skipped.blocks).toBe(1);
		expect(
			(await db.select().from(block).orderBy(asc(block.position))).map((b) => [
				b.id,
				b.position,
				b.url,
			]),
		).toEqual([
			["b1", 0, "https://example.com"],
			["b2", 1, null],
		]);
	});

	it("replace keeps magic links off when the kept email provider cannot send", async () => {
		await db.insert(siteSettings).values({ key: "email_provider", value: "sendgrid" });
		await caller.backup.import({
			mode: "replace",
			data: {
				settings: {
					email_provider: "bogus",
					email_from: "owner@example.com",
					magic_link_enabled: "true",
				},
			},
		});
		expect(await db.select().from(siteSettings).orderBy(asc(siteSettings.key))).toEqual([
			{ key: "email_api_key", value: "re_live_secret" },
			{ key: "email_from", value: "owner@example.com" },
			{ key: "email_provider", value: "sendgrid" },
		]);
	});

	it("reads, exports and restores beside a setting this version doesn't know", async () => {
		await db.insert(siteSettings).values({ key: "from_another_version", value: "old" });
		expect(await caller.settings.getAll()).toHaveProperty("email_api_key");
		const { data } = await caller.backup.export();
		for (const mode of ["merge", "replace"] as const)
			expect((await caller.backup.import({ mode, data })).skipped.settings).toBe(1);
		// A replace clears it like any other setting the file can't bring.
		const keys = (await db.select().from(siteSettings)).map(({ key }) => key);
		expect(keys).toContain("email_api_key");
		expect(keys).not.toContain("from_another_version");
	});

	it("replace restores magic links when the live sender is kept", async () => {
		await db.insert(siteSettings).values({ key: "email_from", value: "owner@example.com" });
		await caller.backup.import({
			mode: "replace",
			data: { settings: { email_from: "x@", magic_link_enabled: "true" } },
		});
		expect(await db.select().from(siteSettings).orderBy(asc(siteSettings.key))).toEqual([
			{ key: "email_api_key", value: "re_live_secret" },
			{ key: "email_from", value: "owner@example.com" },
			{ key: "magic_link_enabled", value: "true" },
		]);
	});

	it("replace refuses magic links when the live sender is not in the backup", async () => {
		await db.insert(siteSettings).values({ key: "email_from", value: "owner@example.com" });
		await caller.backup.import({
			mode: "replace",
			data: { settings: { magic_link_enabled: "true" } },
		});
		expect(await db.select().from(siteSettings)).toEqual([
			{ key: "email_api_key", value: "re_live_secret" },
		]);
	});

	it("strips HTML from restored messages but keeps plain-text angle brackets", async () => {
		await caller.backup.import({
			mode: "merge",
			data: {
				contactSubmissions: [
					{
						id: "c2",
						name: "<b>Ada</b>",
						email: "ada@example.com",
						message: "Reply to <jane@corp.com>",
						company: "<i>Acme</i>",
					},
				],
			},
		});
		const [row] = await db.select().from(contactSubmission).where(eq(contactSubmission.id, "c2"));
		expect(row).toMatchObject({
			name: "Ada",
			message: "Reply to <jane@corp.com>",
			company: "Acme",
			phone: null,
		});
	});

	it("merge never moves a block onto a position another block holds", async () => {
		await db.delete(block);
		await db.insert(block).values([
			{ id: "other", type: "divider", position: 0 },
			{ id: "b1", type: "divider", position: 7 },
		]);
		await caller.backup.import({
			mode: "merge",
			data: { blocks: [{ id: "b1", type: "divider", position: 0 }] },
		});
		expect(
			(await db.select().from(block).orderBy(asc(block.position))).map((b) => [b.id, b.position]),
		).toEqual([
			["other", 0],
			["b1", 7],
		]);
	});

	it("merge brings the backup's order back after a reorder", async () => {
		await db.delete(block);
		await db
			.insert(block)
			.values(["c", "a", "b"].map((id, position) => ({ id, type: "divider" as const, position })));
		await caller.backup.import({
			mode: "merge",
			data: { blocks: ["a", "b", "c"].map((id, position) => ({ id, type: "divider", position })) },
		});
		expect(
			(await db.select().from(block).orderBy(asc(block.position))).map((b) => [b.id, b.position]),
		).toEqual([
			["a", 0],
			["b", 1],
			["c", 2],
		]);
	});

	it("merge appends new blocks after the page instead of interleaving; known ids stay put", async () => {
		await db.insert(block).values({ id: "b2", type: "divider", position: 7 });
		await caller.backup.import({
			mode: "merge",
			data: {
				blocks: [
					{ id: "new-b", type: "divider", position: 1 },
					{ id: "new-a", type: "divider", position: 0 },
					{ id: "b1", type: "divider", position: 0 },
				],
			},
		});
		const rows = await db
			.select({ id: block.id, position: block.position })
			.from(block)
			.orderBy(asc(block.position));
		expect(rows).toEqual([
			{ id: "b1", position: 0 },
			{ id: "b2", position: 7 },
			{ id: "new-a", position: 8 },
			{ id: "new-b", position: 9 },
		]);
	});

	it("two merges at once give every new block its own place", async () => {
		const add = (first: string, second: string) =>
			caller.backup.import({
				mode: "merge",
				data: {
					blocks: [
						{ id: second, type: "divider", position: 9 },
						{ id: first, type: "divider", position: 3 },
					],
				},
			});
		await Promise.all([add("a1", "a2"), add("c1", "c2")]);
		const rows = await db.select().from(block).orderBy(asc(block.position));
		expect(new Set(rows.map((row) => row.position)).size).toBe(5);
		const ids = rows.map((row) => row.id);
		expect(ids.indexOf("a1")).toBeLessThan(ids.indexOf("a2"));
		expect(ids.indexOf("c1")).toBeLessThan(ids.indexOf("c2"));
	});

	it("skips a block whose position leaves no room for new ones", async () => {
		const result = await caller.backup.import({
			mode: "replace",
			data: {
				blocks: [
					{ id: "far", type: "divider", position: Number.MAX_SAFE_INTEGER },
					{ id: "near", type: "divider", position: 0 },
				],
			},
		});
		expect(result.skipped.blocks).toBe(1);
		expect((await db.select().from(block)).map((row) => row.id)).toEqual(["near"]);

		for (const id of ["one", "two"])
			await caller.blocks.create({ id, type: "divider", position: 1 });
		const rows = await db.select().from(block).orderBy(asc(block.position));
		const [, one, two] = rows;
		if (!one || !two) throw new Error("Two new blocks were expected");
		await caller.blocks.reorder([
			{ id: one.id, position: two.position, from: one.position },
			{ id: two.id, position: one.position, from: two.position },
		]);
		const after = await db.select().from(block).orderBy(asc(block.position));
		expect(after.map((row) => row.id)).toEqual(["near", two.id, one.id]);
	});

	it("refuses a message without an ID before it deletes anything", async () => {
		await db
			.insert(contactSubmission)
			.values({ id: "kept", name: "Ada", email: "a@b.co", message: "x" });
		await expect(
			caller.backup.import({
				mode: "replace",
				data: {
					contactSubmissions: [{ id: "", name: "Ada", email: "a@b.co", message: "x" }],
				},
			}),
		).rejects.toMatchObject({ code: "BAD_REQUEST" });
		const kept = eq(contactSubmission.id, "kept");
		expect(await db.select().from(contactSubmission).where(kept)).toHaveLength(1);
	});
});

describe("backup.importLinkStack", () => {
	beforeEach(async () => {
		await wipe();
		await seed();
	});

	const options = { importLinks: true, importProfile: true, importTheme: true };

	it("refuses links that don't fit, in words for the owner", async () => {
		const rows = Array.from({ length: MAX_BLOCKS - 2 }, (_, i) => ({
			id: `full-${i}`,
			type: "divider" as const,
			position: i + 1,
		}));
		for (let i = 0; i < rows.length; i += 50) await db.insert(block).values(rows.slice(i, i + 50));
		const links = [1, 2].map((n) => ({ link: `https://${n}.example`, title: `${n}`, order: n }));
		await expect(caller.backup.importLinkStack({ data: { links }, options })).rejects.toMatchObject(
			{
				code: "BAD_REQUEST",
				message: `These links would put ${MAX_BLOCKS + 1} blocks on your page, and it can hold ${MAX_BLOCKS}. Delete some blocks, then try again.`,
			},
		);
		expect(await db.$count(block)).toBe(MAX_BLOCKS - 1);
	});

	it("appends links after the existing page and writes a matching theme to theme_preset", async () => {
		await db.delete(auditLog);
		const result = await caller.backup.importLinkStack({
			data: {
				littlelink_name: "Ada L",
				theme: "Ocean Blue",
				links: [
					{ link: "https://b.example", title: "B", order: 2 },
					{ link: "https://a.example", title: "A", order: 1 },
				],
			},
			options,
		});
		expect(result.stats).toEqual({ linksImported: 2, settingsUpdated: true });
		const rows = await db
			.select({ title: block.title, position: block.position })
			.from(block)
			.orderBy(asc(block.position));
		expect(rows).toEqual([
			{ title: "Site", position: 0 },
			{ title: "A", position: 1 },
			{ title: "B", position: 2 },
		]);
		const [preset] = await db
			.select()
			.from(siteSettings)
			.where(eq(siteSettings.key, "theme_preset"));
		expect(preset?.value).toBe("ocean-blue");
		const logged = await db.select().from(auditLog);
		expect(logged).toHaveLength(1);
		expect(logged[0]?.action).toBe("backup.importLinkStack");
		expect(JSON.parse(logged[0]?.details ?? "")).toEqual({ links: 2, settings: true });
	});

	it("two imports at once give every link its own place", async () => {
		const add = (name: string) =>
			caller.backup.importLinkStack({
				data: {
					links: [1, 2].map((order) => ({
						link: `https://${name}${order}.example`,
						title: `${name}${order}`,
						order,
					})),
				},
				options,
			});
		await Promise.all([add("a"), add("b")]);
		const rows = await db.select().from(block);
		expect(new Set(rows.map((row) => row.position)).size).toBe(5);
	});

	it("accepts LinkStack's raw shape (nulls, numeric ids) and skips an unknown theme", async () => {
		const result = await caller.backup.importLinkStack({
			data: {
				littlelink_name: null,
				littlelink_description: null,
				theme: "some-community-theme",
				links: [{ link: "https://x.example", title: null, button_id: 42, type: "1", order: null }],
			},
			options,
		});
		// Nothing a reader consumes was written: no name/bio, no preset match.
		expect(result.stats).toEqual({ linksImported: 1, settingsUpdated: false });
		const keys = (await db.select().from(siteSettings)).map((r) => r.key);
		expect(keys).not.toContain("theme");
		expect(keys).not.toContain("theme_preset");
	});
});

describe("backup.importLinks", () => {
	beforeEach(async () => {
		await wipe();
		await seed();
		await db.delete(auditLog);
	});
	const link = (n: number) => ({ title: `Link ${n}`, url: `https://example.com/${n}` });

	it("adds the links after the page, in order, and names the source in the log", async () => {
		const links = [{ title: " <b>Shop</b> ", url: "http://example.com/shop" }, link(2)];
		expect(
			await caller.backup.importLinks({ links: [...links, { ...link(3), title: "" }] }),
		).toEqual({ linksImported: 3 });
		const rows = await db.select().from(block).orderBy(asc(block.position));
		expect(rows.map(({ title, url, position }) => ({ title, url, position }))).toEqual([
			{ title: "Site", url: "https://example.com", position: 0 },
			{ title: "Shop", url: "http://example.com/shop", position: 1 },
			{ title: "Link 2", url: "https://example.com/2", position: 2 },
			{ title: null, url: "https://example.com/3", position: 3 },
		]);
		expect(rows[1]).toMatchObject({ type: "link", isEnabled: true, status: "published" });
		const logged = await db.select().from(auditLog);
		expect(logged.map(({ action, details }) => [action, JSON.parse(details ?? "")])).toEqual([
			["backup.importLinks", { source: "paste", links: 3 }],
		]);
	});

	it.each([
		["a script address", [link(1), { title: "x", url: "javascript:alert(1)" }]],
		["a data address", [{ title: "x", url: "data:text/html,x" }]],
		["another scheme", [{ title: "x", url: "ftp://example.com" }]],
		["a sign-in name", [link(1), { title: "x", url: "https://me:pw@example.com" }]],
		["an address the page would read otherwise", [{ title: "x", url: "https:example.com/x" }]],
		["a long address", [{ title: "x", url: `https://example.com/${"a".repeat(2048)}` }]],
		["a long title", [{ title: "a".repeat(201), url: "https://example.com" }]],
		["501 links", Array.from({ length: MAX_BLOCKS + 1 }, (_, n) => link(n))],
		["no links", []],
	])("refuses %s and writes nothing", async (_name, links) => {
		await expect(caller.backup.importLinks({ links })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(await db.$count(block)).toBe(1);
		expect(await db.$count(auditLog)).toBe(0);
	});

	it("refuses links that don't fit, in words for the owner", async () => {
		const links = Array.from({ length: MAX_BLOCKS }, (_, n) => link(n));
		await expect(caller.backup.importLinks({ links })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `These links would put ${MAX_BLOCKS + 1} blocks on your page, and it can hold ${MAX_BLOCKS}. Delete some blocks, then try again.`,
		});
		expect(await db.$count(block)).toBe(1);
		// The same when another write filled the page after the count.
		vi.spyOn(db, "select").mockReturnValueOnce({ from: async () => [{ count: 0 }] } as never);
		await expect(caller.backup.importLinks({ links })).rejects.toMatchObject({
			code: "BAD_REQUEST",
			message: `Page is limited to ${MAX_BLOCKS} blocks. Delete some, then try again.`,
		});
		expect(await db.$count(block)).toBe(1);
		await db.delete(block);
		expect(await caller.backup.importLinks({ links })).toEqual({ linksImported: MAX_BLOCKS });
		expect(await db.$count(block)).toBe(MAX_BLOCKS);
	});

	it("needs a session", async () => {
		const anonymous = appRouter.createCaller({ session: null, headers: new Headers() } as never);
		await expect(anonymous.backup.importLinks({ links: [link(1)] })).rejects.toMatchObject({
			code: "UNAUTHORIZED",
		});
	});
});

describe("the spam check in a restored backup", () => {
	beforeEach(wipe);
	const KEYS = ["captcha_provider", "captcha_site_key", "captcha_secret_key"];
	const store = (values: string[]) =>
		db.insert(siteSettings).values(values.map((value, i) => ({ key: KEYS[i] as string, value })));
	const trio = async () => {
		const rows = await db.select().from(siteSettings);
		return KEYS.map((key) => rows.find((row) => row.key === key)?.value);
	};
	const restore = (mode: "merge" | "replace", provider: string, site: string) =>
		caller.backup.import({
			mode,
			data: { settings: { bio: "Hi", captcha_provider: provider, captcha_site_key: site } },
		});

	it.each(["merge", "replace"] as const)(
		"never puts another service or site key beside the stored secret (%s)",
		async (mode) => {
			await store(["hcaptcha", "H-SITE", "H-SECRET"]);
			for (const [provider, site] of [
				["turnstile", "T-SITE"],
				["hcaptcha", "OLD-SITE"],
				["none", "T-SITE"],
			] as const) {
				const { skipped } = await restore(mode, provider, site);
				expect(skipped.settings).toBe(2);
				expect(await trio()).toEqual(["hcaptcha", "H-SITE", "H-SECRET"]);
			}
			const rows = await db.select().from(siteSettings).where(eq(siteSettings.key, "bio"));
			expect(rows[0]?.value).toBe("Hi");
		},
	);

	it("brings the service back beside its own site key, or where no secret is stored", async () => {
		await store(["none", "H-SITE", "H-SECRET"]);
		expect((await restore("merge", "hcaptcha", "H-SITE")).skipped.settings).toBe(0);
		expect(await trio()).toEqual(["hcaptcha", "H-SITE", "H-SECRET"]);
		await wipe();
		expect((await restore("merge", "turnstile", "T-SITE")).skipped.settings).toBe(0);
		expect(await trio()).toEqual(["turnstile", "T-SITE", undefined]);
	});

	it("restores nothing when another tab saves the three keys just before the write", async () => {
		const batch = db.batch.bind(db);
		const spy = vi.spyOn(db, "batch").mockImplementationOnce((async (
			statements: Parameters<typeof batch>[0],
		) => {
			await store(["hcaptcha", "H-SITE", "H-SECRET"]);
			return batch(statements);
		}) as never);
		await expect(restore("replace", "turnstile", "T-SITE")).rejects.toMatchObject({
			code: "CONFLICT",
			message:
				"Your spam protection settings changed while the backup was being restored, so nothing was restored. Try again.",
		});
		spy.mockRestore();
		expect(await trio()).toEqual(["hcaptcha", "H-SITE", "H-SECRET"]);
		expect(await db.select().from(siteSettings)).toHaveLength(3);
	});

	it.each(["merge", "replace"] as const)(
		"restores nothing when another tab adds the missing secret just before the write (%s)",
		async (mode) => {
			await store(["hcaptcha", "H-SITE"]);
			const batch = db.batch.bind(db);
			const spy = vi.spyOn(db, "batch").mockImplementationOnce((async (
				statements: Parameters<typeof batch>[0],
			) => {
				await db.insert(siteSettings).values({ key: "captcha_secret_key", value: "H-SECRET" });
				return batch(statements);
			}) as never);
			const result = restore(mode, "turnstile", "T-SITE");
			await expect(result).rejects.toMatchObject({ code: "CONFLICT" });
			spy.mockRestore();
			expect(await trio()).toEqual(["hcaptcha", "H-SITE", "H-SECRET"]);
			expect(await db.select().from(siteSettings)).toHaveLength(3);
		},
	);
});
