import { describe, expect, it } from "vitest";
import { ACTIVE_CAPTCHA_PROVIDERS } from "../captcha-origins";
import {
	resolveOgImageSettings,
	resolvePageMetadata,
	resolvePublicPageSettings,
	resolvePublicProfile,
	SITE_LANGUAGE_PATTERN,
} from "../public-settings";
import { CAPTCHA_PROVIDERS, OG_TEMPLATE_IDS } from "../settings-registry";

describe("public settings response", () => {
	it("retains public defaults and caller-computed vCard availability", () => {
		expect(resolvePublicPageSettings({}, false)).toMatchObject({
			pageLayout: "split",
			brandingEnabled: true,
			defaultColorMode: "system",
			bannerMode: "preset",
			themePreset: "default",
			socialIconShape: null,
			vcardDownloadAvailable: false,
			consentBannerEnabled: true,
		});
		expect(resolvePublicPageSettings({ vcard_enabled: "true" }, true)).toMatchObject({
			vcardEnabled: true,
			vcardDownloadAvailable: true,
		});
	});

	it("ships the default link preview template on a fresh install", () => {
		expect(resolveOgImageSettings({})).toEqual({ mode: "template", template: OG_TEMPLATE_IDS[0] });
		expect(resolvePublicPageSettings({}, false)).toMatchObject({
			seoOgMode: "template",
			seoOgTemplate: "minimal",
		});
		// Picking a template saves only that key.
		expect(resolveOgImageSettings({ seo_og_template: "bold" })).toEqual({
			mode: "template",
			template: "bold",
		});
		const seo_og_image = "/api/images/og_image/1.png";
		expect(resolveOgImageSettings({ seo_og_image }).mode).toBe("custom");
		expect(resolveOgImageSettings({ seo_og_image, seo_og_mode: "template" }).mode).toBe("template");
		expect(resolveOgImageSettings({ seo_og_mode: "custom" }).mode).toBe("custom");
		// The form keeps the choice; the page shares a real card until there is an image.
		expect(resolvePublicPageSettings({ seo_og_mode: "custom" }, false).seoOgMode).toBe("template");
		expect(
			resolvePublicPageSettings({ seo_og_mode: "custom", seo_og_image }, false).seoOgMode,
		).toBe("custom");
	});

	it("offers and serves the same spam check services", () => {
		expect(CAPTCHA_PROVIDERS).toEqual(["none", ...ACTIVE_CAPTCHA_PROVIDERS]);
		for (const captcha_provider of CAPTCHA_PROVIDERS) {
			expect(resolvePublicPageSettings({ captcha_provider }, false).captchaProvider).toBe(
				captcha_provider,
			);
		}
	});

	it("accepts only language tags", () => {
		for (const tag of ["en", "pt-BR", "zh-Hant-TW"]) expect(tag).toMatch(SITE_LANGUAGE_PATTERN);
		for (const tag of ["", "english", "en_US", 'en" onload="x'])
			expect(tag).not.toMatch(SITE_LANGUAGE_PATTERN);
	});

	it("shows the saved profile, with the account behind it", () => {
		const account = { name: "login" };
		expect(resolvePublicProfile({}, account)).toEqual({
			name: "login",
			image: null,
			bio: null,
			isVerified: false,
		});
		expect(
			resolvePublicProfile(
				{ profile_name: "Ada", avatar_url: "/a.png", bio: "Hi", verified_badge: "true" },
				account,
			),
		).toEqual({ name: "Ada", image: "/a.png", bio: "Hi", isVerified: true });
		expect(resolvePublicProfile({ profile_name: "  ", bio: " \n " }, account)).toMatchObject({
			name: "login",
			bio: null,
		});
		expect(resolvePublicProfile({ profile_name: " Ada ", bio: " Hi " }, account)).toMatchObject({
			name: "Ada",
			bio: "Hi",
		});
	});

	it("titles the page from the SEO fields, then the profile, then text about the page", () => {
		const profile = { name: "Ada", bio: "Engineer" };
		expect(
			resolvePageMetadata({ seoTitle: "Links", seoDescription: "All of them" }, profile),
		).toEqual({ title: "Links", description: "All of them" });
		expect(resolvePageMetadata({ seoTitle: null, seoDescription: "" }, profile)).toEqual({
			title: "Ada",
			description: "Engineer",
		});
		expect(resolvePageMetadata(null, { name: "Ada", bio: "" })).toEqual({
			title: "Ada",
			description: "Links from Ada, all on one page.",
		});
		expect(resolvePageMetadata(null, null)).toEqual({
			title: "Links",
			description: "Links, all on one page.",
		});
	});

	it("treats text of only spaces as empty and trims the rest", () => {
		expect(
			resolvePageMetadata(
				{ seoTitle: "  ", seoDescription: "\n " },
				{ name: " Ada ", bio: " Engineer " },
			),
		).toEqual({ title: "Ada", description: "Engineer" });
		expect(resolvePageMetadata(null, { name: "  ", bio: "  " })).toEqual({
			title: "Links",
			description: "Links, all on one page.",
		});
	});

	it("resolves whole-page layout and preserves the split default for unset or invalid values", () => {
		expect(resolvePublicPageSettings({ page_layout: "stacked" }, false).pageLayout).toBe("stacked");
		for (const page_layout of [undefined, "", "split", "grid", "unsupported"]) {
			expect(resolvePublicPageSettings({ page_layout }, false).pageLayout).toBe("split");
		}
	});

	it("treats a legal text of only spaces as none", () => {
		const text = { branding_pp_mode: "text", branding_tos_mode: "text" };
		expect(
			resolvePublicPageSettings(
				{ ...text, branding_pp_text: " \n ", branding_tos_text: "   " },
				false,
			),
		).toMatchObject({ brandingPpText: null, brandingTosText: null });
		expect(
			resolvePublicPageSettings({ ...text, branding_tos_text: "  Terms " }, false).brandingTosText,
		).toBe("  Terms ");
	});

	it("treats owner text of only spaces as not set", () => {
		const blank = {
			seo_title: "  ",
			seo_description: "  ",
			branding_text: "  ",
			branding_site_name: "  ",
			consent_banner_text: "  ",
		};
		expect(resolvePublicPageSettings(blank, false)).toEqual(resolvePublicPageSettings({}, false));
	});

	it("hides stale legal alternatives and falls back to the selected privacy URL", () => {
		const settings = {
			branding_pp_url: "https://example.com/privacy",
			branding_pp_text: "Privacy text",
			branding_tos_url: "https://example.com/terms",
			branding_tos_text: "Terms text",
		};
		expect(resolvePublicPageSettings(settings, false)).toMatchObject({
			brandingPpUrl: settings.branding_pp_url,
			brandingPpText: null,
			brandingTosUrl: settings.branding_tos_url,
			brandingTosText: null,
			consentPrivacyUrl: settings.branding_pp_url,
		});
		expect(
			resolvePublicPageSettings(
				{ ...settings, branding_pp_mode: "text", branding_tos_mode: "text" },
				false,
			),
		).toMatchObject({
			brandingPpUrl: null,
			brandingPpText: settings.branding_pp_text,
			brandingTosUrl: null,
			brandingTosText: settings.branding_tos_text,
			consentPrivacyUrl: null,
		});
	});

	it("never spreads unknown or secret values and fails closed on unsupported CAPTCHA providers", () => {
		const response = resolvePublicPageSettings(
			{
				captcha_provider: "constructor",
				captcha_site_key: "PRIVATE_UNUSED_SITE_KEY",
				captcha_secret_key: "PRIVATE_CAPTCHA_SECRET",
				email_api_key: "PRIVATE_EMAIL_KEY",
				brevo_api_key: "PRIVATE_BREVO_KEY",
				cloudflare_email_token: "PRIVATE_CLOUDFLARE_TOKEN",
				cloudflare_account_id: "PRIVATE_ACCOUNT_ID",
				unregistered: "PRIVATE_UNKNOWN",
			},
			false,
		);
		expect(response.captchaProvider).toBe("none");
		expect(response.captchaSiteKey).toBeNull();
		expect(JSON.stringify(response)).not.toContain("PRIVATE_");
	});
});
