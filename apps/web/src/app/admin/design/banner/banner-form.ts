import type { SettingKey } from "@linkden/validators/settings";

export interface BannerForm {
	enabled: boolean;
	preset: string;
	mode: "preset" | "custom";
	customUrl: string;
}

export function parse(s: Record<string, string>): BannerForm {
	return {
		enabled: s.banner_enabled === "true",
		preset: s.banner_preset ?? "",
		mode: s.banner_mode === "custom" ? "custom" : "preset",
		customUrl: s.banner_custom_url ?? "",
	};
}

export function serialize(f: BannerForm): Array<{ key: SettingKey; value: string }> {
	return [
		{ key: "banner_enabled", value: String(f.enabled) },
		{ key: "banner_preset", value: f.preset },
		{ key: "banner_mode", value: f.mode },
		{ key: "banner_custom_url", value: f.customUrl },
	];
}

/**
 * An enabled banner in preset mode with no preset draws nothing, so pick the
 * first one (Theme Gradient, which follows any theme) instead of publishing an
 * "on" banner nobody can see.
 */
export function withPreset(f: BannerForm): BannerForm {
	if (!f.enabled || f.mode !== "preset" || f.preset) return f;
	return { ...f, preset: "theme-gradient" };
}
