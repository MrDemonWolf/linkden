// @vitest-environment node
import { type Client, createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
	DatabaseTooLargeError,
	type DumpReader,
	type DumpRow,
	dumpDatabase,
	MAX_DUMP_BYTES,
} from "../database-dump";
import { createTestDb, type TestDb } from "../testing";

const DAY_MS = 24 * 60 * 60 * 1000;
const DIGEST = "a".repeat(64);

const LEDGERS = {
	text: "CREATE TABLE d1_migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
	autoincrement:
		"CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
};
type Ledger = keyof typeof LEDGERS;

const quoted = (name: unknown) => `"${String(name).replaceAll('"', '""')}"`;
const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** Runs the queries in one batch, as the Worker does on D1. */
function readerFor(db: TestDb): DumpReader {
	return async (queries) => {
		const [first, ...rest] = queries.map((q) => db.all<DumpRow>(sql.raw(q)));
		return first ? db.batch([first, ...rest]) : [];
	};
}

/** The reader, with `after` run once each call has its answer. */
function hooked(read: DumpReader, after: (call: number) => Promise<unknown>) {
	const state = { calls: 0 };
	const reader: DumpReader = async (queries) => {
		const rows = await read(queries);
		state.calls++;
		await after(state.calls);
		return rows;
	};
	return { state, reader };
}

async function dump(read: DumpReader, maxBytes?: number): Promise<string[]> {
	const statements: string[] = [];
	for await (const statement of dumpDatabase(read, maxBytes)) statements.push(statement);
	return statements;
}

/** A failed dump, with what it had written until then. */
async function failedDump(read: DumpReader, maxBytes?: number) {
	const statements: string[] = [];
	try {
		for await (const statement of dumpDatabase(read, maxBytes)) statements.push(statement);
	} catch (error) {
		return { error: error as Error, statements };
	}
	throw new Error("The dump did not fail");
}

/** The size the first check counts, read from its refusal. */
async function countedSize(read: DumpReader): Promise<number> {
	const { error } = await failedDump(read, 1);
	expect(error).toBeInstanceOf(DatabaseTooLargeError);
	return Number(/\((\d+) bytes\)/.exec(error.message)?.[1]);
}

async function load(statements: string[]): Promise<Client> {
	const client = createClient({ url: ":memory:" });
	await client.execute("PRAGMA foreign_keys = ON;");
	await client.executeMultiple(statements.join("\n"));
	return client;
}

async function tableNames(client: Client): Promise<string[]> {
	const { rows } = await client.execute(
		"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
	);
	return rows.map((row) => String(row.name));
}

/** The type and the bytes of every column of every row. */
async function contents(client: Client, table: string) {
	const info = await client.execute(`PRAGMA table_info(${quoted(table)})`);
	const columns = info.rows.map((row) => quoted(row.name));
	const { rows } = await client.execute(
		`SELECT ${columns.map((c) => `typeof(${c}), hex(${c})`).join(", ")} FROM ${quoted(table)} ORDER BY ${columns[0]}`,
	);
	return rows.map((row) => Array.from(row));
}

async function schemaOf(client: Client) {
	const { rows } = await client.execute(
		"SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name",
	);
	return rows.map((row) => Array.from(row));
}

async function expectSameDatabase(copy: Client, original: Client) {
	expect(await schemaOf(copy)).toEqual(await schemaOf(original));
	for (const table of await tableNames(original)) {
		const [actual, expected] = [await contents(copy, table), await contents(original, table)];
		// Not toEqual on the whole table: a diff of values this long never ends.
		expect(actual.length, table).toBe(expected.length);
		expect(JSON.stringify(actual) === JSON.stringify(expected), table).toBe(true);
	}
	expect((await copy.execute("PRAGMA foreign_key_check")).rows).toEqual([]);
}

function insertRevision(
	client: Client,
	index: number,
	snapshot: string,
	approvedSource: string | null = null,
) {
	const revision = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
	return client.execute({
		sql: "INSERT INTO publication_revision (revision, source_digest, target_id, renderer_source_id, public_origin, snapshot_json, approved_source_json, approved_source_digest, approval_revision, status, created_at) VALUES (?, ?, 'site', ?, 'https://example.com', ?, ?, ?, ?, 'draft', ?)",
		args: [
			revision,
			DIGEST,
			DIGEST,
			snapshot,
			approvedSource,
			approvedSource && DIGEST,
			approvedSource && revision,
			1_700_000_000_000 + index * DAY_MS,
		],
	});
}

/** A row in every table, with the values that are easiest to get wrong. */
async function filledDatabase(ledger: Ledger = "text") {
	const { db, client } = await createTestDb();
	await client.execute(LEDGERS[ledger]);
	for (let i = 1; i <= 16; i++) {
		await client.execute({
			sql: "INSERT INTO d1_migrations (id, name, applied_at) VALUES (?, ?, '2026-01-01')",
			args: [ledger === "text" ? `000${i}` : i, `migration ${i}`],
		});
	}
	await client.executeMultiple(`
		INSERT INTO user (id, name, email) VALUES ('u1', 'Ada "A" O''Neil', 'ada@example.com');
		INSERT INTO session (id, expires_at, token, updated_at, user_id) VALUES ('s1', 9007199254740993, 'token', 1, 'u1');
		INSERT INTO account (id, account_id, provider_id, user_id, password, updated_at) VALUES ('a1', 'u1', 'credential', 'u1', 'salt:hash', 1);
		INSERT INTO verification (id, identifier, value, expires_at) VALUES ('v1', 'reset', '', 1);
		INSERT INTO two_factor (id, secret, backup_codes, user_id) VALUES ('t1', 'secret', 'codes', 'u1');
		INSERT INTO block (id, type, title, url, position) VALUES ('b1', 'link', NULL, '', 0);
		INSERT INTO link_click (id, block_id) VALUES ('c1', 'b1');
		INSERT INTO page_view (id, referrer) VALUES ('p1', NULL);
		INSERT INTO audit_log (id, action, details) VALUES ('l1', 'test', x'00ff');
		INSERT INTO contact_quota (id, day, reserved) VALUES ('site', '2026-01-01', 1);
		INSERT INTO social_network (slug, url) VALUES ('github', 'https://example.com/a?b=1&c=''2''');
		INSERT INTO contact_submission (id, name, email, message, rating) VALUES ('m1', 'n', 'e', 'm', 1.5);
	`);
	const awkward = "a'b\"c`; DROP TABLE block; -- x\r\ny\n/* 😀 */ \\ %";
	await client.execute({
		sql: "INSERT INTO block (id, type, title, position, config) VALUES ('b2', 'text', ?, 1, ?)",
		// The first emoji lies across the 15,000 unit edge of a piece.
		args: [awkward, `${"x".repeat(14_999)}${"😀".repeat(12_000)}${"'".repeat(30_000)}`],
	});
	for (const [key, value] of [
		["custom_css", "漢".repeat(100_000)],
		// Short enough to stay in its INSERT: the largest one in bytes.
		["bio", "漢".repeat(29_900)],
	] as const) {
		await client.execute({
			sql: "INSERT INTO site_settings (key, value) VALUES (?, ?)",
			args: [key, value],
		});
	}
	await insertRevision(client, 1, JSON.stringify({ a: "z".repeat(899_992) }));
	// A published row: the triggers would refuse to insert or edit it again.
	await client.executeMultiple(`
		UPDATE publication_revision SET status = 'publishing', runner_id = 'r', started_at = 1;
		UPDATE publication_revision SET status = 'published', artifact_digest = '${DIGEST}', deployment_id = 'd', provider_version_id = 'p', artifact_manifest_json = '{}', finished_at = 2;
	`);
	await insertRevision(client, 2, "{}");
	return { db, client, read: readerFor(db) };
}

describe("dumpDatabase", () => {
	it.each(["text", "autoincrement"] as const)(
		"copies every table and schema object (%s ledger)",
		async (ledger) => {
			const { client, read } = await filledDatabase(ledger);
			for (const table of await tableNames(client)) {
				const { rows } = await client.execute(`SELECT count(*) AS n FROM ${quoted(table)}`);
				expect(Number(rows[0]?.n), `${table} needs a row in filledDatabase`).toBeGreaterThan(0);
			}
			await expectSameDatabase(await load(await dump(read)), client);
		},
	);

	it("keeps the rules", async () => {
		const { read } = await filledDatabase("autoincrement");
		const copy = await load(await dump(read));
		await expect(
			copy.execute("INSERT INTO user (id, name, email) VALUES ('u2', 'n', 'other@example.com')"),
		).rejects.toThrow("Only one admin user is allowed");
		await copy.execute("INSERT INTO d1_migrations (name) VALUES ('next')");
		const { rows } = await copy.execute("SELECT id FROM d1_migrations WHERE name = 'next'");
		expect(rows[0]?.id).toBe(17);
	});

	it("never writes a statement D1 refuses", async () => {
		const { read } = await filledDatabase();
		const largest = Math.max(...(await dump(read)).map(byteLength));
		expect(largest).toBeLessThanOrEqual(100_000);
		// The fixture does come close to the limit.
		expect(largest).toBeGreaterThan(89_000);
	});

	it("loads rows before indexes and triggers", async () => {
		const { read } = await filledDatabase();
		const statements = await dump(read);
		const lastRow = statements.findLastIndex((s) => /^(INSERT|UPDATE) /.test(s));
		const firstRule = statements.findIndex((s) => /^CREATE (UNIQUE )?(INDEX|TRIGGER) /.test(s));
		expect(lastRow).toBeGreaterThan(0);
		expect(firstRule).toBeGreaterThan(lastRow);
	});

	it("never asks about Cloudflare's own tables", async () => {
		const { client, read } = await filledDatabase();
		for (const name of ["_cf_KV", "_CF_METADATA"]) {
			await client.execute(
				`CREATE TABLE "${name}" (key TEXT PRIMARY KEY, parent TEXT REFERENCES "${name}"(key))`,
			);
			await client.execute(`INSERT INTO "${name}" (key) VALUES ('k')`);
		}
		// D1 fails the whole query; libsql answers it.
		const likeD1: DumpReader = async (queries) => {
			const results = await read(queries);
			results.forEach((rows, i) => {
				if (!queries[i]?.includes("pragma_")) return;
				if (rows.some((row) => /^_cf_/i.test(String(row.tableName)))) {
					throw new Error("not authorized: SQLITE_AUTH");
				}
			});
			return results;
		};
		const statements = await dump(likeD1);
		expect(statements.length).toBeGreaterThan(0);
		expect(statements.filter((s) => /_cf_/i.test(s))).toEqual([]);
	});

	it("copies one moment", async () => {
		const { client, read } = await filledDatabase();
		await client.execute(`
			INSERT INTO link_click (id, block_id)
			WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1200)
			SELECT 'click' || i, 'b' || (1 + i % 2) FROM n
		`);
		const { state, reader } = hooked(read, (call) =>
			client.executeMultiple(`
				INSERT INTO block (id, type, position) VALUES ('new${call}', 'link', 1);
				INSERT INTO link_click (id, block_id) VALUES ('new${call}', 'new${call}');
			`),
		);
		const copy = await load(await dump(reader));
		expect(state.calls).toBe(3);
		expect((await copy.execute("PRAGMA foreign_key_check")).rows).toEqual([]);
		// Both rows of the first two pairs, neither row of the third.
		for (const table of ["block", "link_click"]) {
			const { rows } = await copy.execute(
				`SELECT id FROM ${table} WHERE id LIKE 'new%' ORDER BY id`,
			);
			expect(rows.map((row) => row.id)).toEqual(["new1", "new2"]);
		}
	});

	it("stops when the schema changes during the copy", async () => {
		const { client, read } = await filledDatabase();
		const { reader } = hooked(read, async (call) => {
			if (call === 2) await client.execute("CREATE TABLE late (id TEXT)");
		});
		const { error, statements } = await failedDump(reader);
		expect(error.message).toBe("The database schema changed during the copy");
		expect(statements).toEqual([]);
	});

	it("refuses a database over the limit", async () => {
		const { read } = await filledDatabase();
		const { state, reader } = hooked(read, async () => {});
		const { error, statements } = await failedDump(reader, 1_000);
		expect(error).toBeInstanceOf(DatabaseTooLargeError);
		expect(state.calls).toBe(2);
		expect(statements).toEqual([]);

		const size = Number(/\((\d+) bytes\)/.exec(error.message)?.[1]);
		expect(size).toBeGreaterThan(1_000);
		expect(size).toBeLessThan(MAX_DUMP_BYTES);
		expect((await failedDump(read, size - 1)).error).toBeInstanceOf(DatabaseTooLargeError);
		expect((await dump(read, size)).length).toBeGreaterThan(0);
	});

	it("refuses a database that grew over the limit", async () => {
		const { client, read } = await filledDatabase();
		const limit = (await countedSize(read)) + 1_000;
		let answer: DumpRow[][] = [];
		const { state, reader } = hooked(
			async (queries) => {
				answer = await read(queries);
				return answer;
			},
			async (call) => {
				if (call !== 2) return;
				await client.execute({
					sql: "INSERT INTO site_settings (key, value) VALUES ('late', ?)",
					args: ["z".repeat(200_000)],
				});
			},
		);
		const { error, statements } = await failedDump(reader, limit);
		expect(error).toBeInstanceOf(DatabaseTooLargeError);
		expect(state.calls).toBe(3);
		expect(statements).toEqual([]);
		// After the schema and the size: one answer for each table, none with a row.
		const rows = answer.slice(2);
		expect(rows).toHaveLength((await tableNames(client)).length);
		expect(rows.every((table) => table.length === 0)).toBe(true);
	});

	it("refuses a database whose text became control characters", async () => {
		const { client, read } = await filledDatabase();
		const setMessage = (message: string) =>
			client.execute({
				sql: "UPDATE contact_submission SET message = ? WHERE id = 'm1'",
				args: [message],
			});
		await setMessage("a".repeat(5_000));
		const limit = (await countedSize(read)) + 1_000;
		let answer: DumpRow[][] = [];
		const { state, reader } = hooked(
			async (queries) => {
				answer = await read(queries);
				return answer;
			},
			// The stored size stays the same; only the counted size grows.
			async (call) => {
				if (call === 2) await setMessage("\x01".repeat(5_000));
			},
		);
		const { error, statements } = await failedDump(reader, limit);
		expect(error).toBeInstanceOf(DatabaseTooLargeError);
		expect(state.calls).toBe(3);
		expect(statements).toEqual([]);
		const rows = answer.slice(2);
		expect(rows).toHaveLength((await tableNames(client)).length);
		expect(rows.every((table) => table.length === 0)).toBe(true);
	});

	it("counts control characters six times", async () => {
		const { db, client } = await createTestDb();
		await client.execute(
			"INSERT INTO contact_submission (id, name, email, message) VALUES ('m1', 'n', 'e', '')",
		);
		const sizeWith = async (message: string) => {
			await client.execute(`UPDATE contact_submission SET message = ${message}`);
			return countedSize(readerFor(db));
		};
		const letters = await sizeWith(`'${"a".repeat(5_000)}'`);
		expect(await sizeWith(`'${"\x01".repeat(5_000)}'`)).toBe(letters + 25_000);
		const withNul = `'${"a".repeat(2_500)}' || char(0) || '${"a".repeat(2_499)}'`;
		expect(await sizeWith(withNul)).toBe(letters + 25_000);
		expect(await sizeWith(`'${"\r\n\t\n\t".repeat(1_000)}'`)).toBe(letters);
	});

	it("nests long sums, so more columns never pass the limit on expressions", async () => {
		// libsql allows 1,000 levels and D1 only 100: a flat a + b + c is one level for each term.
		const { db, client } = await createTestDb();
		const columns = Array.from({ length: 1_200 }, (_, i) => `c${i} TEXT`);
		await client.execute(`CREATE TABLE wide (${columns.join(", ")})`);
		await client.execute("INSERT INTO wide (c0) VALUES ('four')");
		expect(await countedSize(readerFor(db))).toBeGreaterThanOrEqual(204);
	});

	it("writes text with a NUL as bytes", async () => {
		// libsql cuts such text when it reads it and D1 does not, hence the stub.
		const stub =
			(value: string): DumpReader =>
			async (queries) => {
				const schema = [{ type: "table", name: "note", sql: "CREATE TABLE note (body TEXT)" }];
				if (queries[1]?.includes("pragma_"))
					return [schema, [{ tableName: "note", name: "body" }], []];
				if (queries.length === 1) return [[{ bytes: 1 }]];
				return [schema, [{ bytes: 1 }], [{ kinds: "1", c0: value }]];
			};
		expect(await dump(stub("a\0b"))).toContain(
			`INSERT INTO "note" ("body") VALUES(CAST(X'610062' AS TEXT));`,
		);

		const long = await dump(stub(`${"漢".repeat(14_999)}\0`.repeat(3)));
		expect(long.filter((s) => s.startsWith("UPDATE"))).toHaveLength(3);
		expect(Math.max(...long.map(byteLength))).toBeLessThanOrEqual(100_000);
	});

	it("stops on a blob that is too large", async () => {
		const { client, read } = await filledDatabase();
		await client.execute("CREATE TABLE note (label TEXT, data BLOB)");
		await client.execute("INSERT INTO note VALUES ('private words', zeroblob(20000))");
		const { error } = await failedDump(read);
		expect(error.message).toBe("Cannot copy note.data: a binary value is too large");
	});

	it("copies text of every length near the limit", async () => {
		const { db, client } = await createTestDb();
		for (let i = 0; i < 99; i++) {
			const text = "z".repeat(29_100 + i * 10);
			await client.execute({
				sql: "INSERT INTO block (id, type, position, config) VALUES (?, 'text', ?, ?)",
				args: [`b${i}`, i, text],
			});
			await insertRevision(client, i, text);
		}
		const source = JSON.stringify({ a: "s".repeat(20_000) });
		await insertRevision(client, 99, source, source);

		const statements = await dump(readerFor(db));
		const inserts = statements.filter((s) => s.startsWith('INSERT INTO "publication_revision"'));
		expect(inserts).toHaveLength(100);
		expect(inserts.filter((s) => !s.includes("'draft'"))).toEqual([]);
		// Rows on both sides of the limit: some kept whole, some written in pieces.
		const updates = statements.filter((s) => s.startsWith("UPDATE "));
		expect(updates.length).toBeGreaterThan(0);
		expect(inserts.some((s) => s.length > 29_000)).toBe(true);
		await expectSameDatabase(await load(statements), client);
	});
});
