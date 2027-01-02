import { getContrastRatio } from "@linkden/ui/color-contrast";
import { themePresets } from "@linkden/ui/themes";
import { THEME_PRESET_NAMES } from "@linkden/validators/settings-registry";
import { describe, expect, it } from "vitest";
import { mixHex } from "@/lib/theme-colors";
import { modePair, type PaletteName, palette } from "../page-colors";
import {
	barColors,
	barPair,
	coverPreset,
	documentGround,
	inkFor,
	pageColors,
	pagePalette,
	socialIconFill,
} from "../page-palette";

const NETWORKS = { youtube: "#FF0000", linkedin: "#0A66C2", github: "#181717", none: "" };
const COVERS = ["theme-gradient", "theme-mesh", "theme-radial", "theme-fade", "shader-swirl"];
const NO_CUSTOM = {
	customPrimary: null,
	customSecondary: null,
	customAccent: null,
	customBackground: null,
};
const CUSTOM = {
	none: {},
	custom: { customPrimary: "#808080", customAccent: "#AA3355", customBackground: "#FAF3E0" },
};
/** An older row: a color is used only when it is #RRGGBB. */
const ODD = { customPrimary: "rebeccapurple", customBackground: "#101820" };

/** What CSS keeps of a modePair in one mode: the value inside the matching `var()`. */
function half(value: string, mode: "light" | "dark"): string {
	const start = value.indexOf(`var(--pt-on-${mode}, `);
	if (start < 0) return value;
	const from = start + `var(--pt-on-${mode}, `.length;
	let depth = 1;
	for (let i = from; i < value.length; i++) {
		if (value[i] === "(") depth++;
		if (value[i] === ")" && --depth === 0) return value.slice(from, i);
	}
	throw new Error(`Unbalanced: ${value}`);
}

function inMode(theme: string, mode: "light" | "dark", custom: object) {
	const colors = pageColors({ themePreset: theme, ...NO_CUSTOM, ...custom });
	const values = pagePalette(colors) as Record<string, string>;
	return {
		palette: Object.fromEntries(
			(Object.keys(palette) as PaletteName[]).map((name) => [
				name,
				half(values[`--pt-${name}`]!, mode),
			]),
		),
		icons: Object.values(NETWORKS).map((hex) => half(socialIconFill(colors, hex), mode)),
		cover: Object.fromEntries(
			COVERS.map((id) => {
				const cover = coverPreset(colors, id)!;
				return [
					id,
					cover.type === "shader"
						? cover[mode].shaderProps
						: Object.fromEntries(
								Object.entries(cover.style).map(([key, value]) => [key, half(String(value), mode)]),
							),
				];
			}),
		),
	};
}

/** Added after the snapshot was saved. */
const NEW_NAMES = new Set([
	"ring",
	"primaryInk",
	"markInk",
	"iconHover",
	"choiceInk",
	"pillInk",
	"formCard",
	"primaryEdge",
]);

// Every palette color equals the value from before the change: the snapshot was
// saved from the page as it was when each component worked out its own colors for
// one mode. Do not update it to make this pass. Two themes changed on purpose since: Ocean
// Blue and Sunset have a new main color. The old themes are here because pages still use them.
for (const name of THEME_PRESET_NAMES)
	for (const [set, custom] of Object.entries(CUSTOM))
		it(`${name}, ${set}`, () => {
			for (const mode of ["light", "dark"] as const) {
				const now = inMode(name, mode, custom);
				const palette = Object.fromEntries(
					Object.entries(now.palette).filter(([key]) => !NEW_NAMES.has(key)),
				);
				// Two changed on purpose, and only where the old one can't be read on the card.
				for (const [ink, old, floor] of [
					["errorInk", { light: "#B91C1C", dark: "#F87171" }[mode], 4.5],
					["sentInk", { light: "#166534", dark: "#4ADE80" }[mode], 3],
				] as const) {
					if (palette[ink] === old) continue;
					expect(getContrastRatio(old, palette.card!), ink).toBeLessThan(floor);
					palette[ink] = old;
				}
				expect({ ...now, palette }).toMatchSnapshot(mode);
			}
		});

it("a color it cannot read counts as no color", () => {
	const without = { customBackground: ODD.customBackground };
	for (const { name } of themePresets)
		for (const mode of ["light", "dark"] as const)
			expect(inMode(name, mode, ODD), `${name} ${mode}`).toEqual(inMode(name, mode, without));
});

describe("modePair", () => {
	it("is one value when both modes agree, and two halves when they don't", () => {
		expect(modePair("#fff", "#fff")).toBe("#fff");
		expect(modePair("#fff", "#000")).toBe("var(--pt-on-light, #fff) var(--pt-on-dark, #000)");
	});

	it("keeps a brand color with enough contrast in both modes, else takes the card's text", () => {
		const colors = pageColors({ themePreset: "default", ...NO_CUSTOM });
		expect(socialIconFill(colors, "#FF0000")).toBe("#FF0000");
		expect(half(socialIconFill(colors, "#0A66C2"), "light")).toBe("#0A66C2");
		expect(half(socialIconFill(colors, "#0A66C2"), "dark")).toBe(colors.dark.cardFg);
		expect(socialIconFill(colors, "")).toBe("currentColor");
	});

	it("keeps text, marks and focus outlines readable whatever the owner chose", () => {
		const chosen = [
			{},
			CUSTOM.custom,
			ODD,
			// The owner's primary all but disappears on the page.
			{ customPrimary: "#FFFFFE", customBackground: "#FFFFFF" },
			{ customPrimary: "#0B0B0C", customBackground: "#0A0A0A" },
			{ customPrimary: "#FFFF00" },
			// Backgrounds around the point where black and white read equally well.
			{ customBackground: "#6B6B6B" },
			{ customBackground: "#757575" },
			{ customBackground: "#767676" },
			{ customBackground: "#7E7E7E" },
			{ customPrimary: "#FFFFFF", customBackground: "#797979" },
			{ customBackground: "#EE0077" },
			// The text reads on this page, but not on a pill tinted with the text's own color.
			{ customBackground: "#447788" },
			// Reads on the solid form card, not on the page showing through it.
			{ customPrimary: "#767676" },
			{ customPrimary: "#767676", customBackground: "#EE0000" },
			{ customPrimary: "#0A66C2", customBackground: "#757575" },
			{ customPrimary: "#1c00f0", customBackground: "#f98fbc" },
		];
		for (const { name } of themePresets)
			for (const custom of chosen)
				for (const mode of ["light", "dark"] as const) {
					const c = inMode(name, mode, custom).palette as Record<PaletteName, string>;
					const tint = /^#/.test(c.primary) ? mixHex(c.card, c.primary, 0.1) : c.muted;
					const share = Number.parseInt(c.pillFill.slice(7), 16) / 255;
					const pill = mixHex(c.bg, c.pillFill.slice(0, 7), share);
					// The inline form's card as it is seen, over the page.
					const card = c.formCard === c.glass ? mixHex(c.bg, c.card, 204 / 255) : c.formCard;
					const field = mixHex(card, c.bg, 64 / 255);
					const disc =
						mode === "dark" ? mixHex(card, "#4ADE80", 0.12) : mixHex(card, "#166534", 0.1);
					const onCards = [
						["cardFg", card, 4.5],
						["mutedFg", card, 4.5],
						["cardFg", field, 4.5],
						["mutedFg", field, 4.5],
						["primaryInk", card, 4.5],
						["errorInk", card, 4.5],
						["fieldFocus", card, 3],
						["fieldEdge", card, 3],
						["sentInk", disc, 3],
					] as const;
					for (const [ink, on, min] of [
						["fieldFocus", c.card, 3],
						["bannerFocus", c.card, 3],
						["bannerCheckFocus", c.muted, 3],
						["ring", c.bg, 3],
						["ring", c.card, 3],
						["ring", c.muted, 3],
						// Whatever a filled button stands on, its fill or its edge is seen.
						["primaryEdge", c.bg, 3],
						["primaryEdge", c.card, 3],
						["primaryEdge", c.muted, 3],
						["markInk", c.card, 3],
						["primaryInk", c.card, 4.5],
						["choiceInk", tint, 4.5],
						["pillInk", pill, 4.5],
						["mutedFg", c.bg, 4.5],
						["mutedFg", c.card, 4.5],
						["mutedFg", c.muted, 4.5],
						["errorInk", c.card, 4.5],
						["sentInk", c.card, 3],
						...onCards,
					] as const)
						expect(
							getContrastRatio(c[ink], on),
							`${name} ${mode} ${JSON.stringify(custom)} ${ink}`,
						).toBeGreaterThanOrEqual(min);
				}
	});

	it("makes the inline form's card solid only where a custom color can't be read through it", () => {
		for (const { name } of themePresets)
			for (const mode of ["light", "dark"] as const) {
				const c = inMode(name, mode, {}).palette;
				expect(c.formCard, `${name} ${mode}`).toBe(c.glass);
			}
		const gray = inMode("default", "light", { customPrimary: "#767676" }).palette;
		expect(gray.formCard).toBe("#FFFFFF");
		expect(gray.primaryInk).toBe("#767676");
	});

	it("writes on the footer's pill in the page's text color on every preset", () => {
		for (const { name } of themePresets)
			for (const mode of ["light", "dark"] as const) {
				const c = inMode(name, mode, {}).palette;
				expect(c.pillInk, `${name} ${mode}`).toBe(c.fg);
			}
	});

	it("keeps the owner's primary where it can be seen", () => {
		for (const mode of ["light", "dark"] as const) {
			const c = inMode("default", mode, {}).palette;
			for (const ink of ["ring", "primaryInk", "markInk", "iconHover"])
				expect(c[ink], ink).toBe(c.primary);
		}
	});

	it("gives a filled button an edge only where its color is hard to see", () => {
		for (const name of THEME_PRESET_NAMES)
			for (const mode of ["light", "dark"] as const) {
				const c = inMode(name, mode, {}).palette;
				expect(c.primaryEdge, `${name} ${mode}`).toBe(c.primary);
			}
		const edge = (custom: object, mode: "light" | "dark") => {
			const c = inMode("minimal", mode, custom).palette;
			return c.primaryEdge === c.primary ? "fill" : c.primaryEdge === c.mutedFg ? "quiet" : "?";
		};
		// A pale color on the light page, a dark one on the dark page. The fill stays as chosen.
		expect(edge({ customPrimary: "#F9A8D4" }, "light")).toBe("quiet");
		expect(edge({ customPrimary: "#F9A8D4" }, "dark")).toBe("fill");
		expect(edge({ customPrimary: "#091533" }, "light")).toBe("fill");
		expect(edge({ customPrimary: "#091533" }, "dark")).toBe("quiet");
		expect(inMode("minimal", "dark", { customPrimary: "#091533" }).palette.primary).toBe("#091533");
		// The theme's own color on a background that hides it.
		expect(edge({ customBackground: "#111111" }, "light")).toBe("quiet");
	});

	it("uses a block's own text color only in the mode where it can be read", () => {
		const own = inkFor(pageColors({ themePreset: "default", ...NO_CUSTOM }));
		expect(half(own("#123456", "card", "x"), "light")).toBe("#123456");
		expect(half(own("#123456", "card", "x"), "dark")).toBe("x");
		expect(own("#123456", "#ffffff", "x")).toBe("#123456");
		expect(own("#ffffff", "#fafafa", "x")).toBe("x");
		expect(own("red", "#ffffff", "x")).toBe("x");
	});

	it("colors the browser bar by the page's mode, or by the system's when it isn't known", () => {
		const settings = { themePreset: "default", ...NO_CUSTOM, defaultColorMode: "system" };
		const { light, dark } = barPair(settings);
		expect(barColors(settings)).toEqual([
			{ media: "(prefers-color-scheme: light)", color: light },
			{ media: "(prefers-color-scheme: dark)", color: dark },
		]);
		expect(barColors(settings, "dark")).toEqual([{ color: dark }]);
		expect(barColors({ ...settings, defaultColorMode: "light" }, "nonsense")).toEqual([
			{ color: light },
		]);
	});

	it("colors the document behind the page by the mode it names, on every preset", () => {
		for (const { name, cssVars } of themePresets)
			expect(documentGround(pageColors({ themePreset: name, ...NO_CUSTOM }))).toBe(
				`body{background-color:${cssVars.light["--ld-background"]}}:where(html[data-ld-mode="dark"],html:not([data-ld-mode]):has(.ld-theme[data-ld-initial="dark"])) body{background-color:${cssVars.dark["--ld-background"]}}`,
			);
		// A background of the owner's own.
		const own = pageColors({ themePreset: "default", ...NO_CUSTOM, customBackground: "#FAF3E0" });
		expect(documentGround(own)).toMatch(/^body\{background-color:#FAF3E0\}/);
		// Nothing but a plain hex color goes into the text of a style element.
		const odd = { ...own.light, bg: "#FFFFFF}body{display:none" };
		expect(documentGround({ ...own, light: odd })).toBe("");
		expect(documentGround({ ...own, dark: odd })).toBe("");
	});

	it("has no banner for an unknown id", () => {
		expect(coverPreset(pageColors({ themePreset: "default", ...NO_CUSTOM }), "nope")).toBeNull();
	});
});
