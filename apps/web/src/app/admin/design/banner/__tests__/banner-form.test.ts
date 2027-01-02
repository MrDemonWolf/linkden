import { getBannerPresetsForTheme } from "@linkden/ui/banner-presets";
import { expect, it } from "vitest";
import { parse, withPreset } from "../banner-form";

it("shows a pattern for a stored type that is no choice", () => {
	expect(parse({ banner_mode: "video" }).mode).toBe("preset");
	expect(parse({ banner_mode: "custom" }).mode).toBe("custom");
});

it("picks a real preset when an enabled preset banner has none", () => {
	const off = parse({});
	expect(withPreset(off)).toEqual(off);

	const on = withPreset({ ...off, enabled: true });
	const ids = getBannerPresetsForTheme("#000000", "#111111", "#ffffff").map((p) => p.id);
	expect(ids).toContain(on.preset);

	const kept = { ...off, enabled: true, preset: "midnight" };
	expect(withPreset(kept)).toEqual(kept);
	const custom = { ...off, enabled: true, mode: "custom" as const };
	expect(withPreset(custom).preset).toBe("");
});
