// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const docs = readFileSync(resolve(__dirname, "../global.css"), "utf8");
const editor = readFileSync(resolve(__dirname, "../../../../web/src/index.css"), "utf8");

/** Docs role, then the editor token it must equal. */
const pairs = [
	["--color-fd-background", "--background"],
	["--color-fd-foreground", "--foreground"],
	["--color-fd-card", "--card"],
	["--color-fd-card-foreground", "--card-foreground"],
	["--color-fd-popover", "--popover"],
	["--color-fd-popover-foreground", "--popover-foreground"],
	["--color-fd-muted", "--muted"],
	["--color-fd-muted-foreground", "--muted-foreground"],
	["--color-fd-secondary", "--secondary"],
	["--color-fd-secondary-foreground", "--secondary-foreground"],
	["--color-fd-accent", "--accent"],
	["--color-fd-accent-foreground", "--accent-foreground"],
	["--color-fd-primary", "--primary"],
	["--color-fd-primary-foreground", "--primary-foreground"],
	["--color-fd-border", "--border"],
	["--color-fd-ring", "--ring"],
	["--ld-control-edge", "--input-border"],
] as const;

/** Tokens of every rule that has exactly this among its selectors. A later rule wins. */
function tokens(css: string, selector: string): Map<string, string> {
	const all = new Map<string, string>();
	for (const [, selectors = "", body = ""] of css
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		const list = selectors.split(";").at(-1)!.split(",");
		if (!list.some((one) => one.trim() === selector)) continue;
		for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))
			all.set(name, value.trim().toLowerCase());
	}
	if (!all.size) throw new Error(`No tokens for ${selector}`);
	return all;
}

describe.each([
	["light", ":root", ".admin-scope"],
	["dark", ".dark", ".dark .admin-scope"],
])("%s palette", (_, docsSelector, editorSelector) => {
	const ours = tokens(docs, docsSelector);
	const theirs = tokens(editor, editorSelector);

	it.each(pairs)("%s equals the editor's %s", (role, token) => {
		expect(ours.get(role)).toMatch(/^#[0-9a-f]{6}$/);
		expect(ours.get(role)).toBe(theirs.get(token));
	});
});

it("gives the landing page's navy bands the dark palette in both modes", () => {
	const dark = tokens(docs, ".dark");
	for (const band of [".ld-hero", ".ld-band", ".ld-closing", "body:has(.ld-home) #nd-nav"]) {
		const ours = tokens(docs, band);
		for (const [role] of pairs) expect(ours.get(role), `${band} ${role}`).toBe(dark.get(role));
	}
});

it("sees a color that a later rule changes", () => {
	const css = ".a, .b { --x: #000000; } .c { --x: #111111; } .b { --x: #222222; }";
	expect(tokens(css, ".b").get("--x")).toBe("#222222");
});
