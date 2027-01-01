// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const SRC = path.join(__dirname, "..");
const source = (name: string) => readFileSync(path.join(SRC, `${name}.ts`), "utf8");

/** The sibling files a file loads when it runs. An import of types alone loads nothing. */
const loads = (name: string) =>
	[...source(name).matchAll(/^(?:import|export)(?! type\b)[^;]*?["']\.\/([\w-]+)["'];/gm)].flatMap(
		(match) => match[1] ?? [],
	);

function reachesSetting(name: string, seen = new Set<string>()): boolean {
	if (name === "zod-config") return true;
	if (seen.has(name)) return false;
	seen.add(name);
	return loads(name).some((next) => reachesSetting(next, seen));
}

// Whichever file a page loads first, zod must know not to try eval before the first object
// schema is built: the editor's security policy reports the attempt.
it("every file that builds an object schema loads the zod setting", () => {
	const builders = readdirSync(SRC)
		.filter((file) => file.endsWith(".ts"))
		.map((file) => file.slice(0, -3))
		.filter((name) => /\bz\s*\.(?:object|strictObject|looseObject)\(/.test(source(name)));

	expect(builders).toContain("consent-schema");
	expect(builders.filter((name) => !reachesSetting(name))).toEqual([]);
});
