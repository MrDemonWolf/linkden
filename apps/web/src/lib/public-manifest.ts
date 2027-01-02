import { resolvePageMetadata } from "@linkden/validators/public-settings";
import type { MetadataRoute } from "next";
import type { PublicPageResult } from "./public-page";
import { safeImageSrc } from "./safe-url";
import { getThemeColors } from "./theme-colors";

// Used only while the page's own settings are unknown: the navy of the LinkDen icon.
const DEFAULT_COLOR = "#0A1633";

const DEFAULT_ICONS: MetadataRoute.Manifest["icons"] = [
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
];

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The page's web app manifest. No runtime `next` import, so a static build can load it too. */
export function publicManifest(data: PublicPageResult["data"]): MetadataRoute.Manifest {
	const settings = data?.settings;
	// The same fallbacks as the page's own title and description.
	const { description } = resolvePageMetadata(settings, data?.profile);
	const name = settings?.brandingSiteName || resolvePageMetadata(null, data?.profile).title;
	const ownIcon = safeImageSrc(settings?.brandingFaviconUrl);
	// A manifest holds one colour, so a page that follows the system uses its light one.
	const colors =
		settings &&
		getThemeColors(settings.themePreset, settings.defaultColorMode === "dark" ? "dark" : "light", {
			primary: settings.customPrimary,
			secondary: settings.customSecondary,
			accent: settings.customAccent,
			background: settings.customBackground,
		});
	// Whole characters: a cut inside an emoji would show a broken glyph under the icon.
	const characters = Array.from(graphemes.segment(name.trim()), ({ segment }) => segment);
	const cut = characters.slice(0, 12).join("");
	// Whole words too, unless that leaves only a short one such as "The".
	const words = /\S/.test(characters[12] ?? "") ? cut.replace(/\s+\S*$/, "") : cut;
	return {
		id: "/",
		name,
		short_name: (words.length >= 4 ? words : cut).trim(),
		description,
		start_url: "/",
		scope: "/",
		display: "standalone",
		theme_color: colors?.primary ?? DEFAULT_COLOR,
		background_color: colors?.bg ?? DEFAULT_COLOR,
		// The upload is cropped to a square of at most 256px (lib/image-crop-presets.ts). LinkDen's
		// larger files must not stand beside it, or the browser would pick those.
		icons: ownIcon ? [{ src: ownIcon, sizes: "256x256" }] : DEFAULT_ICONS,
	};
}
