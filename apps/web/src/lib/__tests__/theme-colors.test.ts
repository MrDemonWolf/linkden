import { getContrastRatio } from "@linkden/ui/color-contrast";
import { themePresets } from "@linkden/ui/themes";
import { THEME_PRESET_NAMES } from "@linkden/validators/settings-registry";
import { describe, expect, it } from "vitest";
import { getThemeColors, mixHex, pagePrimaryColor } from "../theme-colors";

const MODES = ["light", "dark"] as const;
// Light, dark and mid-tone custom backgrounds — each applies in BOTH modes.
const CUSTOM_BACKGROUNDS = ["#FFFFFF", "#111111", "#808080", "#0F1D3D", "#FDF6E3"];

const ratio = (a: string, b: string) => getContrastRatio(a, b);

describe("getThemeColors", () => {
	it("returns the preset palette untouched when nothing is customised", () => {
		for (const preset of themePresets) {
			for (const mode of MODES) {
				const vars = preset.cssVars[mode];
				const c = getThemeColors(preset.name, mode);
				expect(c.bg).toBe(vars["--ld-background"]);
				expect(c.card).toBe(vars["--ld-card"]);
				expect(c.mutedFg).toBe(vars["--ld-muted-foreground"]);
			}
		}
	});

	it("falls back to the first preset for an unknown name", () => {
		expect(getThemeColors("nope", "light")).toEqual(
			getThemeColors(themePresets[0]?.name ?? "", "light"),
		);
	});

	it("keeps the colors of a theme that is no longer offered", () => {
		expect(getThemeColors("hacker-terminal", "dark").primary).toBe("#00FF41");
		expect(getThemeColors("hellfire", "light").bg).toBe("#FDFAF6");
		expect(pagePrimaryColor({ themePreset: "dark" }, "#000000")).toBe("#374151");
	});

	it.each(["rebeccapurple", "#abc", "red;background-image:url(https://evil.test/x)"])(
		"ignores a stored color that is not #RRGGBB: %s",
		(value) => {
			for (const mode of MODES) {
				expect(
					getThemeColors("default", mode, {
						primary: value,
						secondary: value,
						accent: value,
						background: value,
					}),
				).toEqual(getThemeColors("default", mode));
			}
		},
	);

	// WCAG 1.4.3: every text colour must pass AA on the surface it is drawn on,
	// whatever the custom background and colour mode. Also in the themes no longer offered.
	for (const name of THEME_PRESET_NAMES) {
		for (const mode of MODES) {
			for (const background of CUSTOM_BACKGROUNDS) {
				it(`${name} / ${mode} / bg ${background} keeps text readable`, () => {
					const c = getThemeColors(name, mode, { background });
					expect(c.bg).toBe(background);
					expect(ratio(c.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
					expect(ratio(c.cardFg, c.card)).toBeGreaterThanOrEqual(4.5);
					expect(ratio(c.mutedFg, c.bg)).toBeGreaterThanOrEqual(4.5);
					expect(ratio(c.mutedFg, c.card)).toBeGreaterThanOrEqual(4.5);
				});
			}
		}
	}

	it("keeps text readable on every surface, whatever gray or strong color is chosen", () => {
		const grays = Array.from(
			{ length: 256 },
			(_, i) => `#${i.toString(16).padStart(2, "0").repeat(3)}`,
		);
		const strong = ["#EE0000", "#AA44DD", "#667788", "#557777", "#7766CC", "#EE0077"];
		const failed: string[] = [];
		for (const name of THEME_PRESET_NAMES)
			for (const mode of MODES)
				for (const background of [...grays, ...strong]) {
					const c = getThemeColors(name, mode, { background });
					// A field in the see-through contact card lets this much of the page through.
					const field = mixHex(c.card, c.bg, 0.4);
					for (const [ink, on] of [
						[c.fg, c.bg],
						[c.cardFg, c.card],
						[c.cardFg, field],
						[c.mutedFg, c.bg],
						[c.mutedFg, c.card],
						[c.mutedFg, c.muted],
						[c.mutedFg, field],
					] as const)
						if (ratio(ink, on) < 4.5)
							failed.push(
								`${name} ${mode} ${background}: ${ink} on ${on} is ${ratio(ink, on).toFixed(2)}`,
							);
				}
		expect(failed).toEqual([]);
	});

	it("rebuilds the surfaces when a custom background crosses the light/dark line", () => {
		// Classic dark has a navy card; a white custom bg in dark mode must not
		// leave black text on that navy card (the original 1.26:1 failure).
		const c = getThemeColors(themePresets[0]?.name ?? "", "dark", { background: "#FFFFFF" });
		expect(ratio(c.cardFg, c.card)).toBeGreaterThanOrEqual(4.5);
		expect(getContrastRatio(c.card, "#FFFFFF")).toBeLessThan(1.5);
	});
});

describe("mixHex", () => {
	it("mixes two hex colours", () => {
		expect(mixHex("#000000", "#ffffff", 0)).toBe("#000000");
		expect(mixHex("#000000", "#ffffff", 1)).toBe("#ffffff");
		expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080");
	});

	it("gives the opaque colour of a translucent black or white overlay", () => {
		expect(mixHex("#18181b", "#ffffff", 0.06)).toBe("#262629");
		expect(mixHex("#ffffff", "#000000", 0.04)).toBe("#f5f5f5");
	});

	it("returns the first colour when either side isn't hex", () => {
		expect(mixHex("rgb(0,0,0)", "#ffffff", 0.5)).toBe("rgb(0,0,0)");
		expect(mixHex("#000000", "red", 0.5)).toBe("#000000");
	});
});
