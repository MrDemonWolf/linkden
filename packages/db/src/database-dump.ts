// ─── Full SQL dump of the database ──────────────────────────────────────────
// Yields one SQL statement at a time: tables, then rows, then indexes and
// triggers, so no trigger fires while a dump is loaded into an empty database.
// Pure SQL in, SQL out: the caller supplies `read`, which runs a list of
// queries in one D1 batch (one transaction) and returns their rows.

export type DumpRow = Record<string, unknown>;
export type DumpReader = (queries: string[]) => Promise<DumpRow[][]>;

interface Table {
	name: string;
	sql: string;
	columns: string[];
	parents: string[];
}

/** The database is over the size that one transaction can hand to the Worker. */
export class DatabaseTooLargeError extends Error {}

/**
 * All rows are read in one transaction, so they must fit in the Worker's memory
 * (128 MB) together. This is their stored size plus ROW_COST for each row. Text
 * with control characters counts six times: D1 answers in JSON, as \u0001.
 */
export const MAX_DUMP_BYTES = 12_000_000;
const ROW_COST = 200;
const CONTROL_CHARACTERS = "'*[\x01-\x08\x0b\x0c\x0e-\x1f]*'";
// D1 refuses a statement over 100,000 bytes. A UTF-16 unit is at most 3 bytes
// of UTF-8, so 30,000 units of literals always fit. Longer text is inserted
// empty and appended in pieces; escaping at most doubles a piece.
const MAX_LITERAL_UNITS = 30_000;
const PIECE_UNITS = 15_000;
// D1 has its own _cf_ tables and fails the whole query with SQLITE_AUTH when a
// pragma function is given one. So SQL must leave them out, before the pragma runs.
const TABLES = "m.type = 'table' AND lower(substr(m.name, 1, 4)) <> '_cf_'";
const SCHEMA = "SELECT type, name, sql FROM sqlite_master ORDER BY rowid";

const quoteName = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Text as a literal. SQL text cannot hold a NUL, so such text goes in as bytes. */
function textLiteral(value: string): string {
	if (!value.includes("\0")) return `'${value.replaceAll("'", "''")}'`;
	const hex = Array.from(new TextEncoder().encode(value), (b) => b.toString(16).padStart(2, "0"));
	return `CAST(X'${hex.join("")}' AS TEXT)`;
}

/** Cuts text into pieces without splitting a surrogate pair. */
function* pieces(value: string): Generator<string> {
	let start = 0;
	while (start < value.length) {
		let end = Math.min(start + PIECE_UNITS, value.length);
		const last = value.charCodeAt(end - 1);
		if (end < value.length && last >= 0xd800 && last <= 0xdbff) end--;
		yield value.slice(start, end);
		start = end;
	}
}

/** a + b + c, nested in halves: D1 refuses an expression more than 100 levels deep. */
function sum(terms: string[]): string {
	if (terms.length < 2) return terms[0] ?? "0";
	const half = terms.length >> 1;
	return `(${sum(terms.slice(0, half))} + ${sum(terms.slice(half))})`;
}

/** The size of a value as MAX_DUMP_BYTES counts it. */
const countedSize = (column: string) =>
	`coalesce(octet_length(${column}), 0) * iif(${column} GLOB ${CONTROL_CHARACTERS} OR instr(${column}, char(0)), 6, 1)`;

/** One number: what the rows of all tables take. */
function sizeQuery(tables: Table[]): string {
	const sizes = tables.map((table) => {
		const cells = table.columns.map((column) => countedSize(quoteName(column)));
		return `(SELECT coalesce(sum(${sum(cells)} + ${ROW_COST}), 0) FROM ${quoteName(table.name)})`;
	});
	return `SELECT ${sum(sizes)} AS bytes`;
}

/**
 * Every row of a table. Text comes back as it is; every other value comes back
 * as an SQL literal from SQLite's quote(), because JavaScript numbers lose
 * integers over 2^53 and the difference between 1 and 1.0. No row at all when
 * `fits` is false, so a database over the limit never reaches the Worker.
 */
function rowsQuery(table: Table, fits: string): string {
	const columns = table.columns.map(quoteName);
	const isText = columns.map((c) => `(typeof(${c}) = 'text')`).join(" || ");
	const values = columns.map(
		(c, i) => `CASE typeof(${c}) WHEN 'text' THEN ${c} ELSE quote(${c}) END AS c${i}`,
	);
	return `SELECT ${isText} AS kinds, ${values.join(", ")} FROM ${quoteName(table.name)} WHERE ${fits} ORDER BY rowid`;
}

function* rowStatements(table: Table, row: DumpRow): Generator<string> {
	const name = quoteName(table.name);
	const kinds = String(row.kinds);
	const cells = table.columns.map((column, i) => {
		const value = String(row[`c${i}`]);
		const isText = kinds[i] === "1";
		// Text that can't fit in one statement goes in as pieces. Its whole literal is never made.
		const isLong = isText && value.length > MAX_LITERAL_UNITS;
		const literal = isLong ? "''" : isText ? textLiteral(value) : value;
		return { column, value, isText, isLong, literal };
	});
	let used = cells.reduce((sum, cell) => sum + cell.literal.length, 0);
	const long = cells.filter((cell) => cell.isLong);
	if (used > MAX_LITERAL_UNITS) {
		// The longest text moves out first, so a short column with a CHECK keeps its value.
		const byLength = [...cells].sort((a, b) => b.literal.length - a.literal.length);
		for (const cell of byLength) {
			if (used <= MAX_LITERAL_UNITS) break;
			if (!cell.isText || cell.isLong) continue;
			used -= cell.literal.length - 2;
			cell.literal = "''";
			long.push(cell);
		}
		if (used > MAX_LITERAL_UNITS) {
			const column = byLength.find((cell) => !cell.isText)?.column;
			throw new Error(`Cannot copy ${table.name}.${column}: a binary value is too large`);
		}
	}
	yield `INSERT INTO ${name} (${table.columns.map(quoteName).join(",")}) VALUES(${cells.map((cell) => cell.literal).join(",")});`;
	// Rows go in by rising rowid, so the newest row is the one just inserted.
	for (const cell of long) {
		const column = quoteName(cell.column);
		for (const piece of pieces(cell.value)) {
			yield `UPDATE ${name} SET ${column} = ${column} || ${textLiteral(piece)} WHERE rowid = (SELECT max(rowid) FROM ${name});`;
		}
	}
}

/** Tables with the ones they reference first, so rows load in any foreign key mode. */
function parentsFirst(tables: Table[]): Table[] {
	const byName = new Map(tables.map((t) => [t.name, t]));
	const done = new Set<string>();
	const ordered: Table[] = [];
	const visit = (table: Table) => {
		if (done.has(table.name)) return;
		done.add(table.name);
		for (const parent of table.parents) {
			const found = byName.get(parent);
			if (found) visit(found);
		}
		ordered.push(table);
	};
	tables.forEach(visit);
	return ordered;
}

/**
 * Every table (the migrations ledger too), row, index, view and trigger, without
 * SQLite's and Cloudflare's internal tables. One batch reads every row, the size
 * and the schema again, so the copy is the database as of one moment. Throws when
 * the schema changed before that batch, and DatabaseTooLargeError over `maxBytes`.
 */
export async function* dumpDatabase(
	read: DumpReader,
	maxBytes = MAX_DUMP_BYTES,
): AsyncGenerator<string> {
	const [objects = [], columns = [], references = []] = await read([
		SCHEMA,
		`SELECT m.name AS tableName, c.name AS name FROM sqlite_master AS m JOIN pragma_table_info(m.name) AS c WHERE ${TABLES} ORDER BY m.rowid, c.cid`,
		`SELECT m.name AS tableName, f."table" AS parent FROM sqlite_master AS m JOIN pragma_foreign_key_list(m.name) AS f WHERE ${TABLES}`,
	]);
	// SQLite makes unnamed indexes itself; they have no SQL.
	const own = objects.filter((o) => o.sql && !/^(sqlite_|_cf_)/i.test(String(o.name)));
	const tables = parentsFirst(
		own
			.filter((o) => o.type === "table")
			.map((o) => ({
				name: String(o.name),
				sql: String(o.sql),
				columns: columns.filter((c) => c.tableName === o.name).map((c) => String(c.name)),
				parents: references.filter((f) => f.tableName === o.name).map((f) => String(f.parent)),
			})),
	);
	if (tables.length === 0) return;

	const check = (rows: DumpRow[] = []) => {
		const bytes = Number(rows[0]?.bytes);
		if (bytes <= maxBytes) return;
		throw new DatabaseTooLargeError(`The database is too large to copy (${bytes} bytes)`);
	};
	const size = sizeQuery(tables);
	check((await read([size]))[0]);
	// Asked again with the rows, because the database can change in between. The
	// same count both times: control characters can replace text of equal length.
	const [now = [], total, ...rowsByTable] = await read([
		SCHEMA,
		size,
		...tables.map((table) => rowsQuery(table, `(${size}) <= ${maxBytes}`)),
	]);
	check(total);
	if (JSON.stringify(now) !== JSON.stringify(objects)) {
		throw new Error("The database schema changed during the copy");
	}

	yield "PRAGMA defer_foreign_keys=TRUE;";
	for (const table of tables) yield `${table.sql};`;
	for (const [i, table] of tables.entries()) {
		for (const row of rowsByTable[i] ?? []) yield* rowStatements(table, row);
		rowsByTable[i] = [];
	}
	for (const type of ["index", "view", "trigger"]) {
		for (const object of own) if (object.type === type) yield `${object.sql};`;
	}
}
