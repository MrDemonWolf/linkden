// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const publicFolder = path.resolve(import.meta.dirname, "../../../public");
const headers = () => readFileSync(path.join(publicFolder, "_headers"), "utf8");
const YEAR = "  Cache-Control: public, max-age=31536000, immutable";

describe("static file headers", () => {
	it("keeps hashed files for a year", () => {
		expect(headers()).toContain(`\n/_next/static/*\n${YEAR}\n`);
		expect(headers()).toContain(`\n/fonts/*.woff2\n${YEAR}\n`);
	});

	it("sends no long rule for files whose names stay the same", () => {
		expect(headers().match(/immutable/g)).toHaveLength(2);
	});

	it("every font has a hash in its name", () => {
		const fonts = readdirSync(path.join(publicFolder, "fonts")).filter((file) =>
			file.endsWith(".woff2"),
		);
		expect(fonts.length).toBeGreaterThan(0);
		for (const font of fonts) expect(font).toMatch(/-[0-9a-f]{12}\.woff2$/);
	});
});
