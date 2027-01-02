import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// Counts the JavaScript a visitor's browser asks for on "/", from a finished
// `next build`, and fails when it grows past LIMIT, or the stylesheet past STYLE_LIMIT. Nothing is deployed or fetched.
// Usage: bun scripts/public-page-js.ts [--report]

/** Bytes, gzip level 9. It only goes down: take code out of the first download instead. */
export const LIMIT = 180_000;

/** The one stylesheet that every page waits for (src/index.css), gzip level 9. It only goes down too. */
export const STYLE_LIMIT = 33_000;

/** Words that only the parts loaded on demand contain. One in a first file means that part came along. */
export const LATE_MARKERS = {
	"the privacy banner": "Accept selected",
	"the share menu": "Scan with a phone camera",
	// Not the agreement sentence: the empty boxes that hold the form's place have it too.
	"the contact form": "Send another message",
	// Shader source: a function name such as MeshGradient does not survive minifying.
	"the animated banner": "u_distortion",
	// Next sends error boundaries along with every page.
	"the branded error page": "The lights went out",
};

const NO_BUILD = "No build found. Run bun run build first.";
const NO_SCRIPTS =
	"No JavaScript is listed for /. Next may have changed .next/diagnostics/route-bundle-stats.json: update firstLoadFiles in scripts/public-page-js.ts.";

export const gzipSize = (contents: string | Uint8Array) => gzipSync(contents, { level: 9 }).length;

interface Options {
	/** The Next build folder. */
	build: string;
	/** Print the numbers and never fail on them. */
	report?: boolean;
	limit?: number;
	styleLimit?: number;
	log?: (line: string) => void;
}

/** Next names a chunk by its address or its place in the build folder; both end the same way. */
const chunkPath = (name: string) => name.slice(Math.max(0, name.indexOf("static/")));

function firstLoadFiles(build: string): string[] | null {
	const file = path.join(build, "diagnostics/route-bundle-stats.json");
	if (!existsSync(file)) return null;
	const stats: unknown = JSON.parse(readFileSync(file, "utf8"));
	const rows = (Array.isArray(stats) ? stats : Object.values(stats ?? {}).find(Array.isArray)) as
		| { route?: string; firstLoadChunkPaths?: string[] }[]
		| undefined;
	const row = rows?.find(({ route }) => route === "/");
	if (!row) return null;
	// A row without scripts is not a missing build: the caller says what to change.
	return [...new Set((row.firstLoadChunkPaths ?? []).map(chunkPath))].filter((name) =>
		name.endsWith(".js"),
	);
}

/** Returns the exit code. */
export function checkPublicPageJs({
	build,
	report = false,
	limit = LIMIT,
	styleLimit = STYLE_LIMIT,
	log = console.log,
}: Options): number {
	const files = firstLoadFiles(build);
	if (!files) {
		log(NO_BUILD);
		return 1;
	}
	if (files.length === 0) {
		log(NO_SCRIPTS);
		return 1;
	}
	const manifest = JSON.parse(readFileSync(path.join(build, "build-manifest.json"), "utf8")) as {
		rootMainFiles?: string[];
	};
	const shared = new Set((manifest.rootMainFiles ?? []).map(chunkPath));
	const read = (name: string) => readFileSync(path.join(build, name), "utf8");

	let total = 0;
	const print = (title: string, names: string[]) => {
		const sizes = names.map((name) => ({ name, size: gzipSize(read(name)) }));
		const sum = sizes.reduce((all, { size }) => all + size, 0);
		total += sum;
		log(`${title}: ${sum.toLocaleString("en-US")} bytes in ${names.length} files`);
		for (const { name, size } of sizes.sort((a, b) => b.size - a.size))
			log(`  ${size.toLocaleString("en-US").padStart(8)}  ${name}`);
	};
	print(
		"Next and React",
		files.filter((name) => shared.has(name)),
	);
	print(
		"This page",
		files.filter((name) => !shared.has(name)),
	);
	log(
		`Total: ${total.toLocaleString("en-US")} bytes gzip. Limit: ${limit.toLocaleString("en-US")}.`,
	);

	const problems: string[] = [];
	if (total > limit)
		problems.push(
			`Too heavy by ${(total - limit).toLocaleString("en-US")} bytes. The files above are a visitor's first download. Load new code with import() when it is needed, or take it out. Don't raise the limit.`,
		);
	const chunks = path.join(build, "static/chunks");
	const built = readdirSync(chunks, { recursive: true }).map(
		(name) => `static/chunks/${String(name).split(path.sep).join("/")}`,
	);
	// The other stylesheets of the build hold only font rules, a few KB each.
	const styles = Math.max(
		0,
		...built.filter((name) => name.endsWith(".css")).map((name) => gzipSize(read(name))),
	);
	log(
		`Stylesheet: ${styles.toLocaleString("en-US")} bytes gzip. Limit: ${styleLimit.toLocaleString("en-US")}.`,
	);
	if (!styles) problems.push("No stylesheet in this build: update scripts/public-page-js.ts.");
	if (styles > styleLimit)
		problems.push(
			`The stylesheet is too heavy by ${(styles - styleLimit).toLocaleString("en-US")} bytes. Every page waits for it before it shows anything.`,
		);
	const everything = built.filter((name) => name.endsWith(".js"));
	for (const [part, marker] of Object.entries(LATE_MARKERS)) {
		const holders = everything.filter((name) => read(name).includes(marker));
		const early = holders.filter((name) => files.includes(name));
		if (early.length)
			problems.push(`${part} is in the first download ("${marker}" in ${early.join(", ")})`);
		// A changed text would otherwise pass without checking anything.
		else if (!holders.length)
			problems.push(`${part} is nowhere in this build: update its marker "${marker}"`);
	}
	for (const problem of problems) log(`- ${problem}`);
	return problems.length && !report ? 1 : 0;
}

/**
 * The files a browser downloads at once for `entry`: the file itself and all it
 * imports statically, however deep. `import("./x")` is left out: it loads later.
 */
export function staticImports(directory: string, entry: string): string[] {
	const seen = new Set<string>();
	const visit = (file: string) => {
		if (seen.has(file)) return;
		seen.add(file);
		const source = readFileSync(path.join(directory, file), "utf8");
		for (const [, target] of source.matchAll(
			/(?:\bfrom|\bimport)\s*["'](\.{1,2}\/[^"']+\.js)["']/g,
		))
			visit(path.posix.normalize(path.posix.join(path.posix.dirname(file), target!)));
	};
	visit(path.posix.normalize(entry));
	return [...seen];
}

if (import.meta.main)
	process.exitCode = checkPublicPageJs({
		build: fileURLToPath(new URL("../apps/web/.next", import.meta.url)),
		report: process.argv.includes("--report"),
	});
