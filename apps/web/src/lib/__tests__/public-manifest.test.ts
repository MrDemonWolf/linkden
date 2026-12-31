import { resolvePublicPageSettings } from "@linkden/validators/public-settings";
import { describe, expect, it } from "vitest";
import { publicManifest } from "../public-manifest";
import type { PublicPageResult } from "../public-page";

const manifest = (settings: Record<string, string> = {}) =>
	publicManifest({
		profile: null,
		settings: resolvePublicPageSettings(settings, false),
	} as unknown as PublicPageResult["data"]);

describe("publicManifest", () => {
	it.each([
		["the default light page", {}, "#F6F6F7", "#091533"],
		["a dark page", { default_color_mode: "dark" }, "#101012", "#0FACED"],
		["a system page", { default_color_mode: "system" }, "#F6F6F7", "#091533"],
		[
			"custom colours",
			{ custom_background: "#FFEEDD", custom_primary: "#112233" },
			"#FFEEDD",
			"#112233",
		],
	])("opens on the colours of %s", (_, settings, background_color, theme_color) => {
		expect(manifest(settings)).toMatchObject({ background_color, theme_color });
	});

	it("installs with the owner's icon alone, or with LinkDen's four files", () => {
		expect(manifest({ branding_favicon_url: "/api/images/favicon/1.png" }).icons).toEqual([
			{ src: "/api/images/favicon/1.png", sizes: "256x256" },
		]);
		for (const branding_favicon_url of ["", "javascript:alert(1)"])
			expect(manifest({ branding_favicon_url }).icons).toHaveLength(4);
	});

	it("falls back to the icon's navy when the page is unavailable", () => {
		expect(publicManifest(null)).toMatchObject({
			background_color: "#0A1633",
			theme_color: "#0A1633",
		});
	});

	it.each([
		["Rowan Ellis\u{1F43A} links", "Rowan Ellis\u{1F43A}"],
		["Ada", "Ada"],
		["Alexandra Johnson", "Alexandra"],
		["The Wandering Wolf", "The Wanderin"],
		["Christopherson", "Christophers"],
	])("shortens %s without cutting a character", (branding_site_name, short_name) => {
		expect(manifest({ branding_site_name })).toMatchObject({
			name: branding_site_name,
			short_name,
		});
	});
});
