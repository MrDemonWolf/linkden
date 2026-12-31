// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { packageManager } from "../../../../../package.json";
import { version } from "../../../../../version.json";
import { currentRelease, releaseDate } from "../release";

const changelog =
	"# Changelog\n\n## 1.10.0 (unreleased)\n\n## 1.1.0 — 2026-08-21\n\n## 1.0.0 — May";

describe("release line", () => {
	it("finds the date of exactly this version", () => {
		expect(releaseDate("1.1.0", changelog)).toBe("August 21, 2026");
	});

	it("has no date when the changelog has none, so the page hides it", () => {
		expect(releaseDate("1.10.0", changelog)).toBeUndefined();
		expect(releaseDate("1.0.0", changelog)).toBeUndefined();
		expect(releaseDate("9.9.9", changelog)).toBeUndefined();
	});

	it("reads the version from version.json", () => {
		expect(currentRelease().version).toBe(version);
	});
});

it.each(["self-hosting/deploy", "getting-started/installation"])(
	"installs the repository's own Bun version in %s",
	(page) => {
		const guide = readFileSync(path.join(__dirname, `../../../content/docs/${page}.mdx`), "utf8");
		expect(guide).toContain(`bash -s "${packageManager.replace("@", "-v")}"`);
	},
);
