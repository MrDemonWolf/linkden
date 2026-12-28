import { resolvePageMetadata } from "@linkden/validators/public-settings";
import type { MetadataRoute } from "next";
import type { PublicPageResult } from "./public-page";
import { getThemeColors } from "./theme-colors";

// Used only while the page's own settings are unknown: the navy of the LinkDen icon.
const DEFAULT_COLOR = "#0A1633";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The page's web app manifest. No runtime `next` import, so a static build can load it too. */
export function publicManifest(data: PublicPageResult["data"]): MetadataRoute.Manifest {
	const settings = data?.settings;
	// The same fallbacks as the page's own title and description.
	const { description } = resolvePageMetadata(settings, data?.profile);
	const name = settings?.brandingSiteName || resolvePageMetadata(null, data?.profile).title;
	// A manifest holds one colour, so a page that follows the system uses its light one.
	const colors =
		settings &&
		getThemeColors(settings.themePreset, settings.defaultColorMode === "dark" ? "dark" : "light", {
			primary: settings.customPrimary,
			secondary: settings.customSecondary,
			accent: settings.customAccent,
			background: settings.customBackground,
		});
	return {
		id: "/",
		name,
		// Whole characters: a cut inside an emoji would show a broken glyph under the icon.
		short_name: Array.from(graphemes.segment(name), ({ segment }) => segment)
			.slice(0, 12)
			.join("")
			.trim(),
		description,
		start_url: "/",
		scope: "/",
		display: "standalone",
		theme_color: colors?.primary ?? DEFAULT_COLOR,
		background_color: colors?.bg ?? DEFAULT_COLOR,
		icons: [
			{ src: "/favicon/web-app-manifest-192x192.png", sizes: "192x192", type: "image/png" },
			{ src: "/favicon/web-app-manifest-512x512.png", sizes: "512x512", type: "image/png" },
			{
				src: "/favicon/web-app-manifest-maskable-512x512.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "maskable",
			},
			{
				src: "/favicon/web-app-manifest-monochrome-512x512.png",
				sizes: "512x512",
				type: "image/png",
				purpose: "monochrome",
			},
		],
	};
}
