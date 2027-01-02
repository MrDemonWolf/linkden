import type { MissingPart } from "@linkden/validators/block-readiness";
import type { PublicPageSettings } from "@linkden/validators/public-settings";
import type { ReactNode } from "react";
import type { ResolvedBlockIcon } from "./block-icon";

type Always =
	| "seoTitle"
	| "seoDescription"
	| "seoOgImage"
	| "brandingEnabled"
	| "brandingText"
	| "defaultColorMode"
	| "vcardEnabled"
	| "contactFormEnabled"
	| "captchaProvider"
	| "captchaSiteKey"
	| "bannerPreset"
	| "bannerEnabled"
	| "themePreset"
	| "customPrimary"
	| "customSecondary"
	| "customAccent"
	| "customBackground"
	| "customCss";

type Sometimes =
	| "pageLayout"
	| "vcardDownloadAvailable"
	| "bannerMode"
	| "bannerCustomUrl"
	| "brandingPpUrl"
	| "brandingPpText"
	| "brandingLink"
	| "consentBannerEnabled"
	| "consentBannerText"
	| "consentPrivacyUrl"
	| "consentCategories"
	| "siteLanguage";

/**
 * The settings the page draws from, taken from the mapper's own type.
 * `vcardDownloadAvailable`: the footer "Save contact" download has something to
 * serve (vCard on, no vCard block, global vCard data saved). Without it the
 * older rule holds: vCard on and no vCard block.
 */
type PageSettings = Pick<PublicPageSettings, Always> &
	Partial<Pick<PublicPageSettings, Sometimes>> & {
		/** Null when never chosen: circles. */
		socialIconShape: "circle" | "rounded-square" | null;
	};

/** What the public page renders: `public.getPage`, a static snapshot, or the admin draft. */
export interface PageData {
	profile: {
		name: string;
		image: string | null;
		bio: string | null;
		isVerified: boolean;
	};
	blocks: Array<{
		id: string;
		type: string;
		title: string | null;
		url: string | null;
		icon: string | null;
		embedType: string | null;
		embedUrl: string | null;
		/** Old pages only; the live page's answer leaves it out. */
		socialIcons?: string | null;
		config: string | null;
		position: number;
		/** Resolved block icon (lib/page-blocks.ts); absent in the editor preview. */
		iconSvg?: ResolvedBlockIcon | null;
		/** What the block still needs before visitors can use it (lib/page-blocks.ts). */
		missing?: MissingPart | null;
	}>;
	socialNetworks?: Array<{
		slug: string;
		name: string;
		url: string;
		hex: string;
		svgPath: string;
	}>;
	theme?: {
		preset?: string;
		customColors?: Record<string, string>;
	} | null;
	settings: PageSettings;
}

/** Editor preview only: draws an icon whose name was never resolved. */
export type RenderIcon = (icon: string) => ReactNode;
