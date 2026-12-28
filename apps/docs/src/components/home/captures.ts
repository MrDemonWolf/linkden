import type { StaticImageData } from "next/image";
import inboxDark from "../../../content/docs/design-system/images/components/inbox-detail-dark.webp";
import inboxLight from "../../../content/docs/design-system/images/components/inbox-detail-light.webp";
import heroPage from "../../../content/docs/design-system/images/overview/public-profile-mobile-light.webp";
import blockEditorDark from "../../../content/docs/design-system/images/patterns/block-editor-xl-dark.webp";
import blockEditorLight from "../../../content/docs/design-system/images/patterns/block-editor-xl-light.webp";
import previewSheetDark from "../../../content/docs/design-system/images/patterns/mobile-preview-sheet-dark.webp";
import previewSheetLight from "../../../content/docs/design-system/images/patterns/mobile-preview-sheet-light.webp";
import walletPass from "../../../content/docs/design-system/images/patterns/wallet-pass-card.webp";
import abyssalDark from "./themes/abyssal-dark.webp";
import abyssalLight from "./themes/abyssal-light.webp";
import bloodMoonDark from "./themes/blood-moon-dark.webp";
import bloodMoonLight from "./themes/blood-moon-light.webp";
import classicDark from "./themes/classic-dark.webp";
import classicLight from "./themes/classic-light.webp";
import corporateClassicDark from "./themes/corporate-classic-dark.webp";
import corporateClassicLight from "./themes/corporate-classic-light.webp";
import forestDark from "./themes/forest-dark.webp";
import forestLight from "./themes/forest-light.webp";
import graphiteDark from "./themes/graphite-dark.webp";
import graphiteLight from "./themes/graphite-light.webp";
import hackerTerminalDark from "./themes/hacker-terminal-dark.webp";
import hackerTerminalLight from "./themes/hacker-terminal-light.webp";
import hellfireDark from "./themes/hellfire-dark.webp";
import hellfireLight from "./themes/hellfire-light.webp";
import minimalDark from "./themes/minimal-dark.webp";
import minimalLight from "./themes/minimal-light.webp";
import oceanBlueDark from "./themes/ocean-blue-dark.webp";
import oceanBlueLight from "./themes/ocean-blue-light.webp";
import sunsetDark from "./themes/sunset-dark.webp";
import sunsetLight from "./themes/sunset-light.webp";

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
 * All 11 presets on the sample page, rendered by the static public page builder.
 * Labels, order and primary colors match `packages/ui/src/themes.ts`. The first one shows on load.
 */
export const themeCaptures: { name: string; primary: [string, string]; page: ThemedSource }[] = [
	{
		name: "Classic",
		primary: ["#091533", "#0FACED"],
		page: { light: classicLight, dark: classicDark },
	},
	{
		name: "Graphite",
		primary: ["#374151", "#94A3B8"],
		page: { light: graphiteLight, dark: graphiteDark },
	},
	{
		name: "Ocean Blue",
		primary: ["#1E3A5F", "#38BDF8"],
		page: { light: oceanBlueLight, dark: oceanBlueDark },
	},
	{
		name: "Sunset",
		primary: ["#C2410C", "#FB923C"],
		page: { light: sunsetLight, dark: sunsetDark },
	},
	{
		name: "Forest",
		primary: ["#166534", "#4ADE80"],
		page: { light: forestLight, dark: forestDark },
	},
	{
		name: "Minimal",
		primary: ["#18181B", "#E4E4E7"],
		page: { light: minimalLight, dark: minimalDark },
	},
	{
		name: "Corporate Classic",
		primary: ["#1E3A5F", "#60A5FA"],
		page: { light: corporateClassicLight, dark: corporateClassicDark },
	},
	{
		name: "Blood Moon",
		primary: ["#B91C1C", "#EF4444"],
		page: { light: bloodMoonLight, dark: bloodMoonDark },
	},
	{
		name: "Hacker Terminal",
		primary: ["#15803D", "#00FF41"],
		page: { light: hackerTerminalLight, dark: hackerTerminalDark },
	},
	{
		name: "Hellfire",
		primary: ["#C2410C", "#F97316"],
		page: { light: hellfireLight, dark: hellfireDark },
	},
	{
		name: "Abyssal",
		primary: ["#7C3AED", "#B46AF8"],
		page: { light: abyssalLight, dark: abyssalDark },
	},
];
