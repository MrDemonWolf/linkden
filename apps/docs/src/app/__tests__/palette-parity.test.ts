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

/** Declarations of every rule that has exactly this among its selectors. A later rule wins. */
function declarations(css: string, selector: string): Map<string, string> {
	const all = new Map<string, string>();
	for (const [, selectors = "", body = ""] of css
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		const list = selectors.split(";").at(-1)!.split(",");
		if (!list.some((one) => one.trim() === selector)) continue;
		for (const [, name = "", value = ""] of body.matchAll(/([\w-]+):\s*([^;]+);/g))
			all.set(name, value.trim().toLowerCase());
	}
	return all;
}

function tokens(css: string, selector: string): Map<string, string> {
	const all = new Map([...declarations(css, selector)].filter(([name]) => name.startsWith("--")));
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

/** Today's light-mode look of the landing page's bands. The editor no longer uses these values. */
const navy = {
	"--color-fd-background": "#0a1633",
	"--color-fd-foreground": "#eff7ff",
	"--color-fd-card": "#112446",
	"--color-fd-card-foreground": "#eff7ff",
	"--color-fd-popover": "#1a315a",
	"--color-fd-popover-foreground": "#eff7ff",
	"--color-fd-muted": "#1a3158",
	"--color-fd-muted-foreground": "#a9bfd9",
	"--color-fd-secondary": "#1a3158",
	"--color-fd-secondary-foreground": "#d3e2f2",
	"--color-fd-accent": "#1a416f",
	"--color-fd-accent-foreground": "#90ddfc",
	"--color-fd-primary": "#3aaee3",
	"--color-fd-primary-foreground": "#0a1633",
	"--color-fd-border": "#2c456c",
	"--color-fd-ring": "#90ddfc",
	"--ld-control-edge": "#7e9cc2",
	"--ld-primary-hover": "#62c3ee",
	"--ld-primary-pressed": "#90ddfc",
	"--ld-band-fill": "var(--ld-smoke)",
};
const bands = [
	".ld-hero",
	".ld-band",
	".ld-closing",
	".ld-command",
	"body:has(.ld-home) .ld-skip",
	"body:has(.ld-home) #nd-nav",
];

it.each(bands)("keeps %s navy in light mode only", (band) => {
	expect(Object.fromEntries(tokens(docs, `html:not(.dark) ${band}`))).toEqual(navy);
	// No color of its own in dark mode, so it inherits the palette of `.dark`.
	expect(() => tokens(docs, band)).toThrow("No tokens");
	expect(() => tokens(docs, `.dark ${band}`)).toThrow("No tokens");
});

it("paints the dark bands and commands in the editor's darkest plane", () => {
	const darkest = tokens(editor, ".dark .admin-scope").get("--sidebar");
	for (const plane of [".dark .ld-band", ".dark .ld-closing", ".dark .ld-command > div"])
		expect(declarations(docs, plane).get("background"), plane).toBe(darkest);
});

it("keeps the dark map boxes and the dark scrim on the editor's values", () => {
	const dark = tokens(docs, ".dark");
	expect(dark.get("--ld-band-fill")).toBe(dark.get("--color-fd-muted"));
	// rgba(2, 4, 8, 0.72), the editor's dark scrim, as hex.
	expect(tokens(editor, ".dark").get("--scrim")).toBe("rgba(2, 4, 8, 0.72)");
	expect(dark.get("--color-fd-overlay")).toBe("#020408b8");
});

it.each(["../layout.tsx", "../(home)/page.tsx"])(
	"sends the dark ground as the dark browser color of %s",
	(file) => {
		const ground = tokens(editor, ".dark .admin-scope").get("--background")?.toUpperCase();
		expect(readFileSync(resolve(__dirname, file), "utf8")).toContain(
			`(prefers-color-scheme: dark)", color: "${ground}"`,
		);
	},
);

it.each([":root", ".dark"])("takes the editor's hovered and pressed action color in %s", (mode) => {
	const ours = tokens(docs, mode);
	const theirs = tokens(editor, mode);
	expect(ours.get("--ld-primary-hover")).toBe(theirs.get("--primary-hover"));
	expect(ours.get("--ld-primary-pressed")).toBe(theirs.get("--primary-pressed"));
});

it("paints dark code comments in the palette's quiet text", () => {
	const comment = declarations(docs, '.dark .shiki span[style*="--shiki-dark:#6A737D" i]');
	expect(comment.get("--shiki-dark")).toBe(
		`${tokens(docs, ".dark").get("--color-fd-muted-foreground")} !important`,
	);
});

it("gives the docs sidebar the dark palette's own values", () => {
	const dark = tokens(docs, ".dark");
	for (const [role, value] of tokens(docs, ".dark #nd-sidebar"))
		expect(value, role).toBe(dark.get(role));
});

it("puts the dark phone menu on the raised plane, where a hover and the switch's track are wells", () => {
	const menu = declarations(docs, ".dark .ld-menu");
	expect(menu.get("background")).toBe("var(--color-fd-popover)");
	expect(menu.get("--color-fd-muted")).toBe("var(--color-fd-card)");
	// The chosen item of the switch stands on that well, so it is a step up again.
	expect(
		declarations(docs, ".dark .ld-menu .ld-theme-switch label:has(:checked)").get("background"),
	).toBe("var(--color-fd-popover)");
});

it("sees a color that a later rule changes", () => {
	const css = ".a, .b { --x: #000000; } .c { --x: #111111; } .b { --x: #222222; }";
	expect(tokens(css, ".b").get("--x")).toBe("#222222");
});
