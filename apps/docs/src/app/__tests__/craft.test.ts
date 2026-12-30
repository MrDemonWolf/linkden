// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(resolve(__dirname, path), "utf8");
const css = read("../global.css");
/** The first rule with exactly this selector, outside any media query. */
const rule = (selector: string) => {
	const body = css.split(`\n${selector} {\n`)[1]?.split("\n}")[0];
	if (body === undefined) throw new Error(`No rule for ${selector}`);
	return body;
};

it("draws no glow around the doorways", () => {
	for (const selector of [".ld-hero-door", ".ld-closing-door", "@keyframes ld-lights-on"]) {
		expect(rule(selector)).not.toContain("box-shadow");
	}
});

it("frames each picture once, with one corner", () => {
	expect(css + read("../(home)/page.tsx")).not.toContain("ld-card");
	expect(rule(".ld-stage")).toContain("border-radius: 12px;");
	expect(rule(".ld-stage-pass")).not.toContain("border-radius");
	// As wide as the text above it, from the same edge.
	expect(rule(".ld-shot-phone")).toContain("width: min(100%, 25rem);");
	expect(rule(".ld-shot-phone")).not.toContain("margin-inline");
});

it("takes the spacing of the landing page from the scale", () => {
	expect(css).not.toContain("clamp(1.25rem, 4vw, 2.5rem)");
	expect(css).toContain("--ld-gutter: 1rem;");
	expect(css).toContain("--ld-gutter: 2rem;");
	expect(rule(".ld-action")).toContain("padding: 0.75rem 1rem;");
	expect(rule(".ld-brand")).toContain("gap: 0.5rem;");
	expect(rule(".ld-menu a")).toContain("gap: 0.5rem;");
	expect(rule(".ld-blocks li")).toContain("gap: 0.75rem;");
});

it("keeps the shadows of the menu and the search dialog soft", () => {
	expect(rule(".ld-menu")).toContain("rgb(10 22 51 / 0.14)");
	expect(rule(".ld-search")).toContain("rgb(10 22 51 / 0.24)");
});

it("fits a button's corner to the 12px frame around it", () => {
	for (const selector of [".ld-search .ld-search-row button", ".ld-command button"]) {
		expect(rule(selector)).toContain("border-radius: calc(12px - 0.5rem);");
	}
});

it("starts table cells at the top, and stacks the API tables in a narrow box", () => {
	expect(rule(".ld-docs #nd-page .prose :is(th, td)")).toContain("vertical-align: top;");
	expect(rule(".ld-table")).toContain("container-type: inline-size;");
	expect(rule("@container (width < 36rem)")).toContain('[data-page="reference/api"]');
	expect(read("../docs/[[...slug]]/page.tsx")).toContain(
		'<DocsBody data-page={page.slugs.join("/")}>',
	);
});

it("lets the landing page and the footer narrow with large text", () => {
	expect(rule(".ld-footer nav")).toContain("repeat(auto-fit, minmax(7rem, 1fr))");
	expect(rule(".ld-hero > .ld-wrap")).toContain("grid-template-columns: minmax(0, 1fr);");
	expect(rule(".ld-home h1")).toContain("font-size: min(14.5vw,");
	expect(rule(".ld-home h2")).toContain("font-size: min(14.5vw,");
	expect(rule(".ld-command span")).not.toContain("nowrap");
	expect(rule(".ld-steps p code")).toContain("overflow-wrap: anywhere;");
	expect(rule(".ld-map-stores")).toContain("repeat(auto-fit, minmax(min(100%, 8rem), 1fr))");
	expect(rule(".ld-map")).toContain("overflow-wrap: anywhere;");
	expect(rule(".ld-address")).toContain("overflow-wrap: anywhere;");
});

it("switches the header by text size, not by pixels", () => {
	expect(rule("@media (min-width: 64rem)")).toContain(".ld-header-phone { display: none; }");
	expect(rule("@media (min-width: 1024px)")).not.toContain("ld-header");
	expect(read("../../components/home/site-header.tsx")).toContain("(min-width: 64rem)");
});

it("draws the 404 buttons like the app does", () => {
	expect(rule(".ld-404 .ld-action")).toContain("padding: 0.5rem 1.25rem;");
	expect(rule(".ld-404 .ld-action")).toContain("font-size: 0.875rem;");
});

it("starts the editor picture and the block list at one height", () => {
	expect(css).toMatch(/\.ld-build \{[^}]*align-items: start;/);
});

it("lets words and inline code in an article grow with the reader's text", () => {
	expect(rule(".ld-docs #nd-page :is(h1, h2, h3, h4)")).toContain("overflow-wrap: anywhere;");
	expect(rule(".ld-docs #nd-page .prose code:not(:is(pre, h1, h2, h3) code)")).toContain(
		"font-size: 0.8125rem;",
	);
});

it("shows the whole description on the previous and next cards", () => {
	const card = rule(".ld-docs #nd-page > main + div p");
	expect(card).toContain("white-space: normal;");
	expect(card).toContain("overflow-wrap: anywhere;");
});

it("gives links in sentences 24px with a mouse and 44px on touch", () => {
	expect(rule(".ld-docs #nd-page .prose :is(p, li, td) a")).toContain("padding-block: 0.3125rem;");
	expect(rule(".ld-home :is(p, dd) a")).toContain("padding-block: 0.3125rem;");
	expect(css.split("@media (pointer: coarse)")[1]).toMatch(
		/\.prose :is\(p, li, td\) a,\s+\.ld-home :is\(p, dd\) a \{ padding-block: 0\.9375rem; \}/,
	);
});

it("keeps the edges and the theme swatches in forced colors", () => {
	const forced = css.split("@media (forced-colors: active) {")[1]?.split("@media print {")[0];
	expect(forced).toContain(
		".ld-header :is(.ld-header-action, .ld-menu-action) {\n    border: 1px solid;",
	);
	expect(rule(".ld-swatch")).toContain("forced-color-adjust: none;");
});

it("draws a ring on the skip link's target unless it is the page's main", () => {
	expect(rule("main#main-content:focus")).toContain("outline: none;");
	expect(css).not.toContain("\n#main-content:focus {");
	expect(rule("#main-content:not(main):focus-visible")).toContain("outline-offset: -2px;");
});
