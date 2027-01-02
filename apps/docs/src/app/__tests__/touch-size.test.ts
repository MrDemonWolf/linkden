// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../global.css"), "utf8");
const from = css.indexOf("@media (pointer: coarse) {");
const touch = css.slice(from, css.indexOf("@media (prefers-reduced-motion", from));
/** The selectors in front of a declaration. The browser applies them; here they must not get lost. */
const selectors = (declaration: string) =>
	touch
		.split(declaration)[0]!
		.split(/[{}]/)
		.at(-2)!
		.split(/,\n/)
		.map((one) => one.trim());

it("gives the links of the docs pages and of search 44px on touch", () => {
	expect(selectors("min-height: 44px;")).toEqual(
		expect.arrayContaining([
			".ld-docs #nd-toc a",
			".ld-search-message a",
			"#nd-subnav a:has(.ld-brand)",
		]),
	);
	expect(selectors("width: 44px; height: 44px;")).toContain(
		'.ld-docs :is(#nd-subnav, #nd-sidebar) a[aria-label^="GitHub"]',
	);
	expect(css).toMatch(/\n\.ld-search-message a \{\s*display: inline-flex;[^}]*min-height: 24px;/);
});
