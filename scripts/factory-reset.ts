import {
	checkFlags,
	fail,
	findLocalD1Files,
	getArg,
	openSqlite,
	parseWranglerJson,
	readLine,
	requireRemoteForTarget,
	resolveDbName,
	wranglerRemote,
	wranglerRemoteFile,
} from "./lib/d1";
import { factoryResetQuestion, factoryResetStatements, LIST_TABLES_SQL } from "./lib/reset-sql";

const USAGE = `Usage: bun reset:factory -- --confirm [--remote] [--db <name>] [--confirm-db <name>]

Deletes ALL data in the database: the admin account, links, settings, social
links, analytics, messages and the audit log. The schema and migration history
are kept. On a live site, uploaded images go with the daily cleanup, and the
nightly copies stay in the backups bucket for about 30 days.

  (default)  the local dev databases (bun dev and bun dev:server). Stop the dev
             server first.
  --remote   a Cloudflare D1 database through wrangler: --db, else
             LINKDEN_DB_NAME, else linkden-db (the prod stage; another stage
             uses linkden-db-<stage>). It shows the account in the database and
             asks you to type the name (or pass --confirm-db <name> when not on
             a terminal). Take an export first:
             wrangler d1 export <db> --remote --output=before-reset.sql

--db is only for --remote.`;

async function resetRemote(args: string[]) {
	const dbName = resolveDbName(args);
	const mismatch = "Confirmation did not match. Nothing was changed.";
	const isTerminal = process.stdin.isTTY;
	if (!isTerminal && getArg(args, "confirm-db")?.trim() !== dbName) fail(mismatch);

	const read = (query: string) =>
		parseWranglerJson(wranglerRemote(dbName, ["--json", "--command", query], true))[0] ?? [];
	const tables = read(LIST_TABLES_SQL).map((row) => String(row.name));
	const statements = factoryResetStatements(tables);
	if (statements.length < 2) fail(`"${dbName}" has no data tables. Nothing was changed.`);
	if (isTerminal) {
		const email = tables.includes("user")
			? read('SELECT email FROM "user" LIMIT 1')[0]?.email
			: null;
		const typed = await readLine(
			factoryResetQuestion(dbName, email == null ? null : String(email)),
		);
		if (typed.trim() !== dbName) fail(mismatch);
	}

	// One `--file` run: wrangler imports the file as a single unit and the
	// database returns to its original state if any statement fails — never a
	// half-wiped database reported as reset.
	console.log(`Factory resetting the Cloudflare D1 database "${dbName}"...`);
	wranglerRemoteFile(dbName, statements);
	console.log(`Factory reset complete: emptied ${statements.length - 1} tables in "${dbName}".`);
}

async function resetLocal() {
	const files = findLocalD1Files();
	if (files.length === 0) {
		fail("No local D1 database found. Nothing to reset (pass --remote for production).");
	}
	console.log("Factory resetting the local dev databases...");
	let resetAny = false;
	for (const { label, file } of files) {
		const db = await openSqlite(file);
		try {
			const tables = db
				.query(LIST_TABLES_SQL)
				.all()
				.map((row) => String(row.name));
			if (!tables.includes("user")) continue;
			const statements = factoryResetStatements(tables);
			// All-or-nothing per database.
			db.transaction(() => {
				for (const statement of statements) db.run(statement);
			})();
			console.log(`  ${label}: emptied ${statements.length - 1} tables`);
			resetAny = true;
		} finally {
			db.close();
		}
	}
	if (!resetAny) fail("No local database with the LinkDen schema was found.");
	console.log("Factory reset complete. Open /admin/setup to create the admin account again.");
}

async function main() {
	const args = process.argv.slice(2);
	if (!args.includes("--confirm")) {
		console.error(USAGE);
		process.exit(1);
	}
	checkFlags(args, {
		confirm: "boolean",
		remote: "boolean",
		db: "string",
		"confirm-db": "string",
	});
	requireRemoteForTarget(args);
	if (args.includes("--remote")) await resetRemote(args);
	else await resetLocal();
}

main().catch((error: unknown) => {
	fail(error instanceof Error ? error.message : String(error));
});
