import {
	acquirePublicationRecoveryStatement,
	claimPublicationStatement,
	completePublicationRecoveryStatements,
	completePublicationStatements,
	currentPublicationRecoveryStatement,
	failPublicationStatement,
	type PublicationStatement,
} from "@linkden/db/publication";
import { publicationArtifactManifestJson } from "@linkden/validators/publication";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// packages/api/AGENTS.md invariant: a full reset empties EVERY table (audit_log included) in
// one batch. The check walks the schema, so a newly added table fails here
// until resetEverything covers it.
type TestClient = Awaited<ReturnType<typeof import("@linkden/db/testing").createTestDb>>["client"];
const store = vi.hoisted(() => ({ client: null as TestClient | null }));
const verifyPassword = vi.hoisted(() => vi.fn(async (_request: unknown) => ({ status: true })));
vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/auth", () => ({ auth: { api: { verifyPassword } } }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const test = await createTestDb();
	store.client = test.client;
	return { db: test.db };
});

const { db } = await import("@linkden/db");
const schema = await import("@linkden/db/schema/index");
const { appRouter } = await import("../index");
const { getTableName, is, sql } = await import("drizzle-orm");
const { SQLiteTable } = await import("drizzle-orm/sqlite-core");

const headers = new Headers({ cookie: "session=t1" });
const caller = appRouter.createCaller({ session: { user: { id: "u1" } }, headers } as never);
const password = "current-password";
const runAction = (action: "deleteAllContent" | "resetEverything") =>
	action === "resetEverything"
		? caller.danger.resetEverything({ password })
		: caller.danger.deleteAllContent();

const tables = (Object.values(schema) as unknown[]).filter(
	(t): t is InstanceType<typeof SQLiteTable> => is(t, SQLiteTable),
);

async function count(table: InstanceType<typeof SQLiteTable>) {
	const [row] = await db.select({ n: sql<number>`count(*)` }).from(table);
	return Number(row?.n ?? 0);
}

async function seedAll() {
	const now = new Date();
	await db
		.insert(schema.user)
		.values({ id: "u1", name: "A", email: "a@b.co", emailVerified: true });
	await db.insert(schema.session).values({
		id: "s1",
		token: "t1",
		userId: "u1",
		expiresAt: new Date(Date.now() + 60_000),
		updatedAt: now,
	});
	await db
		.insert(schema.account)
		.values({ id: "a1", accountId: "u1", providerId: "credential", userId: "u1", updatedAt: now });
	await db
		.insert(schema.verification)
		.values({ id: "v1", identifier: "x", value: "y", expiresAt: new Date(Date.now() + 60_000) });
	await db.insert(schema.block).values({ id: "b1", type: "link", position: 0 });
	await db.insert(schema.linkClick).values({ id: "k1", blockId: "b1" });
	await db.insert(schema.pageView).values({ id: "p1" });
	await db
		.insert(schema.contactSubmission)
		.values({ id: "c1", name: "N", email: "n@b.co", message: "m" });
	await db.insert(schema.socialNetwork).values({ slug: "github", url: "https://github.com/a" });
	await db.insert(schema.siteSettings).values({ key: "profile_name", value: "A" });
	await db.insert(schema.auditLog).values({ id: "l1", action: "seed" });
	await db.insert(schema.contactQuota).values({ id: "site", day: "2026-11-05", reserved: 1 });
	// The request trigger also seeds the singleton publication_state row.
	await db.insert(schema.publicationRevision).values({
		revision: "seed-publication",
		sourceDigest: "a".repeat(64),
		targetId: "test-target",
		rendererSourceId: "test-build",
		publicOrigin: "https://example.com",
		snapshotJson: "{}",
		createdAt: now,
	});
	await db
		.insert(schema.twoFactor)
		.values({ id: "tf1", secret: "s", backupCodes: "c", userId: "u1" });
}

describe("danger zone", () => {
	it("deleteAllContent clears content + analytics, keeps account, settings, socials, audit", async () => {
		await seedAll();
		await caller.danger.deleteAllContent();
		expect(await count(schema.block)).toBe(0);
		expect(await count(schema.pageView)).toBe(0);
		expect(await count(schema.linkClick)).toBe(0);
		expect(await count(schema.contactSubmission)).toBe(0);
		expect(await count(schema.user)).toBe(1);
		expect(await count(schema.siteSettings)).toBe(1);
		expect(await count(schema.socialNetwork)).toBe(1);
		expect(await count(schema.publicationRevision)).toBe(0); // a queued draft
		expect(await count(schema.publicationState)).toBe(1);
		expect(await count(schema.auditLog)).toBeGreaterThanOrEqual(2); // seed + this action
	});

	it("resetEverything empties every table in the schema", async () => {
		for (const table of tables) await db.delete(table);
		await seedAll();
		// Every table must have a row first, or the assertion below proves nothing.
		for (const table of tables) {
			expect(await count(table), `${getTableName(table)} seeded`).toBeGreaterThan(0);
		}
		await caller.danger.resetEverything({ password });
		for (const table of tables) {
			expect(await count(table), `${getTableName(table)} survived the reset`).toBe(0);
		}
		expect(verifyPassword).toHaveBeenLastCalledWith({ body: { password }, headers });
	});

	for (const [name, authCode, code, message] of [
		[
			"the password is wrong",
			"INVALID_PASSWORD",
			"BAD_REQUEST",
			"That isn't your current password.",
		],
		["the session is gone", "UNAUTHORIZED", "UNAUTHORIZED", "Authentication required"],
	] as const)
		it(`resetEverything changes nothing when ${name}`, async () => {
			for (const table of tables) await db.delete(table);
			await seedAll();
			verifyPassword.mockRejectedValueOnce({ body: { code: authCode } });
			await expect(caller.danger.resetEverything({ password: "a guess" })).rejects.toMatchObject({
				code,
				message,
			});
			for (const table of tables) {
				expect(await count(table), `${getTableName(table)} kept`).toBeGreaterThan(0);
			}
		});

	it("resetEverything changes nothing when the password can't be checked or is missing", async () => {
		for (const table of tables) await db.delete(table);
		await seedAll();
		verifyPassword.mockRejectedValueOnce(new Error("database is down"));
		await expect(caller.danger.resetEverything({ password })).rejects.toThrow("database is down");
		await expect(caller.danger.resetEverything({ password: "" })).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(await count(schema.user)).toBe(1);
		expect(await count(schema.block)).toBe(1);
	});
});

const MINUTE = 60_000;
const DAY = 86_400_000;
const target = { targetId: "test-target", rendererSourceId: "test-build" };
const publicOrigin = "https://example.com";

function client() {
	if (!store.client) throw new Error("Test database missing");
	return store.client;
}
const execute = (statement: PublicationStatement) =>
	client().execute({ sql: statement.sql, args: statement.params });
const batch = (statements: PublicationStatement[]) =>
	client().batch(
		statements.map((statement) => ({ sql: statement.sql, args: statement.params })),
		"write",
	);

/** A publish request: a draft that also holds the approved schedule source. */
async function request(revision: string, createdAt: number) {
	await db.insert(schema.publicationRevision).values({
		...target,
		publicOrigin,
		revision,
		sourceDigest: "a".repeat(64),
		snapshotJson: `{"copy":"${revision}"}`,
		approvedSourceJson: `{"future":"${revision}"}`,
		approvedSourceDigest: "c".repeat(64),
		approvalRevision: revision,
		requestKind: "manual",
		createdAt: new Date(createdAt),
	});
}
async function claim(revision: string, now: number) {
	const claimed = await execute(
		claimPublicationStatement({ ...target, revision, runnerId: `run-${revision}`, now }),
	);
	expect(claimed.rows, `${revision} claimed`).toHaveLength(1);
}
async function publish(revision: string, createdAt: number) {
	await request(revision, createdAt);
	await claim(revision, createdAt + 1000);
	const completed = await batch(
		completePublicationStatements({
			...target,
			revision,
			runnerId: `run-${revision}`,
			now: createdAt + 2000,
			artifactDigest: "b".repeat(64),
			deploymentId: `deployment-${revision}`,
			providerVersionId: `version-${revision}`,
			artifactManifestJson: publicationArtifactManifestJson({
				schemaVersion: 1,
				revision,
				files: [{ path: "index.html", sha256: "a".repeat(64) }],
			}),
		}),
	);
	expect(completed.map((result) => result.rowsAffected)).toEqual([1, 1]);
}
async function fail(revision: string, createdAt: number) {
	await request(revision, createdAt);
	await claim(revision, createdAt + 1000);
	const failed = await execute(
		failPublicationStatement({
			revision,
			runnerId: `run-${revision}`,
			code: "build_failed",
			now: createdAt + 2000,
		}),
	);
	expect(failed.rowsAffected).toBe(1);
}

const copies = () =>
	db.select().from(schema.publicationRevision).orderBy(schema.publicationRevision.createdAt);
const copyNames = async () => (await copies()).map((row) => row.revision);
async function state() {
	const [row] = await db.select().from(schema.publicationState);
	if (!row) throw new Error("Publication state missing");
	return row;
}

describe("deleteAllContent and the saved page copies", () => {
	beforeEach(async () => {
		await db.delete(schema.publicationRevision);
		await db.delete(schema.publicationState);
		await db.delete(schema.user);
		await db
			.insert(schema.user)
			.values({ id: "u1", name: "A", email: "a@b.co", emailVerified: true });
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	/** One row in every state, oldest first; `queued` is the current one and the approval. */
	async function seedCopies() {
		const now = Date.now();
		await publish("old-live", now - 50 * MINUTE);
		await fail("broken", now - 40 * MINUTE);
		await request("superseded", now - 30 * MINUTE);
		await publish("live", now - 20 * MINUTE);
		await request("queued", now - 10 * MINUTE);
	}

	/** Case (b), shared with (c): the current version is publishing when the delete runs. */
	async function deleteWhilePublishingThenRecover() {
		await seedCopies();
		await claim("queued", Date.now() - MINUTE);
		await caller.danger.deleteAllContent();
		expect(await copyNames()).toEqual(["live", "queued"]);
		const paused = await state();
		expect(paused).toMatchObject({
			currentRevision: null,
			lastGoodRevision: "live",
			recoveryRequired: true,
			recoveryRevision: "queued",
		});

		const identity = {
			revision: "queued",
			targetId: target.targetId,
			publicOrigin,
		};
		expect((await execute(acquirePublicationRecoveryStatement(identity))).rows).toHaveLength(1);
		const fence = {
			...identity,
			currentRevision: null,
			generation: paused.generation,
			lastGoodRevision: "live",
			runnerId: "run-queued",
			status: "publishing" as const,
		};
		expect((await execute(currentPublicationRecoveryStatement(fence))).rows).toHaveLength(1);
		const recovered = await batch(
			completePublicationRecoveryStatements({ ...fence, now: Date.now() }),
		);
		expect(recovered.map((result) => result.rowsAffected)).toEqual([1, 1]);
	}

	it("deleteAllContent removes every saved page copy except the live one", async () => {
		await seedCopies();
		const live = (await copies()).find((row) => row.revision === "live");
		expect(live?.approvedSourceJson).toBe('{"future":"live"}');
		await caller.danger.deleteAllContent();
		expect(await copies()).toEqual([live]);
		expect(await state()).toMatchObject({
			lastGoodRevision: "live",
			currentRevision: null,
			approvalRevision: null,
			recoveryRequired: false,
		});
	});

	it("keeps a copy that is being published, and recovery still works", async () => {
		await deleteWhilePublishingThenRecover();
		await request("after-recovery", Date.now());
		expect(await copyNames()).toEqual(["live", "queued", "after-recovery"]);
	});

	it("a second delete removes the recovered copy", async () => {
		await deleteWhilePublishingThenRecover();
		await caller.danger.deleteAllContent();
		expect(await copyNames()).toEqual(["live"]);
	});

	it("keeps the version being recovered", async () => {
		const now = Date.now();
		await publish("live", now - 30 * MINUTE);
		await fail("interrupted", now - 20 * MINUTE);
		await request("queued", now - 10 * MINUTE);
		await db
			.update(schema.publicationState)
			.set({ recoveryRequired: true, recoveryRevision: "interrupted" });
		await caller.danger.deleteAllContent();
		expect(await copyNames()).toEqual(["live", "interrupted"]);
		expect(await state()).toMatchObject({
			recoveryRequired: true,
			recoveryRevision: "interrupted",
		});
	});

	it("a site that never went live keeps no copy", async () => {
		const now = Date.now();
		await fail("broken", now - 20 * MINUTE);
		await request("queued", now - 10 * MINUTE);
		await caller.danger.deleteAllContent();
		expect(await count(schema.publicationRevision)).toBe(0);
	});

	it("changes nothing if the batch fails", async () => {
		const now = Date.now();
		await publish("old-live", now - 30 * MINUTE);
		await publish("live", now - 20 * MINUTE);
		await request("queued", now - 10 * MINUTE);
		await db.insert(schema.block).values({ id: "kept-block", type: "link", position: 0 });
		await db.insert(schema.pageView).values({ id: "kept-view" });
		const read = async () => ({
			copies: await copies(),
			blocks: await db.select().from(schema.block),
			state: await db.select().from(schema.publicationState),
			log: await db.select().from(schema.auditLog),
		});
		const before = await read();
		expect(before.copies).toHaveLength(3);
		expect(before.blocks.length).toBeGreaterThan(0);
		await client().execute(
			"CREATE TEMP TRIGGER fail_page_view BEFORE DELETE ON page_view BEGIN SELECT RAISE(ABORT, 'forced failure'); END",
		);
		try {
			await expect(caller.danger.deleteAllContent()).rejects.toThrow();
			expect(await read()).toEqual(before);
		} finally {
			await client().execute("DROP TRIGGER fail_page_view");
		}
	});

	for (const action of ["deleteAllContent", "resetEverything"] as const) {
		it(`refuses a request signed in before a reset, and the new site keeps everything: ${action}`, async () => {
			for (const table of tables) await db.delete(table);
			await seedAll();
			const read = async () => {
				const rows: Record<string, unknown[]> = {};
				for (const table of tables) rows[getTableName(table)] = await db.select().from(table);
				return rows;
			};
			let newSite: Awaited<ReturnType<typeof read>> | undefined;
			// The session is checked. Before the writes start, a second request resets LinkDen and setup runs again.
			const run = db.batch.bind(db);
			vi.spyOn(db, "batch").mockImplementationOnce((async (writes: never) => {
				await caller.danger.resetEverything({ password });
				await seedAll();
				await db.delete(schema.user);
				await db.insert(schema.user).values({ id: "u2", name: "B", email: "b@b.co" });
				await db.insert(schema.session).values({
					id: "s2",
					token: "t2",
					userId: "u2",
					expiresAt: new Date(Date.now() + MINUTE),
					updatedAt: new Date(),
				});
				// Nothing names the saved copy now, so only the account condition keeps it.
				await db
					.update(schema.publicationState)
					.set({ currentRevision: null, approvalRevision: null });
				newSite = await read();
				return run(writes);
			}) as never);
			await expect(runAction(action)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
			expect(newSite?.user).toHaveLength(1);
			expect(newSite?.block).toHaveLength(1);
			expect(newSite?.audit_log).toHaveLength(1);
			expect(newSite?.publication_revision).toHaveLength(1);
			expect(await read()).toEqual(newSite);
		});
	}

	it("writes no activity log entry for a refused request", async () => {
		await db.delete(schema.auditLog);
		await db.update(schema.user).set({ id: "u2" });
		for (const action of ["deleteAllContent", "resetEverything"] as const)
			await expect(runAction(action)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		expect(await count(schema.auditLog)).toBe(0);
	});

	it("removes a replaced copy stuck in publishing, but not one that may still be running", async () => {
		const now = Date.now();
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(now);
		await publish("live", now - 12 * DAY);
		await request("past", now - 11 * DAY);
		await claim("past", now - DAY - 1);
		await request("exact", now - 10 * DAY);
		await claim("exact", now - DAY);
		await request("recent", now - 9 * DAY);
		await claim("recent", now - 3 * MINUTE);
		await request("queued", now - 8 * DAY);
		await caller.danger.deleteAllContent();
		expect(await copyNames()).toEqual(["live", "exact", "recent"]);
		expect((await state()).recoveryRequired).toBe(false);
	});

	it("keeps an old interrupted copy that recovery needs", async () => {
		const now = Date.now();
		await publish("live", now - 3 * DAY);
		await request("interrupted", now - 2 * DAY - MINUTE);
		await claim("interrupted", now - 2 * DAY);
		await caller.danger.deleteAllContent();
		expect(await copyNames()).toEqual(["live", "interrupted"]);
		expect(await state()).toMatchObject({
			recoveryRequired: true,
			recoveryRevision: "interrupted",
		});
	});
});
