import { themePresets } from "@linkden/ui/themes";
import { DEFAULT_COLOR_MODE } from "@linkden/validators/public-settings";
import type { SettingKey } from "@linkden/validators/settings";
import { type PageLayout, SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import type { ColorModeSetting } from "@/components/admin/appearance/colors-section";
import type { SocialIconShape } from "@/components/admin/appearance/social-icon-shape-section";
import { normalizeHex } from "@/lib/validate";

/**
 * Design → Theme form state. The four custom colours are overrides: an empty
 * field means "use the preset's colour" in whichever mode the visitor sees
 * (getThemeColors skips falsy values, public.getPage maps "" to null). The form
 * must never seed or copy concrete preset values into them — saving those would
 * pin the light palette onto dark mode as soon as anything else on the page is
 * saved.
 */
export interface ThemeForm {
	/** With Custom, the theme that fills the blank colors. */
	theme: string;
	/** The Custom tile. It has no saved id: a page with a color of its own counts as Custom. */
	isCustom: boolean;
	colorMode: ColorModeSetting;
	pageLayout: PageLayout;
	primaryColor: string;
	secondaryColor: string;
	accentColor: string;
	bgColor: string;
	customCss: string;
	verifiedBadge: boolean;
	socialIconShape: SocialIconShape;
}

const COLOR_MODES: readonly ColorModeSetting[] = ["light", "dark", "system"];

export function parse(s: Record<string, string>): ThemeForm {
	return {
		theme: s.theme_preset ?? "default",
		isCustom: [s.custom_primary, s.custom_secondary, s.custom_accent, s.custom_background].some(
			Boolean,
		),
		colorMode: COLOR_MODES.find((mode) => mode === s.default_color_mode) ?? DEFAULT_COLOR_MODE,
		pageLayout: s.page_layout === "stacked" ? "stacked" : "split",
		primaryColor: s.custom_primary ?? "",
		secondaryColor: s.custom_secondary ?? "",
		accentColor: s.custom_accent ?? "",
		bgColor: s.custom_background ?? "",
		customCss: s.custom_css ?? "",
		verifiedBadge: s.verified_badge === "true",
		socialIconShape: s.social_icon_shape === "rounded-square" ? "rounded-square" : "circle",
	};
}

export function serialize(f: ThemeForm): Array<{ key: SettingKey; value: string }> {
	return [
		{ key: "theme_preset", value: f.theme },
		{ key: "default_color_mode", value: f.colorMode },
		{ key: "page_layout", value: f.pageLayout },
		{ key: "custom_primary", value: f.primaryColor },
		{ key: "custom_secondary", value: f.secondaryColor },
		{ key: "custom_accent", value: f.accentColor },
		{ key: "custom_background", value: f.bgColor },
		{ key: "custom_css", value: f.customCss },
		{ key: "verified_badge", value: String(f.verifiedBadge) },
		{ key: "social_icon_shape", value: f.socialIconShape },
	];
}

/** Picking a preset adopts its whole light + dark palette, so overrides are cleared, not replaced. */
export function clearCustomColors(prev: ThemeForm, theme: string): ThemeForm {
	return {
		...prev,
		theme,
		isCustom: false,
		primaryColor: "",
		secondaryColor: "",
		accentColor: "",
		bgColor: "",
	};
}

/** Custom starts from Minimal, which brings no color of its own. */
export function startCustom(prev: ThemeForm): ThemeForm {
	return { ...clearCustomColors(prev, "minimal"), isCustom: true };
}

/** The custom colors, in page order. */
export const COLOR_FIELDS = ["primaryColor", "bgColor", "secondaryColor", "accentColor"] as const;

/** Their labels, which a screen reader also hears before a color's error. */
export const COLOR_LABELS = {
	primaryColor: "Main color",
	bgColor: "Background",
	secondaryColor: "Secondary",
	accentColor: "Accent",
} satisfies Record<(typeof COLOR_FIELDS)[number], string>;

/** What a pick can clear, for its Undo. */
export type ThemeColors = Pick<ThemeForm, "theme" | "isCustom" | (typeof COLOR_FIELDS)[number]>;

export function themeColors(form: ThemeForm): ThemeColors {
	const { theme, isCustom, primaryColor, secondaryColor, accentColor, bgColor } = form;
	return { theme, isCustom, primaryColor, secondaryColor, accentColor, bgColor };
}

export const hasCustomColors = (form: ThemeForm) => COLOR_FIELDS.some((key) => form[key] !== "");

/** Custom is checked: it was pressed, or a color is set. */
export const isCustomTheme = (form: ThemeForm) => form.isCustom || hasCustomColors(form);

/** `#abc` and `abc` become `#AABBCC`. Text that is no color stays as typed, for the error. */
export function normalize(form: ThemeForm): ThemeForm {
	const next = { ...form };
	for (const key of COLOR_FIELDS) next[key] = normalizeHex(form[key]) ?? form[key].trim();
	return next;
}

const NOT_A_COLOR = "Enter a color code, like #0FACED, or pick a color with the square.";
// The public page only injects the first 20k characters of custom CSS.
export const CSS_MAX = SETTING_REGISTRY.custom_css?.maxLength ?? 20_000;

export function validate(form: ThemeForm): Record<string, string> {
	const errors: Record<string, string> = {};
	// Saved blank, it would come back as its base theme, which has a tile for that. A theme that is
	// no longer offered has none, so there a blank save is the only way back to it.
	const hasTile = themePresets.some(({ name }) => name === form.theme);
	if (form.isCustom && hasTile && !hasCustomColors(form)) {
		errors.primaryColor = "Pick at least one color, or choose a theme.";
	}
	for (const key of COLOR_FIELDS) {
		if (form[key].trim() && !normalizeHex(form[key])) errors[key] = NOT_A_COLOR;
	}
	if (form.customCss.length > CSS_MAX) {
		errors.customCss = `Shorten this to ${CSS_MAX.toLocaleString("en-US")} characters or fewer.`;
	}
	return errors;
}
