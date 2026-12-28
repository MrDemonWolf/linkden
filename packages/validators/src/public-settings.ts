import { type CaptchaProvider, isCaptchaProvider } from "./captcha-origins";

/** Page language: a BCP 47 tag such as "en" or "pt-BR". This file loads no zod, so the page can use it. */
export const SITE_LANGUAGE_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/;

/** What visitors see until the owner picks a default color mode. */
export const DEFAULT_COLOR_MODE = "system";

/** Public footer copy until the owner saves their own. */
export const DEFAULT_BRANDING_TEXT = "Powered by LinkDen · by MrDemonWolf, Inc.";

// Settings getPage actually returns. Read by key so a page view never pulls the
// secret rows (wallet signer key, API keys) or large unused blobs out of D1.
export const PUBLIC_PAGE_SETTING_KEYS = [
	"profile_name",
	"avatar_url",
	"bio",
	"verified_badge",
	"page_layout",
	"theme",
	"theme_preset",
	"custom_primary",
	"custom_secondary",
	"custom_accent",
	"custom_background",
	"custom_css",
	"social_icon_shape",
	"default_color_mode",
	"seo_title",
	"seo_description",
	"seo_og_image",
	"seo_og_mode",
	"seo_og_template",
	"site_language",
	"branding_enabled",
	"branding_text",
	"branding_link",
	"branding_logo_url",
	"branding_favicon_url",
	"branding_site_name",
	"branding_pp_url",
	"branding_pp_mode",
	"branding_pp_text",
	"branding_tos_url",
	"branding_tos_mode",
	"branding_tos_text",
	"banner_preset",
	"banner_enabled",
	"banner_mode",
	"banner_custom_url",
	"vcard_enabled",
	"vcard_data",
	"contact_form_enabled",
	"captcha_provider",
	"captcha_site_key",
	"consent_banner_enabled",
	"consent_banner_text",
	"consent_privacy_url",
	"consent_categories",
] as const;

/**
 * The link preview image Design > SEO shows as selected, for stored or unset
 * keys. The setup wizard never writes these keys, so the live page, the static
 * build and the admin form must all resolve the defaults here.
 */
export function resolveOgImageSettings(settings: Readonly<Record<string, string | undefined>>): {
	mode: "template" | "custom";
	template: string;
} {
	const stored = settings.seo_og_mode;
	return {
		mode:
			stored === "template" || stored === "custom"
				? stored
				: settings.seo_og_image
					? "custom"
					: "template",
		template: settings.seo_og_template || "minimal",
	};
}

/**
 * Page title and description for the browser tab, search results and shared links.
 * The fallbacks are read by visitors, so they describe the page, not LinkDen.
 */
export function resolvePageMetadata(
	seo: { seoTitle?: string | null; seoDescription?: string | null } | null | undefined,
	profile: { name?: string | null; bio?: string | null } | null | undefined,
): { title: string; description: string } {
	const name = profile?.name?.trim();
	return {
		title: seo?.seoTitle?.trim() || name || "Links",
		description:
			seo?.seoDescription?.trim() ||
			profile?.bio?.trim() ||
			(name ? `Links from ${name}, all on one page.` : "Links, all on one page."),
	};
}

/**
 * The profile visitors see: the saved fields, with the account's name as the fallback.
 * Its image is never used: no photo means initials.
 */
export function resolvePublicProfile(
	settings: Readonly<Record<string, string | undefined>>,
	account: { name: string },
) {
	return {
		name: settings.profile_name?.trim() || account.name,
		image: settings.avatar_url || null,
		bio: settings.bio?.trim() || null,
		isVerified: settings.verified_badge === "true",
	};
}

export type PublicPageSettings = ReturnType<typeof resolvePublicPageSettings>;

/** Owner text as saved, or null when it is empty or only spaces: it must not replace a fallback with nothing. */
export const filledText = (text: string | undefined): string | null => (text?.trim() ? text : null);

/** Explicit public response fields only. Callers calculate vCard availability from visible cards. */
export function resolvePublicPageSettings(
	settings: Readonly<Record<string, string | undefined>>,
	vcardDownloadAvailable: boolean,
) {
	const captchaProvider: CaptchaProvider | "none" = isCaptchaProvider(settings.captcha_provider)
		? settings.captcha_provider
		: "none";
	const ppMode: "text" | "url" = settings.branding_pp_mode === "text" ? "text" : "url";
	const tosMode: "text" | "url" = settings.branding_tos_mode === "text" ? "text" : "url";
	const ppUrl = ppMode === "url" ? settings.branding_pp_url || null : null;
	const pageLayout: "split" | "stacked" = settings.page_layout === "stacked" ? "stacked" : "split";
	const og = resolveOgImageSettings(settings);
	return {
		pageLayout,
		seoTitle: filledText(settings.seo_title),
		seoDescription: filledText(settings.seo_description),
		seoOgImage: settings.seo_og_image || null,
		// "Upload image" with nothing uploaded shares the template card, never an empty one.
		seoOgMode: settings.seo_og_image ? og.mode : ("template" as const),
		seoOgTemplate: og.template,
		brandingEnabled: settings.branding_enabled !== "false",
		brandingText: filledText(settings.branding_text) ?? DEFAULT_BRANDING_TEXT,
		brandingLink: settings.branding_link || null,
		defaultColorMode: settings.default_color_mode || DEFAULT_COLOR_MODE,
		vcardEnabled: settings.vcard_enabled === "true",
		vcardDownloadAvailable,
		contactFormEnabled: settings.contact_form_enabled === "true",
		captchaProvider,
		captchaSiteKey: captchaProvider !== "none" ? settings.captcha_site_key || null : null,
		bannerPreset: settings.banner_preset || null,
		bannerEnabled: settings.banner_enabled === "true",
		bannerMode: (settings.banner_mode as "preset" | "custom") || "preset",
		bannerCustomUrl: settings.banner_custom_url || null,
		themePreset: settings.theme_preset || "default",
		customPrimary: settings.custom_primary || null,
		customSecondary: settings.custom_secondary || null,
		customAccent: settings.custom_accent || null,
		customBackground: settings.custom_background || null,
		customCss: settings.custom_css || null,
		socialIconShape: (settings.social_icon_shape as "circle" | "rounded-square") || null,
		brandingLogoUrl: settings.branding_logo_url || null,
		brandingFaviconUrl: settings.branding_favicon_url || null,
		brandingSiteName: filledText(settings.branding_site_name),
		brandingPpUrl: ppUrl,
		brandingTosUrl: tosMode === "url" ? settings.branding_tos_url || null : null,
		brandingPpMode: ppMode,
		brandingPpText: ppMode === "text" ? filledText(settings.branding_pp_text) : null,
		brandingTosMode: tosMode,
		brandingTosText: tosMode === "text" ? filledText(settings.branding_tos_text) : null,
		consentBannerEnabled: settings.consent_banner_enabled !== "false",
		consentBannerText: filledText(settings.consent_banner_text),
		consentPrivacyUrl: settings.consent_privacy_url || ppUrl,
		consentCategories: settings.consent_categories || null,
		siteLanguage: settings.site_language || null,
	};
}
