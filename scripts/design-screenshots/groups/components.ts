// ─── Components group ────────────────────────────────────────────────────────
// Element crops for apps/docs/content/docs/design-system/components.mdx: the
// shared primitives and admin building blocks exactly where the real app
// renders them (buttons, fields, ColorField, ImageUploadField, cards, page
// headers, navigation, StickySaveBar, the publication pill, badges, dialogs,
// toasts and QueryError).
//
// Read-only: every page aborts non-GET requests to /trpc and /api, so a stray
// click can never save, apply, delete, upload or mark a message read. Edits are
// typed and then abandoned with the context; dialogs and menus are dismissed.
// The QueryError capture also aborts the settings read itself (a simulated
// network failure), the EmptyState capture rewrites the Inbox list read to an
// empty list in the browser, and the skeleton capture holds that read open.
// None of these change anything on the server.
//
// COMPONENTS_ONLY=buttons,fields,… limits a run to some sections (see SECTIONS).

import type { Locator, Page } from "@playwright/test";
import { type CaptureContext, type ContextOptions, env, openPage, type Scheme } from "../lib";
import {
	overrideTrpc,
	publishingDialog,
	publishingStatus,
	viewPage,
	withPublishingStatus,
} from "./_shared";

const SECTIONS = [
	"buttons",
	"fields",
	"color",
	"uploads",
	"cards",
	"headers",
	"nav",
	"mobile",
	"save",
	"pill",
	"badges",
	"dialogs",
	"feedback",
	"extras",
] as const;
type Section = (typeof SECTIONS)[number];

function wanted(section: Section): boolean {
	const only = env("COMPONENTS_ONLY");
	if (!only) return true;
	return only.split(",").includes(section);
}

const SCHEMES: readonly Scheme[] = ["light", "dark"];

// Fail fast on a wrong selector instead of Playwright's 30s default.
const open = (ctx: CaptureContext, options: ContextOptions): Promise<Page> =>
	openPage(ctx, options, { timeout: 12_000 });

/** An element-scale (2x) signed-in admin page at `path`. */
async function admin(
	ctx: CaptureContext,
	scheme: Scheme,
	path: string,
	device: ContextOptions["device"] = "element",
): Promise<Page> {
	const page = await open(ctx, { device, scheme, signedIn: true });
	await ctx.goto(page, path);
	return page;
}

/** A viewport clip around several elements (all must be on screen), padded. */
async function unionClip(
	page: Page,
	targets: Locator[],
	pad = 16,
): Promise<{ x: number; y: number; width: number; height: number }> {
	const boxes = [];
	for (const target of targets) {
		const box = await target.boundingBox();
		if (!box) throw new Error(`unionClip: target not visible (${target})`);
		boxes.push(box);
	}
	const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
	const left = Math.min(...boxes.map((b) => b.x));
	const top = Math.min(...boxes.map((b) => b.y));
	const right = Math.max(...boxes.map((b) => b.x + b.width));
	const bottom = Math.max(...boxes.map((b) => b.y + b.height));
	const x = Math.max(0, Math.floor(left - pad));
	const y = Math.max(0, Math.floor(top - pad));
	return {
		x,
		y,
		width: Math.min(viewport.width, Math.ceil(right + pad)) - x,
		height: Math.min(viewport.height, Math.ceil(bottom + pad)) - y,
	};
}

/** Park the pointer where it hovers nothing interactive. */
async function parkMouse(page: Page): Promise<void> {
	await page.mouse.move(700, 880);
}

/** A card by its own heading. Its text would also match another card that uses the word. */
const card = (page: Page, title: string): Locator =>
	page
		.locator('[data-slot="card"]')
		.filter({ has: page.getByRole("heading", { name: title, exact: true }) });

// ─── Buttons ─────────────────────────────────────────────────────────────────

async function buttons(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const page = await open(ctx, { device: "element", scheme, signedIn: true });
	await withPublishingStatus(page);
	await ctx.goto(page, "/admin/settings/data");
	await ctx.shot(card(page, "Delete"), {
		name: `danger-zone-${scheme}`,
		description: `Settings → Data, Delete section with Delete page content… and Reset LinkDen…, ${scheme}`,
	});

	const pill = publishingStatus(page);
	const live = viewPage(page);
	await parkMouse(page);
	await ctx.shot(page, {
		name: `top-bar-actions-${scheme}`,
		description: `Top-bar actions: publication pill (publishing status), Share your page, View page (outline sm), ${scheme}`,
		clip: await unionClip(page, [pill, live], 12),
	});
}

// ─── Inputs, Textarea, Select, Switch, Checkbox ──────────────────────────────

async function fields(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	// Profile card: SectionHeader, avatar ImageUploadField, Input, Textarea, CharCount.
	const profile = await admin(ctx, scheme, "/admin/links/profile");
	await ctx.shot(card(profile, "Your profile"), {
		name: `profile-card-${scheme}`,
		description: `Page → Profile card: SectionHeader, round ImageUploadField with Replace/Crop/Remove, Input and Textarea with CharCount, ${scheme}`,
	});
	const name = profile.getByRole("textbox", { name: "Name", exact: true });
	await name.focus();
	await ctx.prepare(profile, { keepFocus: true });
	await ctx.shot(name.locator("xpath=.."), {
		name: `input-focus-${scheme}`,
		description: `Name Input with keyboard focus: 2px ring with offset, ${scheme}`,
	});

	// Email: SectionCard + FieldGroup columns={2} + SecretInput + Input, at rest.
	const email = await admin(ctx, scheme, "/admin/settings/email");
	await ctx.shot(card(email, "Sending email"), {
		name: `email-provider-card-${scheme}`,
		description: `Settings → Email: SectionCard with FieldGroup columns={2}, SecretInput (Resend API key) and Input (From address), ${scheme}`,
	});

	// Invalid value: aria-invalid border + field error. The save bar counts wrong fields
	// only after a try to save, and a form with a wrong field sends nothing.
	// The viewport is taller than the page, so the save bar rests at the end of the form.
	await email.setViewportSize({ width: 1440, height: 1300 });
	const from = email.getByLabel("From address");
	await from.fill("studio@");
	const bar = email.locator("[data-save-surface]");
	await bar.getByRole("button", { name: "Save changes" }).click();
	await bar.getByText("1 field needs fixing").filter({ visible: true }).first().waitFor();
	await ctx.prepare(email);
	await parkMouse(email);
	await ctx.shot(email.locator("main"), {
		name: `field-error-save-bar-${scheme}`,
		description: `Invalid From address after a try to save: destructive border, the error under the field, and a save bar that says 1 field needs fixing, ${scheme}`,
		padding: 0,
	});

	// An open Select, with one item highlighted.
	const spam = await admin(ctx, scheme, "/admin/settings/integrations");
	const select = spam.locator('[role="combobox"]').first();
	await select.click();
	const list = spam.getByRole("listbox");
	await list.waitFor();
	await spam.keyboard.press("ArrowDown");
	await ctx.prepare(spam, { keepFocus: true, settleMs: 150 });
	await ctx.shot(spam, {
		name: `select-open-${scheme}`,
		description: `Settings → Integrations, the Service select opened: a check on the saved item, the next item highlighted, ${scheme}`,
		clip: await unionClip(spam, [spam.getByText("Service", { exact: true }).first(), select, list]),
	});

	// Account: Switch off / disabled, secondary Badge, outline buttons.
	const account = await admin(ctx, scheme, "/admin/settings");
	await ctx.shot(card(account, "Sign-in and security"), {
		name: `login-security-card-${scheme}`,
		description: `Settings → Account: Sign-in and security with Change buttons, ${scheme}`,
	});

	// Checkbox on the signed-out login page.
	const login = await open(ctx, { device: "element", scheme });
	await ctx.goto(login, "/admin/login");
	const remember = login.getByRole("checkbox", { name: "Keep me signed in" });
	const label = login.locator('label[for="remember-me"]');
	// The label is flex-1 (a 44px-tall full-width hit area); clip to its text.
	const checkboxClip = async () => {
		const box = await remember.boundingBox();
		const text = await label.evaluate((el) => {
			const range = document.createRange();
			range.selectNodeContents(el);
			const r = range.getBoundingClientRect();
			return { right: r.right, top: r.top, bottom: r.bottom };
		});
		if (!box) throw new Error("checkbox not visible");
		const pad = 12;
		const top = Math.min(box.y, text.top) - pad;
		const bottom = Math.max(box.y + box.height, text.bottom) + pad;
		return {
			x: Math.floor(box.x - pad),
			y: Math.floor(top),
			width: Math.ceil(text.right + pad - (box.x - pad)),
			height: Math.ceil(bottom - top),
		};
	};
	// "Keep me signed in" starts checked; capture both states (toggling is local state only).
	for (let i = 0; i < 2; i++) {
		const checked = (await remember.getAttribute("aria-checked")) === "true";
		await ctx.prepare(login);
		await parkMouse(login);
		await ctx.shot(login, {
			name: `checkbox-${checked ? "checked" : "unchecked"}-${scheme}`,
			description: checked
				? `Checkbox checked: primary fill with primary-foreground check ("Keep me signed in" on the login page), ${scheme}`
				: `Checkbox unchecked: 3:1 input-border boundary ("Keep me signed in" on the login page), ${scheme}`,
			clip: await checkboxClip(),
		});
		await label.click();
		await login.waitForFunction(
			(was) =>
				document.querySelector('[role="checkbox"]')?.getAttribute("aria-checked") !== String(was),
			checked,
		);
	}
}

// ─── ColorField ──────────────────────────────────────────────────────────────

async function color(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const page = await admin(ctx, scheme, "/admin/design");
	// As tall as the page, so the save bar rests at its end and covers no field.
	await page.setViewportSize({ width: 1440, height: 2800 });
	const primary = page.locator("#color-primary");
	const accent = page.locator("#color-accent");
	const background = page.locator("#color-bg");

	// No color is easy to read on both of a theme's backgrounds: it takes one background
	// for light and dark.
	await background.fill("#FFFFFF");
	await primary.fill("#1D4ED8");
	await primary.blur();
	await page.getByText("Easy to read on your background.").waitFor();
	await ctx.prepare(page);
	await parkMouse(page);
	await ctx.shot(primary.locator('xpath=ancestor::div[contains(@class,"@container/color")][1]'), {
		name: `color-field-pass-${scheme}`,
		description: `ColorField with a color that is easy to read on a background of one's own, ${scheme}`,
		padding: 12,
	});

	await background.fill("");
	await primary.fill("#0FACED");
	await primary.blur();
	await accent.fill("teal");
	await accent.blur();
	// The save bar's hidden line repeats the error after the field's name.
	await page.getByText(/^Enter a hex color with 3 or 6 digits/).waitFor();
	await ctx.prepare(page);
	await parkMouse(page);
	await ctx.shot(page.locator('[data-slot="card"]').filter({ has: primary }), {
		name: `color-field-states-${scheme}`,
		description: `Colors card: Primary is hard to read on one background and shows the ratio, Accent shows the invalid-hex error, Secondary and Background are empty, ${scheme}`,
	});
}

// ─── ImageUploadField, crop dialog, toast ────────────────────────────────────

async function uploads(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const branding = await admin(ctx, scheme, "/admin/design/branding");
	// Logo and browser tab icon share a card.

	await parkMouse(branding);
	await ctx.shot(card(branding, "Site name and logo"), {
		name: `image-upload-empty-${scheme}`,
		description: `Site name and logo with Logo and Browser tab icon upload controls, ${scheme}`,
	});

	const banner = await admin(ctx, scheme, "/admin/design/banner");
	const replace = banner.getByRole("button", { name: "Replace Banner image" });
	await ctx.shot(banner.locator('[data-slot="form-field"]').filter({ has: replace }).last(), {
		name: `image-upload-banner-${scheme}`,
		description: `Banner ImageUploadField with an uploaded image in its frame and the Replace, Crop and Remove buttons, ${scheme}`,
		padding: 12, // 16 would include the bottom edge of the control above.
	});

	// Choosing a file opens the crop dialog; nothing uploads until Use this crop.
	const profile = await admin(ctx, scheme, "/admin/links/profile");
	const avatarSrc = await profile.getByRole("img", { name: "Photo" }).getAttribute("src");
	if (!avatarSrc) throw new Error("avatar image not found");
	const bytes = await (await profile.request.get(new URL(avatarSrc, ctx.baseUrl).href)).body();
	const input = profile.locator('input[type="file"]').first();
	await input.setInputFiles({ name: "studio-avatar.png", mimeType: "image/png", buffer: bytes });
	const dialog = profile.getByRole("dialog");
	await dialog.waitFor();
	await ctx.prepare(profile, { settleMs: 300 });
	await parkMouse(profile);
	await ctx.shot(dialog, {
		name: `image-crop-dialog-${scheme}`,
		description: `ImageCropDialog for an avatar at its 768px sm:max-w-3xl width: square crop area, zoom slider, rotate, Cancel and Use this crop, ${scheme}`,
	});
	await dialog.getByRole("button", { name: "Cancel" }).click();
	await dialog.waitFor({ state: "hidden" });

	// An error toast that needs no server: this browser refuses to write to the clipboard.
	await profile.evaluate(() => {
		Object.defineProperty(navigator, "clipboard", {
			value: { writeText: () => Promise.reject(new Error("refused")) },
		});
	});
	await profile.getByRole("button", { name: "Share your page" }).click();
	await profile.getByRole("button", { name: "Copy link" }).click();
	const toast = profile.locator("[data-sonner-toast]").first();
	await toast.waitFor();
	await ctx.prepare(profile, { settleMs: 400 });
	await parkMouse(profile);
	await ctx.shot(toast, {
		name: `toast-error-${scheme}`,
		description: `Error toast after a copy the browser refused: red octagon icon, one sentence and a dismiss button, ${scheme}`,
		padding: 8,
	});
}

// ─── Cards and section labels ────────────────────────────────────────────────

async function cards(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const seo = await admin(ctx, scheme, "/admin/design/seo");
	const seoCard = card(seo, "Search result");
	await seoCard.evaluate((el) => el.scrollIntoView({ block: "start" }));
	await seo.evaluate(() => window.scrollBy(0, -40));
	await ctx.prepare(seo);
	await parkMouse(seo);
	// From above the card's top edge down to the first field's hint (the card continues below).
	const cardBox = await seoCard.boundingBox();
	const hintBox = await seo.getByText(/^Shown in the browser tab/).boundingBox();
	if (!cardBox || !hintBox) throw new Error("SEO card not visible");
	await ctx.shot(seo, {
		name: `section-label-${scheme}`,
		description: `SectionCard header (16px muted icon, title, description) with the Title field, ${scheme}`,
		clip: {
			x: Math.floor(cardBox.x - 16),
			y: Math.floor(cardBox.y - 16),
			width: Math.ceil(cardBox.width + 32),
			height: Math.ceil(hintBox.y + hintBox.height + 12 - (cardBox.y - 16)),
		},
	});

	const pub = await open(ctx, { device: "element", scheme });
	await ctx.goto(pub, "/");
	// HeaderBlock: SectionRule (as="div") wraps the real h2 with the dash and running hairline.
	await ctx.shot(
		pub.locator(".ld-header-block", { hasText: "Latest work" }).locator("> div").first(),
		{
			name: `section-rule-public-${scheme}`,
			description: `Public SectionRule: signal dash, h2 and hairline rule ("Latest work" header block), ${scheme}`,
			padding: 12,
		},
	);
}

// ─── PageHeader, SubTabs, settings nav ───────────────────────────────────────

async function headers(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const links = await admin(ctx, scheme, "/admin/links");
	await parkMouse(links);
	await ctx.shot(links, {
		name: `page-header-links-${scheme}`,
		description: `Page → Blocks header: the h1 with its description, the section tabs with Blocks current, and under them Add block beside the filters, ${scheme}`,
		clip: await unionClip(links, [
			links.locator("main header").first(),
			links.getByRole("navigation", { name: "Page sections" }),
			links.locator("main").getByRole("button", { name: "Add block" }),
		]),
	});

	const inbox = await admin(ctx, scheme, "/admin/inbox");
	await parkMouse(inbox);
	await ctx.shot(inbox.locator("main header").first(), {
		name: `page-header-inbox-${scheme}`,
		description: `Inbox DestinationHeader: title, description and one action, the Accept messages switch that saves at once, ${scheme}`,
	});
}

// ─── Sidebar ─────────────────────────────────────────────────────────────────

async function nav(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const page = await admin(ctx, scheme, "/admin/links");
	// Low enough that the account button at the bottom stands near the last item.
	await page.setViewportSize({ width: 1440, height: 560 });
	const header = page.locator('[data-sidebar="header"]').first();
	const footer = page.locator('[data-sidebar="footer"]').first();
	await page.getByRole("link", { name: "Design", exact: true }).first().hover();
	await ctx.prepare(page, { settleMs: 150 });
	await ctx.shot(page, {
		name: `sidebar-${scheme}`,
		description: `Sidebar: brand row, active Page, hovered Design, Inbox unread badge, account button, ${scheme}`,
		clip: await unionClip(page, [header, footer], 0),
	});

	// account menu (dropdown) from the sidebar footer.
	const accountButton = footer.getByRole("button", { name: /account menu$/ });
	await accountButton.click();
	const menu = page.getByRole("menu");
	await menu.waitFor();
	await ctx.prepare(page, { keepFocus: true, settleMs: 150 });
	await parkMouse(page);
	await ctx.shot(page, {
		name: `account-menu-${scheme}`,
		description: `Account DropdownMenu opened from the sidebar footer: identity header and account actions, ${scheme}`,
		clip: await unionClip(page, [accountButton, menu]),
	});
	await page.keyboard.press("Escape");

	// Collapsed icon rail (a per-browser UI preference, not saved data).
	await page.getByRole("button", { name: "Collapse sidebar" }).first().click();
	await page.waitForTimeout(400);
	const inbox = page.getByRole("link", { name: /^Inbox/ }).first();
	await inbox.hover();
	await ctx.prepare(page, { settleMs: 200 });
	await ctx.shot(page, {
		name: `sidebar-collapsed-${scheme}`,
		description: `Collapsed icon rail: active Page and hovered Inbox with labels, ${scheme}`,
		clip: await unionClip(page, [header, footer], 0),
	});
}

// Phone navigation and save bar
async function mobile(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const tabBarFor = (target: Page) => target.getByRole("navigation", { name: "Main navigation" });
	const page = await admin(ctx, scheme, "/admin/links", "phone");
	const bar = tabBarFor(page);
	await ctx.shot(bar, {
		name: `bottom-tab-bar-${scheme}-mobile`,
		description: `Bottom tab bar below 768px: Page active, Design, Inbox and Settings, ${scheme}`,
		padding: 0,
	});

	// A long form, so the sticky save bar rests above the fixed tab bar.
	const branding = await admin(ctx, scheme, "/admin/design/branding", "phone");
	const site = branding.getByLabel("Site name");
	await site.fill("Ellis Studio");
	await site.blur();
	const saveBar = branding.locator("[data-save-surface]");
	await saveBar.waitFor();
	// Rest the bar just under this card description, so nothing half-covered peeks out
	// below it whatever the height of the fields above.
	const anchor = branding.getByText("Show privacy banner", { exact: true });
	await anchor.evaluate((el) => el.scrollIntoView({ block: "center" }));
	const anchorBox = await anchor.boundingBox();
	const barBox = await saveBar.boundingBox();
	const tabBar = tabBarFor(branding);
	const tabBox = await tabBar.boundingBox();
	if (!anchorBox || !barBox || !tabBox) throw new Error("save bar anchor not visible");
	await branding.evaluate((dy) => window.scrollBy(0, dy), anchorBox.y - (barBox.y - 17));
	// A line of text cut by the picture's top edge, the bar's top edge or the 8px gap
	// under the bar looks broken. Scroll on until no line of the form crosses one.
	const nudge = await saveBar.evaluate(
		(bar, edges) => {
			const lines: [number, number][] = [];
			const walker = document.createTreeWalker(bar.closest("main") ?? document.body, 4);
			const range = document.createRange();
			for (let node = walker.nextNode(); node; node = walker.nextNode()) {
				if (!node.textContent?.trim() || bar.contains(node)) continue;
				range.selectNodeContents(node);
				for (const rect of range.getClientRects()) {
					if (rect.width > 4 && rect.height > 4) lines.push([rect.top, rect.bottom]);
				}
			}
			// 1px: a line box is about that much taller than its ink at each end.
			const cut = (top: number, bottom: number, from: number, to: number) =>
				top + 1 < to && bottom - 1 > from;
			for (let dy = 0; dy <= 80; dy++) {
				const tidy = lines.every(([top, bottom]) => {
					const t = top - dy;
					const b = bottom - dy;
					return (
						!cut(t, b, edges.clipTop, edges.clipTop) &&
						!cut(t, b, edges.barTop, edges.barTop) &&
						!cut(t, b, edges.barBottom, edges.tabTop)
					);
				});
				if (tidy) return dy;
			}
			return 0;
		},
		{
			clipTop: Math.max(0, barBox.y - 24),
			barTop: barBox.y,
			barBottom: barBox.y + barBox.height,
			tabTop: tabBox.y,
		},
	);
	await branding.evaluate((dy) => window.scrollBy(0, dy), nudge);
	await ctx.prepare(branding);
	await ctx.shot(branding, {
		name: `sticky-save-bar-${scheme}-mobile`,
		description: `StickySaveBar on a phone: message, Discard and Save on one line, resting 8px above the 56px bottom tab bar, ${scheme}`,
		clip: await unionClip(branding, [saveBar, tabBar], 0).then((clip) => ({
			...clip,
			y: Math.max(0, clip.y - 24),
			height: clip.height + Math.min(24, clip.y),
		})),
	});
}

// ─── StickySaveBar (desktop) + Unsaved pill ──────────────────────────────────

async function save(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const page = await open(ctx, { device: "element", scheme, signedIn: true });
	await withPublishingStatus(page);
	await ctx.goto(page, "/admin/settings/email");
	const from = page.getByLabel("From address");
	await from.fill("studio@example.com");
	await from.blur();
	const bar = page.locator("[data-save-surface]");
	await bar.waitFor();
	await ctx.prepare(page);
	await parkMouse(page);
	await ctx.shot(bar, {
		name: `sticky-save-bar-${scheme}`,
		description: `StickySaveBar while a form is dirty: message, ghost Discard, default Save changes, ${scheme}`,
	});
	await ctx.shot(page, {
		name: `state-pill-unsaved-${scheme}`,
		description: `Publishing status reading "Unsaved changes" while any form is dirty, ${scheme}`,
		clip: await unionClip(page, [publishingStatus(page), viewPage(page)], 12),
	});
}

// ─── Publication pill menu ───────────────────────────────────────────────────

async function pill(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const page = await open(ctx, { device: "element", scheme, signedIn: true });
	await withPublishingStatus(page);
	await ctx.goto(page, "/admin/links");
	const trigger = publishingStatus(page);
	await trigger.click();
	const popover = publishingDialog(page);
	await popover.waitFor();
	await ctx.prepare(page, { keepFocus: true, settleMs: 150 });
	await parkMouse(page);
	await ctx.shot(page, {
		name: `state-pill-menu-${scheme}`,
		description: `StatePill popover: the publishing state as its title, the reason, See drafts link, Check status (outline) and disabled Publish, ${scheme}`,
		clip: await unionClip(page, [trigger, popover]),
	});
	await page.keyboard.press("Escape");
}

// ─── Badges ──────────────────────────────────────────────────────────────────

async function badges(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const wallet = await admin(ctx, scheme, "/admin/settings/wallet");
	await wallet.getByText("Not set up", { exact: true }).waitFor();
	await ctx.shot(card(wallet, "Apple Wallet pass"), {
		name: `badge-wallet-${scheme}`,
		description: `Warning Badge ("Not set up") in the header of the Apple Wallet pass card, ${scheme}`,
		padding: 12,
	});
	// Shown as the page loads it: the strip starts at its first (active) tab.
	const tabs = wallet.getByRole("tablist").first();
	await ctx.shot(tabs, {
		name: `wallet-tabs-${scheme}`,
		description: `Tabs from @linkden/ui styled like SubTabs: icon + label, 2px foreground underline on the active tab, ${scheme}`,
		padding: 12,
	});

	// A message that is already read: opening it never marks anything.
	const inbox = await admin(ctx, scheme, "/admin/inbox");
	// A full-size button covers the row, so its text cannot take the click.
	await inbox.getByRole("button", { name: "Sam Okafor", exact: true }).click();
	const detail = inbox.getByRole("heading", { level: 2, name: "Sam Okafor" });
	await detail.waitFor();
	await ctx.prepare(inbox);
	await parkMouse(inbox);
	await ctx.shot(card(inbox, "Sam Okafor"), {
		name: `inbox-detail-${scheme}`,
		description: `Inbox message detail: sender, Reply, Mark as unread and destructive Delete, then the message, ${scheme}`,
	});
}

// ─── Dialogs ─────────────────────────────────────────────────────────────────

async function dialogs(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const links = await admin(ctx, scheme, "/admin/links");
	await links.getByRole("button", { name: "More actions for Section break" }).click();
	await links.getByRole("menuitem", { name: "Delete" }).click();
	const confirm = links.getByRole("alertdialog");
	await confirm.waitFor();
	await ctx.prepare(links, { keepFocus: true, settleMs: 200 });
	await parkMouse(links);
	await ctx.shot(confirm, {
		name: `confirm-dialog-${scheme}`,
		description: `ConfirmDialog for deleting a block: title, description, Cancel first (initial focus), destructive Delete block, ${scheme}`,
		padding: 24,
	});
	await confirm.getByRole("button", { name: "Cancel" }).click();
	await confirm.waitFor({ state: "hidden" });

	const data = await admin(ctx, scheme, "/admin/settings/data");
	await data.getByRole("button", { name: "Reset LinkDen…" }).click();
	const danger = data.getByRole("alertdialog");
	await danger.waitFor();
	await danger.getByRole("textbox").fill("RES");
	await ctx.prepare(data, { keepFocus: true, settleMs: 200 });
	await parkMouse(data);
	await ctx.shot(danger, {
		name: `danger-confirm-dialog-${scheme}`,
		description: `DangerConfirmDialog: type-to-confirm input with a partial word, destructive action still disabled, ${scheme}`,
		padding: 24,
	});
	await danger.getByRole("button", { name: "Cancel" }).click();
	await danger.waitFor({ state: "hidden" });
}

// ─── QueryError + AdminFooter ────────────────────────────────────────────────

async function feedback(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	const page = await open(ctx, { device: "element", scheme, signedIn: true });
	// Simulated outage of the settings read only (React Query retries, then errors).
	await page.route(/\/trpc\/[^?]*settings\.getAll/, (route) => route.abort());
	await ctx.goto(page, "/admin/settings/email");
	const error = page.getByRole("alert").filter({ hasText: "Couldn't load your email settings" });
	await error.waitFor({ timeout: 45_000 });
	await error.evaluate((el) => el.scrollIntoView({ block: "center" }));
	await ctx.prepare(page);
	await parkMouse(page);
	await ctx.shot(page, {
		clip: await unionClip(
			page,
			[error.locator("svg").first(), error.locator("p").first(), error.getByRole("button")],
			32,
		),
		name: `query-error-${scheme}`,
		description: `QueryError after the settings read failed: destructive icon, message and Try again, ${scheme}`,
	});

	const links = await admin(ctx, scheme, "/admin/links/social");
	await parkMouse(links);
	await ctx.shot(links.locator("footer").last(), {
		name: `admin-footer-${scheme}`,
		description: `AdminFooter: Powered by LinkDen, version and Development tag, ${scheme}`,
		padding: 0,
	});
}

// ─── Dialog, EmptyState, SkeletonRows, link button ───────────────────────────

async function extras(ctx: CaptureContext, scheme: Scheme): Promise<void> {
	// Dialog: Social → "Add Behance" after a try with something that is no username or link.
	const social = await admin(ctx, scheme, "/admin/links/social");
	await social.getByRole("button", { name: /^Add Behance/ }).click();
	const dialog = social.getByRole("dialog");
	await dialog.waitFor();
	await dialog.getByLabel("Username or link").fill("not a user");
	await dialog.getByRole("button", { name: "Add Behance" }).click();
	await dialog.getByText("Enter a username, like ada, or your Behance link.").waitFor();
	await ctx.prepare(social, { settleMs: 200 });
	await parkMouse(social);
	await ctx.shot(dialog, {
		name: `dialog-add-network-${scheme}`,
		description: `Dialog (Social links → Add Behance): title with brand tile, description, Input in its invalid state with the inline error, Cancel and Add Behance, ${scheme}`,
		padding: 24,
	});
	await dialog.getByRole("button", { name: "Cancel" }).click();
	await dialog.waitFor({ state: "hidden" });

	// EmptyState: the Inbox with its list read rewritten to an empty list.
	const empty = await open(ctx, { device: "element", scheme, signedIn: true });
	await overrideTrpc(empty, {
		"forms.list": () => [],
		"forms.count": () => ({ total: 0 }),
		"forms.unreadCount": () => ({ count: 0 }),
	});
	await ctx.goto(empty, "/admin/inbox");
	const emptyCard = empty.locator('[data-slot="card"]', { hasText: "No messages yet" });
	await emptyCard.waitFor();
	await parkMouse(empty);
	await ctx.shot(emptyCard, {
		name: `empty-state-${scheme}`,
		description: `EmptyState in the Inbox ("No messages yet"): Card, tinted icon disc, title and description, ${scheme}`,
	});

	// SkeletonRows: the Inbox while its list read is still in flight.
	const loading = await open(ctx, { device: "element", scheme, signedIn: true });
	let release: () => void = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await loading.route(/\/trpc\/[^?]*forms\.list/, async (route) => {
		await held;
		await route.abort().catch(() => {});
	});
	await loading.goto(`${ctx.baseUrl}/admin/inbox`, {
		waitUntil: "domcontentloaded",
		timeout: 90_000,
	});
	const skeleton = loading.locator('main [aria-busy="true"]').first();
	await skeleton.waitFor();
	await ctx.prepare(loading);
	await parkMouse(loading);
	await ctx.shot(skeleton, {
		name: `skeleton-rows-${scheme}`,
		description: `SkeletonRows (count 4, h-14) while the Inbox list loads: role="status", aria-busy, ${scheme}`,
	});
	release();

	// Link variant: the login page's forgot-password view. Email is not configured
	// on this stack, so it shows the "Email isn't set up" status card.
	const login = await open(ctx, { device: "element", scheme });
	await ctx.goto(login, "/admin/login");
	await login.getByRole("button", { name: "Forgot password?" }).click();
	const title = login.getByRole("heading", { name: "Email isn't set up" });
	await login.getByRole("button", { name: "Back to sign-in" }).waitFor();
	await ctx.prepare(login);
	await parkMouse(login);
	await ctx.shot(login.locator("main.rounded-xl").filter({ has: title }), {
		name: `button-link-${scheme}`,
		description: `Login "Email isn't set up" status card ending in a full-width link-variant Button ("Back to sign-in"), ${scheme}`,
	});
}

const RUNNERS: Record<Section, (ctx: CaptureContext, scheme: Scheme) => Promise<void>> = {
	buttons,
	fields,
	color,
	uploads,
	cards,
	headers,
	nav,
	mobile,
	save,
	pill,
	badges,
	dialogs,
	feedback,
	extras,
};

export async function capture(ctx: CaptureContext): Promise<void> {
	for (const section of SECTIONS) {
		if (!wanted(section)) continue;
		for (const scheme of SCHEMES) {
			console.log(`  · ${section} (${scheme})`);
			await RUNNERS[section](ctx, scheme);
			// Each section is independent; retire its pages before the next one.
			await Promise.all(ctx.browser.contexts().map((context) => context.close()));
		}
	}
}
