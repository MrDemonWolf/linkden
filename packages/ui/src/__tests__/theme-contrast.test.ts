import { describe, expect, it } from "vitest";
import { getContrastRatio, getReadableTextColor } from "../color-contrast";
import { legacyThemePresets } from "../legacy-themes";
import { findThemePreset, themePresets } from "../themes";

/**
 * Locks every theme preset to WCAG AA for the pairs actually rendered as text
 * or functional fills on the public page. Accent is excluded: it is only used
 * in decorative gradients (avatar fallback, banner presets), never as text.
 * Borders are excluded: they are decorative separators, not the sole boundary
 * indicator (SC 1.4.11 does not apply).
 */
const TEXT_PAIRS = [
	{ label: "foreground on background", fg: "--ld-foreground", bg: "--ld-background", min: 4.5 },
	{
		label: "muted-foreground on background",
		fg: "--ld-muted-foreground",
		bg: "--ld-background",
		min: 4.5,
	},
	{ label: "card-foreground on card", fg: "--ld-card-foreground", bg: "--ld-card", min: 4.5 },
	{ label: "muted-foreground on card", fg: "--ld-muted-foreground", bg: "--ld-card", min: 4.5 },
	{ label: "muted-foreground on muted", fg: "--ld-muted-foreground", bg: "--ld-muted", min: 4.5 },
	{ label: "primary as text on background", fg: "--ld-primary", bg: "--ld-background", min: 4.5 },
	// The consent banner is a card surface with primary-coloured links on it.
	{ label: "primary as text on card", fg: "--ld-primary", bg: "--ld-card", min: 4.5 },
	// An embed's Load button, and the focus ring.
	{ label: "primary as fill on muted", fg: "--ld-primary", bg: "--ld-muted", min: 3 },
] as const;

describe("theme preset contrast (WCAG AA)", () => {
	for (const preset of [...themePresets, ...legacyThemePresets]) {
		for (const mode of ["light", "dark"] as const) {
			it(`${preset.name}/${mode}`, () => {
				const vars = preset.cssVars[mode];
				for (const pair of TEXT_PAIRS) {
					const fg = vars[pair.fg];
					const bg = vars[pair.bg];
					expect(fg, `${preset.name}/${mode} missing ${pair.fg}`).toBeTruthy();
					expect(bg, `${preset.name}/${mode} missing ${pair.bg}`).toBeTruthy();
					const ratio = getContrastRatio(fg as string, bg as string);
					expect(
						ratio,
						`${preset.name}/${mode} ${pair.label}: ${ratio.toFixed(2)}:1 < ${pair.min}:1 (${fg} on ${bg})`,
					).toBeGreaterThanOrEqual(pair.min);
				}
				// Text placed ON the primary (highlighted links, avatar ring labels)
				// uses getReadableTextColor — lock that pick to AA too.
				const primary = vars["--ld-primary"] as string;
				const onPrimary = getContrastRatio(getReadableTextColor(primary), primary);
				expect(
					onPrimary,
					`${preset.name}/${mode} readable text on primary: ${onPrimary.toFixed(2)}:1 < 4.5:1 (${primary})`,
				).toBeGreaterThanOrEqual(4.5);
			});
		}
	}
});

describe("findThemePreset", () => {
	it("finds every offered theme, and the old ones with their own colors", () => {
		for (const preset of themePresets) expect(findThemePreset(preset.name)).toBe(preset);
		const old = ["dark", "corporate-classic", "hacker-terminal", "hellfire"].map((id) => {
			const preset = findThemePreset(id);
			return [
				preset?.label,
				preset?.cssVars.light["--ld-primary"],
				preset?.cssVars.dark["--ld-primary"],
			];
		});
		// Every color is held by the snapshot in apps/web's page-palette test.
		expect(old).toEqual([
			["Graphite", "#374151", "#94A3B8"],
			["Corporate Classic", "#1E3A5F", "#60A5FA"],
			["Hacker Terminal", "#15803D", "#00FF41"],
			["Hellfire", "#C2410C", "#F97316"],
		]);
	});

	it("never offers an old theme, and knows no other id", () => {
		expect(themePresets.filter((preset) => legacyThemePresets.includes(preset))).toEqual([]);
		for (const id of ["neon", "", null, undefined]) expect(findThemePreset(id)).toBeUndefined();
	});
});
