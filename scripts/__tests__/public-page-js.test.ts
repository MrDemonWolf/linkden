// @vitest-environment node
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { checkPublicPageJs, gzipSize, LATE_MARKERS, LIMIT, staticImports } from "../public-page-js";

const repo = path.resolve(__dirname, "../..");
let root: string;
beforeAll(() => {
	root = mkdtempSync(path.join(os.tmpdir(), "linkden-page-js-"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

function write(directory: string, files: Record<string, string>) {
	for (const [name, contents] of Object.entries(files)) {
		const file = path.join(directory, name);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, contents);
	}
}

describe("the weight of the public page", () => {
	let build: string;
	let lines: string[];
	const check = (options: { report?: boolean; limit?: number; styleLimit?: number } = {}) => {
		lines = [];
		return checkPublicPageJs({ build, log: (line) => lines.push(line), ...options });
	};
	const stats = (route: string) =>
		JSON.stringify([
			{ route: "/admin", firstLoadChunkPaths: ["static/chunks/admin.js"] },
			{
				route,
				firstLoadChunkPaths: [
					".next/static/chunks/next.js",
					".next/static/chunks/page.js",
					".next/static/chunks/page.css",
				],
			},
		]);
	/** Doesn't get smaller with gzip. */
	const noise = randomBytes(1500).toString("base64");

	beforeEach(() => {
		build = mkdtempSync(path.join(root, "next-"));
		write(build, {
			"diagnostics/route-bundle-stats.json": stats("/"),
			"build-manifest.json": JSON.stringify({ rootMainFiles: ["static/chunks/next.js"] }),
			"static/chunks/next.js": "next",
			"static/chunks/page.js": `page ${noise}`,
			"static/chunks/admin.js": "admin",
			"static/chunks/page.css": `.page{}/*${noise}*/`,
			"static/chunks/late.js": Object.values(LATE_MARKERS).join(),
		});
	});

	it("passes a good build and prints both groups and the total", () => {
		expect(check()).toBe(0);
		const page = gzipSize(`page ${noise}`);
		const total = page + gzipSize("next");
		expect(lines.join("\n")).toContain(`Next and React: ${gzipSize("next")} bytes in 1 files`);
		expect(lines.join("\n")).toContain(`This page: ${page.toLocaleString("en-US")} bytes`);
		expect(lines.join("\n")).toContain(`Total: ${total.toLocaleString("en-US")} bytes gzip.`);
	});

	it("fails a build that is too heavy; --report prints the same and passes", () => {
		expect(check({ limit: 1000 })).toBe(1);
		expect(lines.at(-1)).toMatch(
			/^- Too heavy by [\d,]+ bytes\. The files above .* Don't raise the limit\.$/,
		);
		const failed = lines;
		expect(check({ limit: 1000, report: true })).toBe(0);
		expect(lines).toEqual(failed);
	});

	it("fails when the stylesheet is too heavy, or missing from the build", () => {
		expect(check({ styleLimit: 1000 })).toBe(1);
		expect(lines.at(-1)).toMatch(/^- The stylesheet is too heavy by [\d,]+ bytes\./);
		rmSync(path.join(build, "static/chunks/page.css"));
		expect(check()).toBe(1);
		expect(lines.at(-1)).toMatch(/^- No stylesheet in this build/);
	});

	it("fails when a part that should load on demand is in a first file", () => {
		write(build, { "static/chunks/page.js": `page ${LATE_MARKERS["the share menu"]}` });
		expect(check()).toBe(1);
		expect(lines.at(-1)).toContain("the share menu is in the first download");
	});

	it("fails when a marker is nowhere, so a changed text can't pass unseen", () => {
		write(build, { "static/chunks/late.js": "" });
		expect(check()).toBe(1);
		expect(lines.join("\n")).toContain("the contact form is nowhere in this build");
	});

	it("says there is no build when the numbers are missing, and never reports 0", () => {
		write(build, { "diagnostics/route-bundle-stats.json": stats("/other") });
		expect(check()).toBe(1);
		expect(lines).toEqual(["No build found. Run bun run build first."]);
		rmSync(path.join(build, "diagnostics"), { recursive: true });
		expect(check({ report: true })).toBe(1);
		expect(lines).toEqual(["No build found. Run bun run build first."]);
	});

	it("fails when the page lists no JavaScript at all", () => {
		for (const row of [
			{ route: "/", firstLoadChunkPaths: [".next/static/chunks/page.css"] },
			{ route: "/", firstLoadChunkPaths: [] },
			{ route: "/" },
		]) {
			write(build, { "diagnostics/route-bundle-stats.json": JSON.stringify([row]) });
			for (const report of [false, true]) {
				expect(check({ report })).toBe(1);
				expect(lines).toEqual([expect.stringMatching(/^No JavaScript is listed for \/\./)]);
			}
		}
	});

	it("never allows more than the owner's limit", () => {
		expect(LIMIT).toBeLessThanOrEqual(180_000);
	});

	it("CI runs the weight check", () => {
		const ci = readFileSync(path.join(repo, ".github/workflows/ci.yml"), "utf8");
		const build = ci.indexOf("run: bun run build\n");
		const check = ci.indexOf("run: bun scripts/public-page-js.ts\n");
		expect(build).toBeGreaterThan(-1);
		expect(check).toBeGreaterThan(build);
		// In the same job, or there would be no build to weigh.
		expect(ci.slice(build, check)).not.toContain("runs-on:");
	});
});

describe("what a static page's script brings along", () => {
	it("follows shared files, not import(), and counts each once", () => {
		const directory = mkdtempSync(path.join(root, "walk-"));
		write(directory, {
			"profile.js": 'import{a}from"./shared.js";import"./side.js";const l=()=>import("./late.js")',
			"shared.js": 'import{b}from"./side.js";export{b as a};"ZodError"',
			"side.js": 'export*from"./shared.js"',
			"late.js": "QueryClient",
		});
		expect(staticImports(directory, "./profile.js").sort()).toEqual([
			"profile.js",
			"shared.js",
			"side.js",
		]);
	});
});

describe("the static page", () => {
	/** The first finished result, 105,720 bytes, plus 5%. The page still starts whole in the browser. */
	const STATIC_LIMIT = 111_000;
	let page: string;
	beforeAll(() => {
		const input = path.join(root, "input.json");
		writeFileSync(
			input,
			JSON.stringify({
				revision: "weight",
				publicOrigin: "https://profile.example.test",
				builtAt: "2026-11-05T12:00:00.000Z",
				profile: { name: "Ada", image: null, bio: "Words", isVerified: false },
				settings: {},
				blocks: [
					{
						id: "link",
						type: "link",
						title: "Website",
						url: "https://example.com",
						config: "{}",
						position: 0,
						isEnabled: true,
						status: "published",
					},
				],
				socialNetworks: [],
			}),
		);
		const output = path.join(root, "output");
		const built = spawnSync("bun", ["apps/public/build.ts", input, output], {
			cwd: repo,
			encoding: "utf8",
			timeout: 120_000,
		});
		expect(built.status, built.stderr).toBe(0);
		page = path.join(output, "weight");
	}, 130_000);

	it("downloads no validation or data library at once, and stays light", () => {
		const html = readFileSync(path.join(page, "index.html"), "utf8");
		const entry = html.match(/<script type="module" src="\/([^"]+)"/)?.[1];
		const files = staticImports(page, entry!).map((file) =>
			readFileSync(path.join(page, file), "utf8"),
		);
		expect(files.length).toBeGreaterThan(0);
		for (const source of files) {
			expect(source).not.toContain("ZodError");
			expect(source).not.toContain("QueryClient");
			for (const marker of Object.values(LATE_MARKERS)) expect(source).not.toContain(marker);
		}
		const total = files.reduce((sum, source) => sum + gzipSize(source), 0);
		console.info(
			`Static page: ${total.toLocaleString("en-US")} bytes gzip in ${files.length} files`,
		);
		expect(total).toBeLessThan(STATIC_LIMIT);
	});

	it("keeps both halves of the color switch in its stylesheet, the empty values too", () => {
		const file = readdirSync(path.join(page, "assets")).find((name) => name.endsWith(".css"));
		const css = readFileSync(path.join(page, "assets", file!), "utf8").replace(/\s+/g, "");
		expect(css).toContain("--pt-on-light:initial;--pt-on-dark:;");
		expect(css).toContain("--pt-on-light:;--pt-on-dark:initial;");
	});
});
