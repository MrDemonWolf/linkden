// @vitest-environment node
// Makes a copy on Cloudflare's own local engine and restores it the way the
// guide says. The other tests use libsql, which allows things D1 refuses.
// Everything lives in a new temporary folder; no network, no account.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readNightlyCopyStatus } from "@linkden/api/utils/nightly-copy";
import { DatabaseTooLargeError } from "@linkden/db/database-dump";
import * as schema from "@linkden/db/schema/index";
import { drizzle } from "drizzle-orm/d1";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { runNightlyCopy } from "../lib/nightly-copy";

const source = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@linkden/db", () => ({
	get db() {
		return source.db;
	},
}));

interface Env {
	SOURCE: D1Database;
	RESTORED: D1Database;
	BACKUPS_BUCKET: R2Bucket;
}

const pathTo = (relative: string) => join(import.meta.dirname, relative);
const MIGRATIONS = pathTo("../../../../packages/db/src/migrations/");
const WRANGLER = join(
	dirname(createRequire(import.meta.url).resolve("wrangler/package.json")),
	"bin/wrangler.js",
);
const COMPATIBILITY_DATE = /"compatibility_date":\s*"([^"]+)"/.exec(
	readFileSync(pathTo("../../wrangler.jsonc"), "utf8"),
)?.[1];

const NOW = new Date("2026-06-01T03:00:00Z");
const KEY = "d1/2026-06-01.sql";
const DIGEST = "a".repeat(64);
// D1 refuses a statement over 100,000 bytes, so this one must come in pieces.
const OVER_STATEMENT_LIMIT = "漢".repeat(60_000);
const LONG_TEXT = `It's "quoted"; -- \\ %\r\n😀`.repeat(2_000).slice(0, 40_000);
// D1 answers in JSON, where each of these takes six bytes.
const CONTROL_TEXT = "\u0001".repeat(3_000);
const LONG_TEXT_WITH_NUL = "漢漢\0".repeat(26_667).slice(0, 80_000);
// 5,000 bytes of UTF-8 in one message.
const MESSAGE = "😀éü".repeat(625);

// The two commands of the restore guide, letter for letter. The first ends old
// sign-ins. The second stops an old approval from publishing by itself.
const RESTORE_COMMANDS = [
	"DELETE FROM session; DELETE FROM verification;",
	"UPDATE publication_state SET approval_revision = NULL, current_revision = NULL, generation = generation + 1, next_visibility_boundary = NULL, last_schedule_attempt_at = NULL, schedule_failure_code = NULL, recovery_required = 0, recovery_revision = NULL;",
];

// The ledger as the deploy tool makes it now, and as older sites have it.
const LEDGERS = {
	text: "CREATE TABLE d1_migrations (id TEXT PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)",
	autoincrement:
		"CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)",
};

const migrationFiles = readdirSync(MIGRATIONS)
	.filter((file) => file.endsWith(".sql"))
	.sort();

async function fill(db: D1Database, ledger: keyof typeof LEDGERS) {
	const run = (query: string, ...values: unknown[]) =>
		db
			.prepare(query)
			.bind(...values)
			.run();
	for (const file of migrationFiles) {
		const statements = readFileSync(join(MIGRATIONS, file), "utf8").split(
			"--> statement-breakpoint",
		);
		for (const statement of statements) if (statement.trim()) await run(statement);
	}
	await run(LEDGERS[ledger]);
	for (const [i, file] of migrationFiles.entries()) {
		await run(
			"INSERT INTO d1_migrations (id, name, applied_at) VALUES (?, ?, '2026-01-01 00:00:00')",
			ledger === "text" ? String(i + 1) : i + 1,
			file,
		);
	}
	await run("INSERT INTO user (id, name, email) VALUES ('u1', 'Ada O''Neil', 'ada@example.com')");
	await run(
		"INSERT INTO account (id, account_id, provider_id, user_id, password, updated_at) VALUES ('a1', 'u1', 'credential', 'u1', 'salt:hash', 1)",
	);
	await run(
		"INSERT INTO two_factor (id, secret, backup_codes, user_id) VALUES ('t1', 'secret', 'codes', 'u1')",
	);
	await run(
		"INSERT INTO session (id, expires_at, token, updated_at, user_id) VALUES ('s1', 4102444800000, 'token', 1, 'u1')",
	);
	await run(
		"INSERT INTO verification (id, identifier, value, expires_at) VALUES ('v1', 'reset', 'token', 4102444800000)",
	);
	await run(
		"INSERT INTO block (id, type, title, position, config) VALUES ('b1', 'text', '', 0, ?)",
		LONG_TEXT,
	);
	await run(
		"INSERT INTO site_settings (key, value) VALUES ('custom_css', ?)",
		OVER_STATEMENT_LIMIT,
	);
	await run(
		"INSERT INTO link_click (id, block_id) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1200) SELECT 'c' || i, 'b1' FROM n",
	);
	for (const [i, message] of ["line 1\nline 2 😀", CONTROL_TEXT, LONG_TEXT_WITH_NUL].entries()) {
		await run(
			"INSERT INTO contact_submission (id, name, email, message) VALUES (?, '名前', 'visitor@example.com', ?)",
			`m${i + 1}`,
			message,
		);
	}
	// An approved draft with a scheduled change. A trigger copies it to publication_state.
	await run(
		"INSERT INTO publication_revision (revision, source_digest, target_id, renderer_source_id, public_origin, snapshot_json, approved_source_json, approved_source_digest, approval_revision, next_visibility_boundary, created_at) VALUES ('r1', ?1, 'site', ?1, 'https://example.com', '{}', '{}', ?1, 'r1', 5, 1)",
		DIGEST,
	);
	await run(
		"UPDATE publication_state SET last_good_revision = 'r0', recovery_required = 1, recovery_revision = 'r1', last_schedule_attempt_at = 2, schedule_failure_code = 'failed'",
	);
}

/** Adds messages of 5,000 bytes each. */
const addMessages = (db: D1Database, prefix: string, amount: number) =>
	db
		.prepare(
			"INSERT INTO contact_submission (id, name, email, message) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?1) SELECT ?2 || i, 'n', 'visitor@example.com', ?3 FROM n",
		)
		.bind(amount, prefix, MESSAGE)
		.run();

type Row = Record<string, unknown>;
const all = async (db: D1Database, query: string) => (await db.prepare(query).all<Row>()).results;
const count = async (db: D1Database, table: string) =>
	(await all(db, `SELECT count(*) AS n FROM "${table}"`))[0]?.n;

/** Tables, indexes, views and triggers, without Cloudflare's own. */
const schemaOf = async (db: D1Database) =>
	(await all(db, "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")).filter(
		(object) => !/^_cf_/i.test(String(object.tbl_name)),
	);

/** The type and the bytes of every column of every row, as one string per row. */
async function contents(db: D1Database, table: string): Promise<string[]> {
	const columns = (await all(db, `PRAGMA table_info("${table}")`)).map((column) => column.name);
	const cells = columns.map((name, i) => `typeof("${name}") AS t${i}, hex("${name}") AS h${i}`);
	const rows = await all(db, `SELECT ${cells.join(", ")} FROM "${table}" ORDER BY rowid`);
	return rows.map((row) => JSON.stringify(row));
}

describe("nightly copy on Cloudflare's local engine", () => {
	let folder: string;
	let configPath: string;

	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "linkden-nightly-copy-"));
		configPath = join(folder, "wrangler.jsonc");
		writeFileSync(
			configPath,
			JSON.stringify({
				name: "nightly-copy-test",
				compatibility_date: COMPATIBILITY_DATE,
				d1_databases: ["source", "restored"].map((name) => ({
					binding: name.toUpperCase(),
					database_name: `copy-${name}`,
					database_id: `copy-${name}-id`,
				})),
				r2_buckets: [{ binding: "BACKUPS_BUCKET", bucket_name: "copy-backups" }],
			}),
		);
		// Wrangler keeps a registry of running Workers in the home folder otherwise,
		// and Miniflare asks Cloudflare for a sample `request.cf`.
		vi.stubEnv("WRANGLER_REGISTRY_PATH", join(folder, "registry"));
		vi.stubEnv("WRANGLER_WRITE_LOGS", "false");
		vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		rmSync(folder, { recursive: true, force: true });
	});

	async function withEngine<T>(use: (env: Env) => Promise<T>): Promise<T> {
		const { env, dispose } = await getPlatformProxy<Env>({
			configPath,
			persist: { path: join(folder, "v3") },
			envFiles: [],
			remoteBindings: false,
		});
		try {
			return await use(env);
		} finally {
			await dispose();
		}
	}

	async function restore(file: string, signal: AbortSignal) {
		// A person's command. It gets no credentials, and its home is the temporary folder.
		const child = spawn(
			process.execPath,
			[
				WRANGLER,
				...["d1", "execute", "copy-restored", "--local"],
				...["--persist-to", folder, "--config", configPath, "--file", file],
			],
			{
				cwd: folder,
				// A group of its own: wrangler, the command under it and workerd all outlive the
				// signal Node sends. A test that gives up ends the group, or they stay for hours.
				detached: true,
				stdio: ["ignore", "pipe", "pipe"],
				env: {
					PATH: process.env.PATH,
					HOME: folder,
					XDG_CONFIG_HOME: folder,
					TMPDIR: folder,
					CI: "true",
					WRANGLER_WRITE_LOGS: "false",
					WRANGLER_SEND_METRICS: "false",
					WRANGLER_HIDE_BANNER: "true",
					CLOUDFLARE_CF_FETCH_ENABLED: "false",
				},
			},
		);
		const end = () => child.pid && process.kill(-child.pid, "SIGKILL");
		signal.addEventListener("abort", end, { once: true });
		let said = "";
		for (const stream of [child.stdout, child.stderr]) {
			stream.on("data", (text) => {
				said = `${said}${text}`.slice(-4_000);
			});
		}
		const [code] = await once(child, "close");
		signal.removeEventListener("abort", end);
		if (code !== 0) throw new Error(`wrangler d1 execute ended with ${code}:\n${said}`);
	}

	it.for(["text", "autoincrement"] as const)(
		"restores the whole database (%s ledger)",
		{ timeout: 60_000 },
		async (ledger, { signal }) => {
			const file = join(folder, "copy.sql");
			const run = await withEngine(async ({ SOURCE, BACKUPS_BUCKET }) => {
				await fill(SOURCE, ledger);
				const db = drizzle(SOURCE, { schema });
				source.db = db;
				expect(await runNightlyCopy(BACKUPS_BUCKET, NOW)).toBe("saved");

				const [row] = await all(SOURCE, "SELECT id FROM audit_log WHERE action = 'backup.nightly'");
				const head = await BACKUPS_BUCKET.head(KEY);
				expect(head?.size).toBeGreaterThan(0);
				expect(head?.customMetadata?.run).toBe(row?.id);
				const status = await readNightlyCopyStatus(db, BACKUPS_BUCKET, NOW);
				expect(status).toMatchObject({ state: "ok", lastCopy: { key: KEY, bytes: head?.size } });

				const object = await BACKUPS_BUCKET.get(KEY);
				writeFileSync(file, (await object?.text()) ?? "");
				return String(row?.id);
			});

			await restore(file, signal);

			await withEngine(async ({ SOURCE, RESTORED }) => {
				const schemaObjects = await schemaOf(SOURCE);
				expect(await schemaOf(RESTORED)).toEqual(schemaObjects);
				const tables = schemaObjects
					.filter((object) => object.type === "table")
					.map((object) => String(object.name))
					.filter((name) => !name.startsWith("sqlite_"));
				expect(tables).toEqual(expect.arrayContaining(["user", "block", "d1_migrations"]));

				// The copy was made before its own result was written.
				const details = `SELECT details FROM audit_log WHERE id = '${run}'`;
				expect(await all(RESTORED, details)).toEqual([{ details: null }]);
				expect(String((await all(SOURCE, details))[0]?.details)).toContain('"ok":true');
				await SOURCE.prepare("UPDATE audit_log SET details = NULL WHERE id = ?").bind(run).run();

				for (const table of tables) {
					const [actual, expected] = [
						await contents(RESTORED, table),
						await contents(SOURCE, table),
					];
					expect(actual.length, table).toBe(expected.length);
					// Not toEqual on the rows: a diff of values this long is unreadable.
					expect(actual.join("\n") === expected.join("\n"), table).toBe(true);
				}
				expect(await count(RESTORED, "link_click")).toBe(1200);
				expect(await all(RESTORED, "SELECT config FROM block")).toEqual([{ config: LONG_TEXT }]);
				expect(await all(RESTORED, "PRAGMA foreign_key_check")).toEqual([]);
				await expect(
					RESTORED.prepare(
						"INSERT INTO user (id, name, email) VALUES ('u2', 'n', 'other@example.com')",
					).run(),
				).rejects.toThrow("Only one admin user is allowed");
				const ledgerRows = await all(RESTORED, "SELECT name FROM d1_migrations ORDER BY rowid");
				expect(ledgerRows.map((row) => row.name)).toEqual(migrationFiles);

				// The restore guide's commands: old sign-ins and an old approval must not
				// work again, and the account stays as it was.
				const kept = ["user", "account", "two_factor"];
				const accountRows = () => Promise.all(kept.map((table) => contents(RESTORED, table)));
				const accountBefore = await accountRows();
				expect(accountBefore.map((rows) => rows.length)).toEqual([1, 1, 1]);
				const [before] = await all(RESTORED, "SELECT * FROM publication_state");
				expect(before).toMatchObject({
					approval_revision: "r1",
					current_revision: "r1",
					next_visibility_boundary: 5,
					recovery_required: 1,
					last_good_revision: "r0",
				});

				for (const command of RESTORE_COMMANDS) await RESTORED.exec(command);

				expect(await count(RESTORED, "session")).toBe(0);
				expect(await count(RESTORED, "verification")).toBe(0);
				expect(await accountRows()).toEqual(accountBefore);
				expect(await all(RESTORED, "SELECT * FROM publication_state")).toEqual([
					{
						...before,
						approval_revision: null,
						current_revision: null,
						generation: Number(before?.generation) + 1,
						next_visibility_boundary: null,
						last_schedule_attempt_at: null,
						schedule_failure_code: null,
						recovery_required: 0,
						recovery_revision: null,
					},
				]);
			});
		},
	);

	it("copies and restores a database near the size limit", async ({ signal }) => {
		const file = join(folder, "near.sql");
		const etag = await withEngine(async ({ SOURCE, BACKUPS_BUCKET }) => {
			await fill(SOURCE, "text");
			source.db = drizzle(SOURCE, { schema });
			await addMessages(SOURCE, "near-", 1_700);
			expect(await runNightlyCopy(BACKUPS_BUCKET, NOW)).toBe("saved");
			const saved = await BACKUPS_BUCKET.head(KEY);
			expect(saved?.size).toBeGreaterThan(8_000_000);

			const object = await BACKUPS_BUCKET.get(KEY);
			writeFileSync(file, (await object?.text()) ?? "");
			return saved?.etag;
		});

		// Wrangler must not open the folder while the engine holds it.
		await restore(file, signal);

		await withEngine(async ({ SOURCE, RESTORED, BACKUPS_BUCKET }) => {
			source.db = drizzle(SOURCE, { schema });
			expect(await count(RESTORED, "contact_submission")).toBe(
				await count(SOURCE, "contact_submission"),
			);
			// The database compares the texts: reading every row would be over 17 MB.
			const whole = await RESTORED.prepare(
				"SELECT count(*) AS n FROM contact_submission WHERE message = ?",
			)
				.bind(MESSAGE)
				.first("n");
			expect(whole).toBe(1_700);
			expect(await all(RESTORED, "PRAGMA foreign_key_check")).toEqual([]);

			await addMessages(SOURCE, "over-", 700);
			const nextNight = new Date("2026-06-02T03:00:00Z");
			await expect(runNightlyCopy(BACKUPS_BUCKET, nextNight)).rejects.toBeInstanceOf(
				DatabaseTooLargeError,
			);
			const [run] = await all(
				SOURCE,
				"SELECT resource_id, details FROM audit_log WHERE action = 'backup.nightly' ORDER BY created_at DESC LIMIT 1",
			);
			expect(run).toEqual({
				resource_id: "d1/2026-06-02.sql",
				details: '{"ok":false,"reason":"too-large"}',
			});
			// The refused copy leaves no file, and the earlier one is untouched.
			const { objects } = await BACKUPS_BUCKET.list();
			expect(objects.map(({ key, etag }) => ({ key, etag }))).toEqual([{ key: KEY, etag }]);
		});
	}, 120_000);
});
