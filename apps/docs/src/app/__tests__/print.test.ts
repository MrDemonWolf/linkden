// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../global.css"), "utf8");
const print = css.slice(css.indexOf("@media print {"));

it("prints a guide without the page list and the list of headings", () => {
	expect(print.startsWith("@media print {")).toBe(true);
	const hidden = print.match(/([^{}]+)\{\s*display: none !important;/)?.[1];
	for (const id of ["#nd-sidebar", "#nd-toc", "#nd-subnav", "#nd-nav", "#nd-page button"]) {
		expect(hidden).toContain(id);
	}
});

it("prints black on white, whole tables, and the addresses behind the links", () => {
	const rule = (selector: string) => print.split(`${selector} {`)[1]?.split("}")[0];
	expect(rule("html, body, .ld-docs, .ld-docs *")).toMatch(
		/background: #ffffff !important;\s*color: #000000 !important;/,
	);
	expect(rule(".ld-docs #nd-page .prose :is(th, td)")).toContain("min-width: 0;");
	expect(rule('.ld-docs #nd-page .prose a[href^="http"]::after')).toContain("attr(href)");
});
