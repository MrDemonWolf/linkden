import {
	type BannerPreset,
	getPresetById,
	type ShaderBannerPreset,
} from "@linkden/ui/banner-presets";
import {
	getAccessibleIconFill,
	getContrastRatio,
	getReadableTextColor,
} from "@linkden/ui/color-contrast";
import { pickContrasting } from "@/lib/contact-form";
import { getThemeColors, mixHex, type ThemeColors } from "@/lib/theme-colors";
import { modePair, type PaletteName } from "./page-colors";
import type { PageData } from "./page-data";

/**
 * The only file that calculates with the page's colors, always from hex and
 * once per mode. It reads the whole theme list, so no client part imports it:
 * components place the names in page-colors.ts.
 */
export interface PageColors {
	light: ThemeColors;
	dark: ThemeColors;
}

/** Joining an alpha to a color only works on #RRGGBB. */
const isHex6 = (color: string) => /^#[0-9a-fA-F]{6}$/.test(color);

export function pageColors(
	settings: Pick<
		PageData["settings"],
		"themePreset" | "customPrimary" | "customSecondary" | "customAccent" | "customBackground"
	>,
): PageColors {
	const custom = {
		primary: settings.customPrimary,
		secondary: settings.customSecondary,
		accent: settings.customAccent,
		background: settings.customBackground,
	};
	return {
		light: getThemeColors(settings.themePreset, "light", custom),
		dark: getThemeColors(settings.themePreset, "dark", custom),
	};
}

/**
 * `color` where it has `min`:1 on every surface, else `fallback`. The owner's
 * primary stays as it is for fills; only text, marks and outlines give way.
 */
function readable(color: string, surfaces: string[], fallback: string, min: number): string {
	return isHex6(color) && surfaces.every((s) => getContrastRatio(color, s) >= min)
		? color
		: fallback;
}

/** Every named color of one mode. */
function modePalette(c: ThemeColors, dark: boolean): Record<PaletteName, string> {
	const primaryHex = isHex6(c.primary);
	// This mode's color first: a custom background can give either mode a card of the other kind.
	const inMode = (light: string, darker: string) => (dark ? [darker, light] : [light, darker]);
	const onPrimary = getReadableTextColor(c.primary);
	// Focus rings and field edges need 3:1 on the surface they are drawn on
	// (WCAG 1.4.11): `border` alone is about 1.2:1 on most light presets.
	const focus = pickContrasting(c.card, [c.primary, c.cardFg], 3);
	const primaryTint = mixHex(c.card, c.primary, 0.1);
	// `pillFill` over the page: 0F is 15 of 255. On a mid-tone it costs the text its 4.5:1.
	const pillTint = mixHex(c.bg, c.fg, 15 / 255);
	const primaryInk = readable(c.primary, [c.card], c.cardFg, 4.5);
	const fieldEdge = pickContrasting(c.card, [c.border, c.mutedFg, c.cardFg], 3);
	const errorInk = pickContrasting(c.card, [...inMode("#B91C1C", "#F87171"), c.cardFg], 4.5);
	// The tick after sending stands on a green disc over the card.
	const [green, share] = dark ? (["#4ADE80", 0.12] as const) : (["#166534", 0.1] as const);
	const onDisc = (surface: string) => mixHex(surface, green, share);
	const sentInk =
		inMode("#166534", "#4ADE80").find((ink) =>
			[c.card, onDisc(c.card)].every((s) => getContrastRatio(ink, s) >= 3),
		) ?? c.cardFg;
	// What the see-through card shows: the page.
	const seen = mixHex(c.bg, c.card, 204 / 255);
	const holds = (on: string) => {
		const field = mixHex(on, c.bg, 64 / 255);
		return (
			[c.cardFg, c.mutedFg].every((ink) =>
				[on, field].every((s) => getContrastRatio(ink, s) >= 4.5),
			) &&
			[primaryInk, errorInk].every((ink) => getContrastRatio(ink, on) >= 4.5) &&
			[focus, fieldEdge].every((line) => getContrastRatio(line, on) >= 3) &&
			getContrastRatio(sentInk, onDisc(on)) >= 3
		);
	};
	return {
		...c,
		onPrimary,
		// A filled button stands on the page, a card or a muted panel (WCAG 1.4.11).
		primaryEdge: readable(c.primary, [c.bg, c.card, c.muted], c.mutedFg, 3),
		ring: readable(c.primary, [c.bg, c.card, c.muted], c.fg, 3),
		primaryInk,
		markInk: readable(c.primary, [c.card], c.cardFg, 3),
		iconHover: readable(c.primary, [primaryTint], c.cardFg, 3),
		glass: `${c.card}cc`,
		formCard: holds(seen) ? `${c.card}cc` : c.card,
		photoRing: dark ? "rgba(255,255,255,0.3)" : "rgba(0,0,0,0.15)",
		photoRingOnBanner: dark ? "rgba(20,20,22,1)" : "rgba(255,255,255,1)",
		initialsRing: dark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.1)",
		// Opaque: the page color under a 15% wash of primary, so a banner can't
		// show through the disc.
		initialsFill: primaryHex ? c.bg : c.primary,
		initialsWash: primaryHex ? `${c.primary}26` : "transparent",
		initialsInk: primaryHex
			? readable(c.primary, [mixHex(c.bg, c.primary, 0.15)], c.fg, 3)
			: onPrimary,
		socialDisc: dark ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.04)",
		socialDiscEdge: dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
		pillFill: isHex6(c.fg) ? `${c.fg}0F` : "rgba(255,255,255,0.05)",
		pillEdge: isHex6(c.fg) ? `${c.fg}33` : "rgba(255,255,255,0.2)",
		pillInk: readable(c.fg, [pillTint], getReadableTextColor(pillTint), 4.5),
		fieldEdge,
		fieldFocus: focus,
		fieldFill: `${c.bg}40`,
		errorInk,
		sentInk,
		sentFill: dark ? "rgba(74,222,128,0.12)" : "rgba(22,101,52,0.10)",
		bannerFocus: focus,
		bannerCheckFocus: pickContrasting(c.muted, [focus, c.cardFg], 3),
		choiceEdge: primaryHex ? `${c.primary}4D` : c.border,
		choiceFill: primaryHex ? `${c.primary}1A` : c.muted,
		choiceInk: readable(
			c.primary,
			[primaryTint],
			readable(c.cardFg, [primaryTint], getReadableTextColor(primaryTint), 4.5),
			4.5,
		),
	};
}

/** The inline `--pt-*` variables of the page wrapper, each holding both modes. */
export function pagePalette(colors: PageColors): React.CSSProperties {
	const light = modePalette(colors.light, false);
	const dark = modePalette(colors.dark, true);
	return Object.fromEntries(
		(Object.keys(light) as PaletteName[]).map((name) => [
			`--pt-${name}`,
			modePair(light[name], dark[name]),
		]),
	) as React.CSSProperties;
}

/**
 * The owner's text color for one block, in the modes where it can be read on
 * what the block paints, else `fallback`. `painted` is a palette name or the
 * block's own background.
 */
export type InkFor = (custom: string, painted: PaletteName | string, fallback: string) => string;

export const inkFor =
	(colors: PageColors): InkFor =>
	(custom, painted, fallback) => {
		const inMode = (c: ThemeColors) =>
			readable(custom, [painted in c ? c[painted as keyof ThemeColors] : painted], fallback, 4.5);
		return modePair(inMode(colors.light), inMode(colors.dark));
	};

/**
 * The document behind the page, in the page's ground. Safari on iPhone ignores `theme-color`
 * and colors its own bars with it, unless something fixed or sticky is at that edge. It also
 * shows when the page is pulled past its end.
 */
export function documentGround({ light, dark }: PageColors): string {
	// The text of a style element: only a plain hex color may go in.
	if (!isHex6(light.bg) || !isHex6(dark.bg)) return "";
	// Both modes are in the text and the document picks one, as `.ld-theme` does: the mode
	// `<html>` names, else the starting mode on `.ld-theme`, which is all a visitor without
	// JavaScript has. So the switch and the static page need no new HTML. `:where` keeps the dark
	// rule as weak as a plain `body`, so the owner's own CSS, which comes later, still wins.
	return `body{background-color:${light.bg}}:where(html[data-ld-mode="dark"],html:not([data-ld-mode]):has(.ld-theme[data-ld-initial="dark"])) body{background-color:${dark.bg}}`;
}

/** The browser bar follows the page's primary: one color for a known mode, else one per system mode. */
export function barColors(
	settings: Parameters<typeof pageColors>[0] & { defaultColorMode: string },
	chosen?: string,
): { color: string; media?: string }[] {
	const { light, dark } = barPair(settings);
	const mode = chosen === "light" || chosen === "dark" ? chosen : settings.defaultColorMode;
	if (mode === "light") return [{ color: light }];
	if (mode === "dark") return [{ color: dark }];
	return [
		{ media: "(prefers-color-scheme: light)", color: light },
		{ media: "(prefers-color-scheme: dark)", color: dark },
	];
}

export function barPair(settings: Parameters<typeof pageColors>[0]) {
	const { light, dark } = pageColors(settings);
	return { light: light.primary, dark: dark.primary };
}

/**
 * A network's brand color when it has 3:1 on its tinted circle, else the
 * card's text color. The circle lies over the hero card, so the check uses
 * that blend and not the bare card.
 */
export function socialIconFill(colors: PageColors, hex: string | null | undefined): string {
	if (!hex) return "currentColor";
	const fill = (c: ThemeColors, overlay: string, share: number) =>
		getAccessibleIconFill(hex, mixHex(c.card, overlay, share), c.cardFg);
	return modePair(fill(colors.light, "#000000", 0.04), fill(colors.dark, "#ffffff", 0.06));
}

export type PageCover =
	| { type: "css"; className?: string; style: React.CSSProperties }
	| { type: "shader"; light: ShaderBannerPreset; dark: ShaderBannerPreset };

/** The chosen banner in both modes; null for an unknown id. */
export function coverPreset(colors: PageColors, id: string): PageCover | null {
	const light = getPresetById(id, colors.light);
	const dark: BannerPreset | undefined = getPresetById(id, colors.dark);
	if (!light || !dark) return null;
	if (light.type === "shader")
		return dark.type === "shader" ? { type: "shader", light, dark } : null;
	const darkStyle = (dark.type === "css" ? dark.style : {}) as Record<string, unknown>;
	const style = Object.fromEntries(
		Object.entries(light.style).map(([key, value]) => [
			key,
			value === darkStyle[key] ? value : modePair(String(value), String(darkStyle[key])),
		]),
	) as React.CSSProperties;
	return { type: "css", className: light.className, style };
}
