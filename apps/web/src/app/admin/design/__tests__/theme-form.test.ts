import { resolvePublicPageSettings } from "@linkden/validators/public-settings";
import { describe, expect, it } from "vitest";
import {
	clearCustomColors,
	hasCustomColors,
	isCustomTheme,
	normalize,
	parse,
	serialize,
	startCustom,
	themeColors,
	validate,
} from "../theme-form";

const CUSTOM_KEYS = ["custom_primary", "custom_secondary", "custom_accent", "custom_background"];

function customValues(entries: ReturnType<typeof serialize>) {
	return entries.filter((e) => CUSTOM_KEYS.includes(e.key)).map((e) => e.value);
}

describe("Design → Theme form", () => {
	it("defaults the whole page to side by side for unset or unsupported layout values", () => {
		expect(parse({}).pageLayout).toBe("split");
		expect(parse({ page_layout: "carousel" }).pageLayout).toBe("split");
		expect(serialize(parse({}))).toContainEqual({ key: "page_layout", value: "split" });
	});

	it("shows the color mode visitors get when none was ever saved", () => {
		expect(parse({}).colorMode).toBe(resolvePublicPageSettings({}, false).defaultColorMode);
		expect(parse({ default_color_mode: "light" }).colorMode).toBe("light");
	});

	it("shows the default for a stored value that is no choice", () => {
		expect(parse({ default_color_mode: "sepia", social_icon_shape: "star" })).toMatchObject({
			colorMode: "system",
			socialIconShape: "circle",
		});
	});

	it("round-trips the stacked page layout without changing saved colors or custom CSS", () => {
		const form = parse({
			page_layout: "stacked",
			custom_primary: "#FF0000",
			custom_css: ".ld-page { opacity: 0.95; }",
		});
		expect(form.pageLayout).toBe("stacked");
		expect(serialize(form)).toContainEqual({ key: "page_layout", value: "stacked" });
		expect(serialize(form)).toContainEqual({ key: "custom_primary", value: "#FF0000" });
		expect(serialize(form)).toContainEqual({
			key: "custom_css",
			value: ".ld-page { opacity: 0.95; }",
		});
	});

	it("treats unset custom colours as unset, so a save never pins preset values", () => {
		const form = parse({ theme_preset: "default", default_color_mode: "dark" });
		expect(customValues(serialize(form))).toEqual(["", "", "", ""]);
	});

	it("keeps stored overrides", () => {
		const form = parse({ custom_primary: "#FF0000", custom_background: "#000000" });
		expect(form.primaryColor).toBe("#FF0000");
		expect(form.bgColor).toBe("#000000");
		expect(form.secondaryColor).toBe("");
	});

	it("clears overrides when a preset is picked instead of copying its light palette", () => {
		const form = parse({
			custom_primary: "#FF0000",
			custom_accent: "#00FF00",
			verified_badge: "true",
			page_layout: "stacked",
		});
		const next = clearCustomColors(form, "midnight");
		expect(next.theme).toBe("midnight");
		expect(customValues(serialize(next))).toEqual(["", "", "", ""]);
		expect(next.verifiedBadge).toBe(true);
		expect(next.pageLayout).toBe("stacked");

		// What Undo needs to put back.
		expect([hasCustomColors(form), hasCustomColors(next)]).toEqual([true, false]);
		expect({ ...next, ...themeColors(form) }).toEqual(form);
	});

	it("counts as Custom when it was pressed or any color is set, and saves no new id", () => {
		const keys = ["custom_primary", "custom_secondary", "custom_accent", "custom_background"];
		for (const key of keys) {
			expect(isCustomTheme(parse({ theme_preset: "forest", [key]: "#123456" })), key).toBe(true);
		}
		const form = parse({ theme_preset: "forest" });
		expect(isCustomTheme(form)).toBe(false);
		// Someone else's pick came in while a color was typed here.
		expect(isCustomTheme({ ...form, accentColor: "#123456" })).toBe(true);

		const pressed = startCustom(form);
		expect(isCustomTheme(pressed)).toBe(true);
		expect(serialize(pressed)).toContainEqual({ key: "theme_preset", value: "minimal" });
		expect(customValues(serialize(pressed))).toEqual(["", "", "", ""]);
		expect(Object.keys(validate(pressed))).toEqual(["primaryColor"]);
		expect(validate({ ...pressed, bgColor: "#123456" })).toEqual({});
		expect(isCustomTheme(clearCustomColors(pressed, "rose"))).toBe(false);
	});

	it("lets a blank Custom go back to a theme that has no tile", () => {
		const blank = parse({ theme_preset: "hellfire", custom_primary: "#FF0000" });
		blank.primaryColor = "";
		expect(blank.isCustom).toBe(true);
		expect(validate(blank)).toEqual({});
		expect(validate({ ...blank, theme: "minimal" })).toEqual({
			primaryColor: "Pick at least one color, or choose a theme.",
		});
	});

	it("writes short and bare hex in full, and leaves other text for the error", () => {
		const form = parse({
			custom_primary: "#abc",
			custom_secondary: "aabbcc",
			custom_accent: "teal",
			custom_background: "  ",
		});
		expect(themeColors(normalize(form))).toEqual({
			theme: "default",
			isCustom: true,
			primaryColor: "#AABBCC",
			secondaryColor: "#AABBCC",
			accentColor: "teal",
			bgColor: "",
		});
	});

	it("names every value it can't save, in page order", () => {
		const form = parse({
			custom_css: "x".repeat(20_001),
			custom_background: "#12",
			custom_primary: "red",
			custom_accent: "#abc",
		});
		expect(Object.keys(validate(form))).toEqual(["primaryColor", "bgColor", "customCss"]);
		expect(validate(parse({}))).toEqual({});
	});
});
