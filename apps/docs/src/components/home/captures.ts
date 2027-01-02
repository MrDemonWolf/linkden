import type { StaticImageData } from "next/image";
import inboxDark from "../../../content/docs/design-system/images/components/inbox-detail-dark.webp";
import inboxLight from "../../../content/docs/design-system/images/components/inbox-detail-light.webp";
import heroPage from "../../../content/docs/design-system/images/overview/public-profile-mobile-light.webp";
import blockEditorDark from "../../../content/docs/design-system/images/patterns/block-editor-xl-dark.webp";
import blockEditorLight from "../../../content/docs/design-system/images/patterns/block-editor-xl-light.webp";
import previewSheetDark from "../../../content/docs/design-system/images/patterns/mobile-preview-sheet-dark.webp";
import previewSheetLight from "../../../content/docs/design-system/images/patterns/mobile-preview-sheet-light.webp";
import walletPass from "../../../content/docs/design-system/images/patterns/wallet-pass-card.webp";
import classicDark from "./themes/classic-dark.webp";
import classicLight from "./themes/classic-light.webp";
import crimsonDark from "./themes/crimson-dark.webp";
import crimsonLight from "./themes/crimson-light.webp";
import forestDark from "./themes/forest-dark.webp";
import forestLight from "./themes/forest-light.webp";
import minimalDark from "./themes/minimal-dark.webp";
import minimalLight from "./themes/minimal-light.webp";
import oceanBlueDark from "./themes/ocean-blue-dark.webp";
import oceanBlueLight from "./themes/ocean-blue-light.webp";
import roseDark from "./themes/rose-dark.webp";
import roseLight from "./themes/rose-light.webp";
import sunsetDark from "./themes/sunset-dark.webp";
import sunsetLight from "./themes/sunset-light.webp";
import violetDark from "./themes/violet-dark.webp";
import violetLight from "./themes/violet-light.webp";

export type ThemedSource = { light: StaticImageData; dark: StaticImageData };

/**
 * Every capture the landing page shows. The design-system files come from
 * `scripts/design-screenshots`; replacing them there updates this page too.
 */
export const captures = {
	/** Public page on a phone. The hero doorway always shows the light palette. */
	heroPage,
	/** Phones show the preview sheet, wider windows the block editor. */
	previewSheet: { light: previewSheetLight, dark: previewSheetDark },
	blockEditor: { light: blockEditorLight, dark: blockEditorDark },
	inbox: { light: inboxLight, dark: inboxDark },
	walletPass,
};

/**
 * All 8 presets on the sample page, rendered by the static public page builder.
 * Labels, order and primary colors match `packages/ui/src/themes.ts`. The first one shows on load.
 */
export const themeCaptures: { name: string; primary: [string, string]; page: ThemedSource }[] = [
	{
		name: "Classic",
		primary: ["#091533", "#0FACED"],
		page: { light: classicLight, dark: classicDark },
	},
	{
		name: "Minimal",
		primary: ["#18181B", "#E4E4E7"],
		page: { light: minimalLight, dark: minimalDark },
	},
	{
		name: "Ocean Blue",
		primary: ["#0B5CAD", "#6B9BFF"],
		page: { light: oceanBlueLight, dark: oceanBlueDark },
	},
	{
		name: "Forest",
		primary: ["#166534", "#4ADE80"],
		page: { light: forestLight, dark: forestDark },
	},
	{
		name: "Sunset",
		primary: ["#B45309", "#FB923C"],
		page: { light: sunsetLight, dark: sunsetDark },
	},
	{
		name: "Crimson",
		primary: ["#B91C1C", "#EF4444"],
		page: { light: crimsonLight, dark: crimsonDark },
	},
	{
		name: "Rose",
		primary: ["#BE185D", "#F472B6"],
		page: { light: roseLight, dark: roseDark },
	},
	{
		name: "Violet",
		primary: ["#7C3AED", "#B46AF8"],
		page: { light: violetLight, dark: violetDark },
	},
];
