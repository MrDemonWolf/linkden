// @vitest-environment node
import { asc, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";

// The copy reads the D1 `db` singleton; point it at an in-memory libsql DB.
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});
// The real dump, unless a test replaces it for one run.
vi.mock("@linkden/db/database-dump", async (importOriginal) => {
	const original = await importOriginal<typeof import("@linkden/db/database-dump")>();
	return { ...original, dumpDatabase: vi.fn(original.dumpDatabase) };
});

const { db } = await import("@linkden/db");
const { DatabaseTooLargeError, dumpDatabase } = await import("@linkden/db/database-dump");
const { auditLog, block, user } = await import("@linkden/db/schema/index");
const { runNightlyCopy } = await import("../lib/nightly-copy");
const { copyText, fakeBackupBucket, restoreCopy } = await import("./backup-bucket");

const NOW = new Date("2026-06-01T03:00:00Z");
const KEY = "d1/2026-06-01.sql";
const PART_BYTES = 5_242_880;

const addAccount = () =>
	db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
const runs = () => db.select().from(auditLog).where(eq(auditLog.action, "backup.nightly"));

afterEach(async () => {
	vi.restoreAllMocks();
	await db.delete(auditLog);
	await db.delete(block);
	await db.delete(user);
});

describe("runNightlyCopy", () => {
	it("saves a copy that loads into an empty database", async () => {
		await addAccount();
		await db.insert(block).values([
			{ id: "b1", type: "link", title: 'It\'s "here"\n😀', position: 0 },
			{ id: "b2", type: "text", position: 1, config: "x".repeat(40_000) },
		]);
		const { bucket, objects, abort } = fakeBackupBucket();

		expect(await runNightlyCopy(bucket, NOW)).toBe("saved");

		expect([...objects.keys()]).toEqual([KEY]);
		expect(abort).not.toHaveBeenCalled();
		const copy = objects.get(KEY);
		const restored = restoreCopy(copy);
		expect(restored.prepare("SELECT id, name, email FROM user").all()).toEqual([
			{ id: "u1", name: "Ada", email: "ada@example.com" },
		]);
		const blocks = await db
			.select({ id: block.id, title: block.title, config: block.config })
			.from(block)
			.orderBy(asc(block.id));
		expect(restored.prepare("SELECT id, title, config FROM block ORDER BY id").all()).toEqual(
			blocks,
		);

		const rows = await runs();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ resourceType: "backup", resourceId: KEY, createdAt: NOW });
		expect(rows[0]?.details).toBe(
			JSON.stringify({ ok: true, bytes: Buffer.byteLength(copyText(copy)) }),
		);
		expect(copy?.options?.customMetadata?.run).toBe(rows[0]?.id);
	});

	it("skips a site with no account", async () => {
		const { bucket, createMultipartUpload } = fakeBackupBucket();
		expect(await runNightlyCopy(bucket, NOW)).toBe("skipped");
		expect(createMultipartUpload).not.toHaveBeenCalled();
		expect(await runs()).toEqual([]);
	});

	it("never stores a copy without the account", async () => {
		await addAccount();
		vi.mocked(dumpDatabase).mockImplementationOnce(async function* () {
			yield 'CREATE TABLE "user" (id TEXT);';
			yield 'CREATE TABLE "block" (id TEXT);';
		});
		const { bucket, objects, abort } = fakeBackupBucket();
		await expect(runNightlyCopy(bucket, NOW)).rejects.toThrow("no account");
		expect(abort).toHaveBeenCalledOnce();
		expect(objects.size).toBe(0);
		expect((await runs()).map((row) => row.details)).toEqual(['{"ok":false}']);
	});

	it("keeps parts equal", async () => {
		await addAccount();
		// Three bytes a character, so an edge of a part falls inside one.
		for (let i = 0; i < 11; i++) {
			await db
				.insert(block)
				.values({ id: `b${i}`, type: "text", position: i, config: "漢".repeat(330_000 + i) });
		}
		const { bucket, objects } = fakeBackupBucket();
		await runNightlyCopy(bucket, NOW);
		const copy = objects.get(KEY);
		const sizes = copy?.parts.map((part) => part.length) ?? [];
		expect(sizes.slice(0, -1)).toEqual([PART_BYTES, PART_BYTES]);
		expect(sizes.at(-1)).toBeGreaterThan(0);
		expect(sizes.at(-1)).toBeLessThanOrEqual(PART_BYTES);

		const rows = restoreCopy(copy)
			.prepare(
				"SELECT length(config) AS n, replace(config, '漢', '') AS rest FROM block ORDER BY n",
			)
			.all();
		expect(rows).toEqual(Array.from({ length: 11 }, (_, i) => ({ n: 330_000 + i, rest: "" })));
	});

	it("aborts and records a failed upload", async () => {
		await addAccount();
		const failure = new Error("R2 unavailable");
		const { bucket, objects, abort } = fakeBackupBucket({ uploadFails: failure });
		const earlier = { parts: [new Uint8Array([1])] };
		objects.set("d1/2026-05-31.sql", earlier);

		await expect(runNightlyCopy(bucket, NOW)).rejects.toBe(failure);
		expect(abort).toHaveBeenCalledOnce();
		expect([...objects]).toEqual([["d1/2026-05-31.sql", earlier]]);
		expect((await runs()).map((row) => row.details)).toEqual(['{"ok":false}']);

		// The error the owner needs is the first one, not that the result row failed too.
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(db, "update").mockReturnValueOnce({
			set: () => ({ where: () => Promise.reject(new Error("database unavailable")) }),
		} as unknown as ReturnType<typeof db.update>);
		await expect(runNightlyCopy(bucket, NOW)).rejects.toBe(failure);
		expect(JSON.parse(String(errors.mock.calls[0]?.[0]))).toMatchObject({
			step: "nightly-copy-record",
			message: "database unavailable",
		});
	});

	it("says why a database that is too large was not copied", async () => {
		await addAccount();
		// biome-ignore lint/correctness/useYield: it fails before its first statement, as the real one does
		vi.mocked(dumpDatabase).mockImplementationOnce(async function* () {
			throw new DatabaseTooLargeError("The database is too large to copy (99 bytes)");
		});
		const { bucket, objects, abort } = fakeBackupBucket();
		await expect(runNightlyCopy(bucket, NOW)).rejects.toBeInstanceOf(DatabaseTooLargeError);
		expect(abort).toHaveBeenCalledOnce();
		expect(objects.size).toBe(0);
		expect((await runs()).map((row) => row.details)).toEqual(['{"ok":false,"reason":"too-large"}']);
	});
});
