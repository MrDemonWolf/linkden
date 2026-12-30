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
	theme: string;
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
	return { ...prev, theme, primaryColor: "", secondaryColor: "", accentColor: "", bgColor: "" };
}

/** The custom colors, in page order. */
export const COLOR_FIELDS = ["primaryColor", "secondaryColor", "accentColor", "bgColor"] as const;

/** What a preset pick can clear, for its Undo. */
export type ThemeColors = Pick<ThemeForm, "theme" | (typeof COLOR_FIELDS)[number]>;

export function themeColors(form: ThemeForm): ThemeColors {
	const { theme, primaryColor, secondaryColor, accentColor, bgColor } = form;
	return { theme, primaryColor, secondaryColor, accentColor, bgColor };
}

export const hasCustomColors = (form: ThemeForm) => COLOR_FIELDS.some((key) => form[key] !== "");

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
	for (const key of COLOR_FIELDS) {
		if (form[key].trim() && !normalizeHex(form[key])) errors[key] = NOT_A_COLOR;
	}
	if (form.customCss.length > CSS_MAX) {
		errors.customCss = `Shorten this to ${CSS_MAX.toLocaleString("en-US")} characters or fewer.`;
	}
	return errors;
}
