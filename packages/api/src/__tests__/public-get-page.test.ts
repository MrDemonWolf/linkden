import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The public router imports the D1 `db` singleton; point it at the in-memory
// libsql test database so getPage runs against real tables.
// Workers-only module; the router only reads env inside submitContact/track*.
vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const { db } = await createTestDb();
	return { db };
});

const { db } = await import("@linkden/db");
const { block, siteSettings, user } = await import("@linkden/db/schema/index");
const { getSettingMeta, isSecretKey } = await import("@linkden/validators/settings-registry");
const { appRouter } = await import("../routers/index");
const { PUBLIC_PAGE_SETTING_KEYS } = await import("../routers/public");

const caller = appRouter.createCaller({ session: null, headers: new Headers() } as never);

async function setSettings(values: Record<string, string>) {
	for (const [key, value] of Object.entries(values)) {
		await db
			.insert(siteSettings)
			.values({ key, value })
			.onConflictDoUpdate({ target: siteSettings.key, set: { value } });
	}
}

async function seedBlock(
	id: string,
	fields: Partial<typeof block.$inferInsert> = {},
): Promise<void> {
	await db.insert(block).values({
		id,
		type: "link",
		title: id,
		position: 0,
		isEnabled: true,
		status: "published",
		url: "https://example.com",
		createdAt: new Date(),
		updatedAt: new Date(),
		...fields,
	});
}

beforeAll(async () => {
	await db.insert(user).values({
		id: "u1",
		name: "login-name",
		email: "a@b.co",
		emailVerified: true,
		createdAt: new Date(),
		updatedAt: new Date(),
	});
});

beforeEach(async () => {
	await db.delete(block);
	await db.delete(siteSettings);
});

describe("public.getPage profile name", () => {
	it("falls back to the account name when profile_name is unset", async () => {
		const page = await caller.public.getPage();
		expect(page.profile?.name).toBe("login-name");
	});

	it("uses the profile_name setting the Profile editor writes", async () => {
		await setSettings({ profile_name: "Nathan Dev" });
		const page = await caller.public.getPage();
		expect(page.profile?.name).toBe("Nathan Dev");
	});

	it("shows no photo when only the account has an image", async () => {
		await db.update(user).set({ image: "https://example.com/me.png" });
		expect((await caller.public.getPage()).profile?.image).toBeNull();
		await setSettings({ avatar_url: "https://example.com/ada.png" });
		expect((await caller.public.getPage()).profile?.image).toBe("https://example.com/ada.png");
	});
});

describe("public.getPage blocks", () => {
	it("serves only enabled, published blocks inside their schedule window", async () => {
		const day = 86_400_000;
		await seedBlock("live");
		await seedBlock("draft", { status: "draft" });
		await seedBlock("off", { isEnabled: false });
		await seedBlock("future", { scheduledStart: new Date(Date.now() + day) });
		await seedBlock("expired", { scheduledEnd: new Date(Date.now() - day) });
		await seedBlock("window", {
			scheduledStart: new Date(Date.now() - day),
			scheduledEnd: new Date(Date.now() + day),
		});
		const page = await caller.public.getPage();
		expect(page.blocks.map((b) => b.id).sort()).toEqual(["live", "window"]);
	});

	it("sends only what the page draws", async () => {
		await seedBlock("a", {
			scheduledEnd: new Date(Date.now() + 86_400_000),
			socialIcons: "x",
			config: '{"description":"Hi","email":"me@ex.com"}',
		});
		const [sent] = (await caller.public.getPage()).blocks;
		expect(Object.keys(sent!).sort()).toEqual([
			"config",
			"embedType",
			"embedUrl",
			"icon",
			"id",
			"position",
			"title",
			"type",
			"url",
		]);
		expect(JSON.parse(sent!.config!)).toEqual({ description: "Hi" });
	});

	it("orders tied positions deterministically by creation time", async () => {
		await seedBlock("second", { position: 1, createdAt: new Date(2_000) });
		await seedBlock("first", { position: 1, createdAt: new Date(1_000) });
		await seedBlock("top", { position: 0, createdAt: new Date(3_000) });
		const page = await caller.public.getPage();
		expect(page.blocks.map((b) => b.id)).toEqual(["top", "first", "second"]);
	});
});

describe("public.getPage settings", () => {
	it("reads only registered, non-secret settings", () => {
		expect(PUBLIC_PAGE_SETTING_KEYS.filter((k) => !getSettingMeta(k))).toEqual([]);
		expect(PUBLIC_PAGE_SETTING_KEYS.filter((k) => isSecretKey(k))).toEqual([]);
	});

	it("sends null for a legal text of only spaces", async () => {
		await setSettings({
			branding_pp_mode: "text",
			branding_pp_text: " \n ",
			branding_tos_mode: "text",
			branding_tos_text: "   ",
		});
		expect((await caller.public.getPage()).settings).toMatchObject({
			brandingPpText: null,
			brandingTosText: null,
		});
	});

	it("exposes the CAPTCHA provider and site key, never the secret", async () => {
		await setSettings({
			captcha_provider: "turnstile",
			captcha_site_key: "0xSITE",
			captcha_secret_key: "0xSECRET",
		});
		const page = await caller.public.getPage();
		expect(page.settings.captchaProvider).toBe("turnstile");
		expect(page.settings.captchaSiteKey).toBe("0xSITE");
		expect(JSON.stringify(page)).not.toContain("0xSECRET");
	});

	it("reports an unknown or unset CAPTCHA provider as none", async () => {
		expect((await caller.public.getPage()).settings.captchaProvider).toBe("none");
		await setSettings({ captcha_provider: "constructor", captcha_site_key: "k" });
		const page = await caller.public.getPage();
		expect(page.settings.captchaProvider).toBe("none");
		expect(page.settings.captchaSiteKey).toBeNull();
	});

	it("honours the privacy policy mode and reuses it for the consent banner", async () => {
		await setSettings({ branding_pp_mode: "url", branding_pp_url: "https://ex.com/privacy" });
		let page = await caller.public.getPage();
		expect(page.settings.brandingPpUrl).toBe("https://ex.com/privacy");
		expect(page.settings.consentPrivacyUrl).toBe("https://ex.com/privacy");
		expect(page.settings.brandingPpText).toBeNull();

		// Switching to text mode must not keep linking the old URL.
		await setSettings({ branding_pp_mode: "text", branding_pp_text: "We keep little." });
		page = await caller.public.getPage();
		expect(page.settings.brandingPpMode).toBe("text");
		expect(page.settings.brandingPpUrl).toBeNull();
		expect(page.settings.brandingPpText).toBe("We keep little.");
		expect(page.settings.consentPrivacyUrl).toBeNull();
	});

	it("prefers an explicit consent privacy URL", async () => {
		await setSettings({
			branding_pp_url: "https://ex.com/privacy",
			consent_privacy_url: "https://ex.com/cookies",
		});
		const page = await caller.public.getPage();
		expect(page.settings.consentPrivacyUrl).toBe("https://ex.com/cookies");
	});

	it("sends an address saved with a password without it, to the page and to the login", async () => {
		const stored = "https://ada:secret@example.com/x";
		const addresses = [
			"avatar_url",
			"banner_custom_url",
			"seo_og_image",
			"branding_link",
			"branding_logo_url",
			"branding_favicon_url",
			"branding_pp_url",
			"branding_tos_url",
			"consent_privacy_url",
		];
		await setSettings({
			...Object.fromEntries(addresses.map((key) => [key, stored])),
			banner_mode: "custom",
		});
		const page = await caller.public.getPage();
		const status = await caller.public.getSetupStatus();
		expect(JSON.stringify([page, status])).not.toContain("secret");
		expect(page.profile?.image).toBe("https://example.com/x");
		expect(page.settings).toMatchObject({
			brandingLink: "https://example.com/x",
			brandingPpUrl: "https://example.com/x",
			consentPrivacyUrl: "https://example.com/x",
		});
		expect(status.branding).toMatchObject({
			logoUrl: "https://example.com/x",
			ppUrl: "https://example.com/x",
			tosUrl: "https://example.com/x",
		});
		// The saved text stays, for the owner to correct.
		const saved = await db.select().from(siteSettings);
		expect(saved.filter((row) => row.value === stored)).toHaveLength(addresses.length);
	});
});

describe("public.getPage footer vCard, branding link, language", () => {
	it("reports vcardDownloadAvailable only when /api/vcard has a card to serve", async () => {
		expect((await caller.public.getPage()).settings.vcardDownloadAvailable).toBe(false);

		await setSettings({ vcard_enabled: "true" });
		// Enabled but empty: the download would 404.
		expect((await caller.public.getPage()).settings.vcardDownloadAvailable).toBe(false);

		await setSettings({ vcard_data: JSON.stringify({ fullName: "Ada" }) });
		expect((await caller.public.getPage()).settings.vcardDownloadAvailable).toBe(true);

		await setSettings({ vcard_data: "" });
		await seedBlock("card", { type: "vcard", config: JSON.stringify({ email: "a@b.co" }) });
		expect((await caller.public.getPage()).settings.vcardDownloadAvailable).toBe(true);

		await setSettings({ vcard_enabled: "false" });
		expect((await caller.public.getPage()).settings.vcardDownloadAvailable).toBe(false);
	});

	it("goes by the first visible card, as the download does", async () => {
		await setSettings({ vcard_enabled: "true" });
		await seedBlock("empty", { type: "vcard", config: "{}", position: 0 });
		await seedBlock("filled", { type: "vcard", config: '{"fullName":"Ada"}', position: 1 });
		expect((await caller.public.getPage()).settings.vcardDownloadAvailable).toBe(false);
	});

	it("never passes a stored theme on in a shape the page can't use", async () => {
		for (const theme of ['{"anything":1}', "not json", "[]", "7"]) {
			await setSettings({ theme });
			expect((await caller.public.getPage()).theme, theme).toBeNull();
		}
	});

	it("passes the footer branding link and the page language through", async () => {
		let page = await caller.public.getPage();
		expect(page.settings.brandingLink).toBeNull();
		expect(page.settings.siteLanguage).toBeNull();
		await setSettings({ branding_link: "https://ex.com", site_language: "pt-BR" });
		page = await caller.public.getPage();
		expect(page.settings.brandingLink).toBe("https://ex.com");
		expect(page.settings.siteLanguage).toBe("pt-BR");
	});
});

describe("public.getSetupStatus", () => {
	const email = { email_api_key: "re_live", email_from: "site@ex.com" };

	it("reports emailConfigured as a boolean only, never the key or sender", async () => {
		let status = await caller.public.getSetupStatus();
		expect(status.emailConfigured).toBe(false);
		await setSettings(email);
		status = await caller.public.getSetupStatus();
		expect(status.emailConfigured).toBe(true);
		expect(JSON.stringify(status)).not.toContain("re_live");
		expect(JSON.stringify(status)).not.toContain("site@ex.com");
		// A provider without a transport can't send.
		await setSettings({ email_provider: "sendgrid" });
		expect((await caller.public.getSetupStatus()).emailConfigured).toBe(false);
		// Brevo needs its own key, and Cloudflare none.
		await setSettings({ email_provider: "brevo" });
		expect((await caller.public.getSetupStatus()).emailConfigured).toBe(false);
		await setSettings({ brevo_api_key: "xkeysib-live" });
		status = await caller.public.getSetupStatus();
		expect(status.emailConfigured).toBe(true);
		expect(JSON.stringify(status)).not.toContain("xkeysib");
		await setSettings({ email_provider: "cloudflare" });
		expect((await caller.public.getSetupStatus()).emailConfigured).toBe(true);
		await setSettings({ email_from: "" });
		expect((await caller.public.getSetupStatus()).emailConfigured).toBe(false);
	});

	it("sends only the legal link or text in use", async () => {
		const legal = {
			branding_pp_url: "https://ex.com/privacy",
			branding_pp_text: "Privacy draft",
			branding_tos_url: "https://ex.com/terms",
			branding_tos_text: "Terms draft",
		};
		await setSettings({ ...legal, branding_pp_mode: "url", branding_tos_mode: "text" });
		expect((await caller.public.getSetupStatus()).branding).toMatchObject({
			ppMode: "url",
			ppUrl: legal.branding_pp_url,
			ppText: null,
			tosMode: "text",
			tosUrl: null,
			tosText: legal.branding_tos_text,
		});
		// Unset and unknown modes read as a link.
		await setSettings({ branding_pp_mode: "legacy", branding_tos_mode: "url" });
		const status = await caller.public.getSetupStatus();
		expect(status.branding).toMatchObject({ ppMode: "url", tosMode: "url" });
		expect(JSON.stringify(status)).not.toContain("draft");
	});

	it("sends null for a site name or legal text of only spaces", async () => {
		await setSettings({
			branding_site_name: "  ",
			branding_pp_mode: "text",
			branding_pp_text: " \n ",
			branding_tos_mode: "text",
			branding_tos_text: "   ",
		});
		expect((await caller.public.getSetupStatus()).branding).toMatchObject({
			siteName: null,
			ppText: null,
			tosText: null,
		});
	});

	it("does not return the retired login logo and background settings", async () => {
		await setSettings({ branding_login_bg_custom_url: "https://img.example.com/old-login.png" });
		const status = await caller.public.getSetupStatus();
		expect(JSON.stringify(status)).not.toContain("old-login.png");
		expect(Object.keys(status.branding).filter((key) => key.startsWith("login"))).toEqual([]);
	});

	it("offers magic link only when it is on, email works and 2FA is off", async () => {
		await setSettings({ magic_link_enabled: "true" });
		expect((await caller.public.getSetupStatus()).magicLinkEnabled).toBe(false);

		await setSettings(email);
		expect((await caller.public.getSetupStatus()).magicLinkEnabled).toBe(true);

		await db.update(user).set({ twoFactorEnabled: true });
		try {
			expect((await caller.public.getSetupStatus()).magicLinkEnabled).toBe(false);
		} finally {
			await db.update(user).set({ twoFactorEnabled: false });
		}
	});
});

describe("first run", () => {
	it("reports no profile until the admin exists, so / redirects to the setup wizard", async () => {
		const admins = await db.select().from(user);
		await db.delete(user);
		try {
			const page = await caller.public.getPage();
			expect(page.profile).toBeNull();
			expect((await caller.public.getSetupStatus()).completed).toBe(false);
		} finally {
			await db.insert(user).values(admins);
		}
		expect((await caller.public.getPage()).profile).not.toBeNull();
	});
});
