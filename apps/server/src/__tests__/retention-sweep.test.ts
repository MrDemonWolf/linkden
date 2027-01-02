// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The sweep reads the D1 `db` singleton; point it at an in-memory libsql DB.
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { auditLog, block, publicationRevision, publicationState, session, siteSettings, user } =
	await import("@linkden/db/schema/index");
const { isAppImageKey, ORPHAN_GRACE_MS, runScheduledMaintenance, sweepOrphanImages } = await import(
	"../lib/retention-sweep"
);
const { fakeBackupBucket, restoreCopy } = await import("./backup-bucket");

const NOW = new Date("2026-06-01T03:00:00Z");
const old = new Date(NOW.getTime() - ORPHAN_GRACE_MS - 60_000);
const young = new Date(NOW.getTime() - 60_000);

// Real generated names: the sweep ignores anything LinkDen could not have written.
const LIVE = "avatar/00000000-0000-4000-8000-000000000001.png";
const IN_CONFIG = "banner/00000000-0000-4000-8000-000000000002.webp";
const FUTURE = "block_image/00000000-0000-4000-8000-000000000003.png";
const BLOCK_ORPHAN = "block_image/00000000-0000-4000-8000-000000000004.png";
const ORPHAN = "avatar/00000000-0000-4000-8000-000000000005.png";
const JUST_UPLOADED = "avatar/00000000-0000-4000-8000-000000000006.png";
const ORPHAN_1 = "avatar/00000000-0000-4000-8000-000000000007.png";
const ORPHAN_2 = "og_image/00000000-0000-4000-8000-000000000008.png";

type FakeObject = { key: string; uploaded: Date };

/** R2 stand-in whose list() pages through `pages` via a numeric cursor. */
function fakeBucket(pages: FakeObject[][], opts: { deleteFails?: boolean } = {}) {
	const list = vi.fn(async ({ cursor }: { cursor?: string } = {}) => {
		const i = cursor ? Number(cursor) : 0;
		const truncated = i < pages.length - 1;
		return { objects: pages[i] ?? [], truncated, cursor: truncated ? String(i + 1) : undefined };
	});
	const del = vi.fn(async (_keys: string | string[]) => {
		if (opts.deleteFails) throw new Error("R2 unavailable");
	});
	return { bucket: { list, delete: del } as unknown as R2Bucket, list, del };
}

const deletedKeys = (del: ReturnType<typeof fakeBucket>["del"]) =>
	del.mock.calls.flatMap(([keys]) => (Array.isArray(keys) ? keys : [keys]));

beforeAll(async () => {
	await db.insert(siteSettings).values({ key: "avatar_url", value: `/api/images/${LIVE}` });
	await db.insert(block).values({
		id: "img-1",
		type: "image",
		position: 0,
		config: JSON.stringify({ src: `/api/images/${IN_CONFIG}`, alt: "x" }),
	});
});

afterEach(async () => {
	vi.restoreAllMocks();
	await db.delete(publicationState);
	await db.delete(publicationRevision);
	await db.delete(session);
	await db.delete(user);
	await db.delete(auditLog);
});

describe("isAppImageKey", () => {
	it("accepts only <purpose>/<uuid or ms timestamp>.<image ext>", () => {
		for (const key of [
			LIVE,
			IN_CONFIG,
			"avatar/1712345678901.jpg",
			"misc/1712345678901.png",
			// Early releases kept the extension as the file name spelled it.
			"avatar/1712345678901.PNG",
		])
			expect(isAppImageKey(key), key).toBe(true);
		for (const key of [
			"avatar/notes.png",
			"avatar/2025.png",
			"photos/1712345678901.png",
			"Avatar/1712345678901.png",
			"avatar/1712345678901.zip",
			"backup/avatar/1712345678901.png",
			"avatar/1712345678901.png/old",
			"1712345678901.png",
		])
			expect(isAppImageKey(key), key).toBe(false);
	});
});

describe("sweepOrphanImages", () => {
	it("retains an upload referenced only by the active immutable future approval", async () => {
		await db.insert(publicationRevision).values({
			revision: "approval",
			sourceDigest: "a".repeat(64),
			approvedSourceDigest: "b".repeat(64),
			approvalRevision: "approval",
			approvedSourceJson: JSON.stringify({
				blocks: [
					{
						scheduledStart: "2026-12-01T00:00:00.000Z",
						config: `{"src":"https://api.example/api/images/${FUTURE}"}`,
					},
				],
			}),
			targetId: "test",
			rendererSourceId: "build",
			publicOrigin: "https://public.example",
			snapshotJson: "{}",
			createdAt: NOW,
		});
		const { bucket, del } = fakeBucket([
			[
				{ key: FUTURE, uploaded: old },
				{ key: BLOCK_ORPHAN, uploaded: old },
			],
		]);
		expect(await sweepOrphanImages(bucket, NOW.getTime())).toEqual({ deleted: 1, failed: 0 });
		expect(deletedKeys(del)).toEqual([BLOCK_ORPHAN]);
	});

	it("supports an older database without optional publication columns", async () => {
		vi.spyOn(db, "all").mockRejectedValueOnce(new Error("no such column: r.approved_source_json"));
		const { bucket, del } = fakeBucket([
			[
				{ key: LIVE, uploaded: old },
				{ key: ORPHAN, uploaded: old },
			],
		]);
		expect(await sweepOrphanImages(bucket, NOW.getTime())).toEqual({ deleted: 1, failed: 0 });
		expect(deletedKeys(del)).toEqual([ORPHAN]);
	});

	it("aborts image cleanup on any other approval storage failure", async () => {
		vi.spyOn(db, "all").mockRejectedValueOnce(new Error("database unavailable"));
		const { bucket, list, del } = fakeBucket([[{ key: FUTURE, uploaded: old }]]);
		await expect(sweepOrphanImages(bucket, NOW.getTime())).rejects.toThrow("database unavailable");
		expect(list).not.toHaveBeenCalled();
		expect(del).not.toHaveBeenCalled();
	});

	it("keeps referenced and young objects, deletes old orphans across pages", async () => {
		const { bucket, list, del } = fakeBucket([
			[
				{ key: LIVE, uploaded: old },
				{ key: IN_CONFIG, uploaded: old },
				{ key: JUST_UPLOADED, uploaded: young },
				{ key: ORPHAN_1, uploaded: old },
			],
			[{ key: ORPHAN_2, uploaded: old }],
		]);

		const result = await sweepOrphanImages(bucket, NOW.getTime());

		expect(list).toHaveBeenCalledTimes(2);
		expect(deletedKeys(del).sort()).toEqual([ORPHAN_1, ORPHAN_2]);
		expect(result).toEqual({ deleted: 2, failed: 0 });
	});

	it("reclaims an early upper-case extension only once nothing references it", async () => {
		const live = "avatar/1712345678901.PNG";
		const orphan = "avatar/1712345678902.JPG";
		await db
			.insert(user)
			.values({ id: "u1", name: "A", email: "a@b.co", image: `/api/images/${live}` });
		const { bucket, del } = fakeBucket([
			[
				{ key: live, uploaded: old },
				{ key: orphan, uploaded: old },
			],
		]);
		expect(await sweepOrphanImages(bucket, NOW.getTime())).toEqual({ deleted: 1, failed: 0 });
		expect(deletedKeys(del)).toEqual([orphan]);
	});

	it("never deletes objects LinkDen did not write", async () => {
		const { bucket, del } = fakeBucket([
			[
				{ key: "exports/2025.zip", uploaded: old },
				{ key: "avatar/notes.png", uploaded: old },
				{ key: "photos/123e4567-e89b-42d3-a456-426614174000.png", uploaded: old },
				{ key: ORPHAN, uploaded: old },
				{ key: "misc/1712345678901.png", uploaded: old },
			],
		]);
		expect(await sweepOrphanImages(bucket, NOW.getTime())).toEqual({ deleted: 2, failed: 0 });
		expect(deletedKeys(del)).toEqual([ORPHAN, "misc/1712345678901.png"]);
	});

	it("keeps the account picture the page falls back to", async () => {
		await db
			.insert(user)
			.values({ id: "u1", name: "A", email: "a@b.co", image: `/api/images/${ORPHAN}` });
		const { bucket, del } = fakeBucket([
			[
				{ key: ORPHAN, uploaded: old },
				{ key: ORPHAN_1, uploaded: old },
			],
		]);
		expect(await sweepOrphanImages(bucket, NOW.getTime())).toEqual({ deleted: 1, failed: 0 });
		expect(deletedKeys(del)).toEqual([ORPHAN_1]);
	});

	it("counts failed deletes as failed, never as deleted", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { bucket } = fakeBucket([[{ key: ORPHAN, uploaded: old }]], {
			deleteFails: true,
		});
		expect(await sweepOrphanImages(bucket, NOW.getTime())).toEqual({ deleted: 0, failed: 1 });
	});
});

describe("runScheduledMaintenance", () => {
	it("resolves when both steps succeed", async () => {
		const { bucket, del } = fakeBucket([[{ key: ORPHAN, uploaded: old }]]);
		vi.spyOn(console, "log").mockImplementation(() => {});
		await expect(runScheduledMaintenance(bucket, NOW)).resolves.toBeUndefined();
		expect(deletedKeys(del)).toEqual([ORPHAN]);
	});

	it("still sweeps when the prune batch fails, then rejects with a structured log", async () => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(db, "batch").mockRejectedValueOnce(new Error("no such column"));
		const { bucket, del } = fakeBucket([[{ key: ORPHAN, uploaded: old }]]);

		await expect(runScheduledMaintenance(bucket, NOW)).rejects.toBeInstanceOf(AggregateError);
		expect(deletedKeys(del)).toEqual([ORPHAN]);
		const line = JSON.parse(String(errors.mock.calls[0]?.[0]));
		expect(line).toMatchObject({
			level: "error",
			path: "scheduled",
			step: "prune",
			message: "no such column",
		});
	});

	it("rejects when orphan deletes fail so the cron run is not reported green", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { bucket } = fakeBucket([[{ key: ORPHAN, uploaded: old }]], {
			deleteFails: true,
		});
		await expect(runScheduledMaintenance(bucket, NOW)).rejects.toBeInstanceOf(AggregateError);
	});
});

describe("runScheduledMaintenance and the nightly copy", () => {
	const DAY_MS = 24 * 60 * 60 * 1000;
	const KEY = "d1/2026-06-01.sql";
	/** Every line the run writes to the console. */
	function captureLogs() {
		const lines: string[] = [];
		for (const method of ["log", "error", "warn", "info"] as const) {
			vi.spyOn(console, method).mockImplementation((...args) => {
				lines.push(args.map(String).join(" "));
			});
		}
		return lines;
	}
	async function addAccountWithSessions() {
		await db.insert(user).values({ id: "u1", name: "Ada Private", email: "ada@private.example" });
		await db.insert(session).values(
			[
				{ id: "expired", expiresAt: new Date(NOW.getTime() - DAY_MS) },
				{ id: "current", expiresAt: new Date(NOW.getTime() + DAY_MS) },
			].map((row) => ({ ...row, userId: "u1", token: `secret-${row.id}` })),
		);
	}
	const expectNoRowValue = (lines: string[]) =>
		// The row's values, not the word alone: a stack names the checkout's path, which on a Mac can be under /private.
		expect(lines.filter((line) => /Ada Private|private\.example|secret-/i.test(line))).toEqual([]);

	it("copies after the prune", async () => {
		await addAccountWithSessions();
		const lines = captureLogs();
		const { bucket, objects } = fakeBackupBucket();
		await runScheduledMaintenance(undefined, NOW, bucket);
		const restored = restoreCopy(objects.get(KEY));
		expect(restored.prepare("SELECT id FROM session").all()).toEqual([{ id: "current" }]);
		expect(lines.map((line) => JSON.parse(line))).toEqual([
			{ level: "info", path: "scheduled", step: "nightly-copy", result: "saved" },
		]);
		expectNoRowValue(lines);
	});

	it("still copies when the prune fails", async () => {
		await addAccountWithSessions();
		const lines = captureLogs();
		vi.spyOn(db, "batch").mockRejectedValueOnce(new Error("no such column"));
		const { bucket, objects } = fakeBackupBucket();
		await expect(runScheduledMaintenance(undefined, NOW, bucket)).rejects.toBeInstanceOf(
			AggregateError,
		);
		expect([...objects.keys()]).toEqual([KEY]);
		expectNoRowValue(lines);
	});

	it("logs a failed copy and rejects", async () => {
		await addAccountWithSessions();
		const lines = captureLogs();
		const { bucket, objects } = fakeBackupBucket({ uploadFails: new Error("R2 unavailable") });
		await expect(runScheduledMaintenance(undefined, NOW, bucket)).rejects.toBeInstanceOf(
			AggregateError,
		);
		expect(objects.size).toBe(0);
		expect(lines).toHaveLength(1);
		expect(JSON.parse(String(lines[0]))).toMatchObject({
			level: "error",
			path: "scheduled",
			step: "nightly-copy",
			message: "R2 unavailable",
		});
		expectNoRowValue(lines);
	});

	it("does nothing about copies without a backup bucket", async () => {
		await addAccountWithSessions();
		const lines = captureLogs();
		await runScheduledMaintenance(undefined, NOW);
		expect(lines).toEqual([]);
		expect(await db.select().from(auditLog)).toEqual([]);
	});
});
