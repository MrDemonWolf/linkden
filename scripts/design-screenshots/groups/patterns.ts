// ─── Patterns group ──────────────────────────────────────────────────────────
// Captures for apps/docs/content/docs/design-system/patterns.mdx: the admin page
// structure, the preview rail and sheet, the unsaved → save bar → discard flow,
// the block editor, a settings form, the Inbox, empty states, the setup wizard,
// login, public layouts and the Wallet preview.
//
// Read-only: every page here aborts non-GET requests to /trpc and /api, so a
// stray click can never save, apply, delete or mark a message read. Edits are
// typed and then abandoned with the context.
//
// A few states cannot exist on the seeded stack without saving (an empty block
// list, an empty Inbox, a first-run wizard while an admin exists, a two-factor
// prompt with 2FA off). Those captures rewrite GET responses in the browser
// only (`overrideTrpc`) or answer one auth POST locally (`mockTwoFactor`,
// `mockSignUp`), so the real components render the state while the database
// never changes.
//
// PATTERNS_ONLY=shell,preview,… limits a run to some sections (see SECTIONS).

import type { Locator, Page } from "@playwright/test";
import {
	type CaptureContext,
	type ContextOptions,
	env,
	openPage,
	type Scheme,
	signIn,
} from "../lib";
import {
	fitEditorPage,
	hideDevLogin,
	overrideTrpc,
	publishingDialog,
	publishingStatus,
	scrollClearOfBar,
	withPublishingStatus,
} from "./_shared";

const SECTIONS = [
	"shell",
	"preview",
	"save",
	"editor",
	"settings",
	"inbox",
	"empty",
	"setup",
	"login",
	"public",
	"wallet",
] as const;
type Section = (typeof SECTIONS)[number];

function wanted(section: Section): boolean {
	const only = env("PATTERNS_ONLY");
	if (!only) return true;
	return only.split(",").includes(section);
}

const open = (ctx: CaptureContext, options: ContextOptions): Promise<Page> =>
	openPage(ctx, options);

/**
 * Fail one tRPC query in the browser with an INTERNAL_SERVER_ERROR item (other
 * queries in the same batch keep their real data), to show an error state.
 */
async function failTrpc(page: Page, failing: string): Promise<void> {
	await page.route(/\/trpc\//, async (route) => {
		const request = route.request();
		if (request.method() !== "GET") return route.fallback();
		const url = new URL(request.url());
		const paths = decodeURIComponent(url.pathname.replace(/^.*\/trpc\//, "")).split(",");
		if (!paths.includes(failing)) return route.fallback();
		const response = await route.fetch();
		const body: unknown = await response.json();
		const batch = url.searchParams.has("batch");
		const items = (batch ? body : [body]) as unknown[];
		paths.forEach((path, i) => {
			if (path !== failing) return;
			items[i] = {
				error: {
					message: "Internal server error",
					code: -32603,
					data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500, path },
				},
			};
		});
		await route.fulfill({ response, json: batch ? items : items[0] });
	});
}

/**
 * Answer password sign-in with Better Auth's `twoFactorRedirect`, locally: the
 * request never reaches the server, so no account or 2FA setting changes.
 */
async function mockTwoFactor(page: Page): Promise<void> {
	await page.route(/\/api\/auth\/sign-in\/email/, (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ twoFactorRedirect: true }),
		}),
	);
}

/** Park the pointer where it hovers nothing, so no row or card shows a hover state. */
async function parkPointer(page: Page): Promise<void> {
	const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
	await page.mouse.move(viewport.width - 2, viewport.height - 2);
}

const SCHEMES: readonly Scheme[] = ["light", "dark"];

/** The shell-owned preview rail (≥lg). */
const rail = (page: Page): Locator => page.getByRole("complementary", { name: "Preview" });

/** Bottom edge of the sticky 64px top bar, in viewport pixels. */
async function topBarBottom(page: Page): Promise<number> {
	return page.evaluate(
		() => document.querySelector("header.sticky")?.getBoundingClientRect().bottom ?? 0,
	);
}

/** Crop the preview rail without the sticky top bar above it. */
async function shotRail(
	ctx: CaptureContext,
	page: Page,
	name: string,
	description: string,
): Promise<void> {
	const box = await rail(page).boundingBox();
	if (!box) throw new Error(`${name}: preview rail is not visible`);
	const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
	const pad = 16;
	const x = Math.max(0, Math.floor(box.x - pad));
	const y = Math.max(Math.ceil(await topBarBottom(page)), Math.floor(box.y - pad));
	const right = Math.min(viewport.width, Math.ceil(box.x + box.width + pad));
	// 7px: the line of the page footer is 8px below the column.
	const bottom = Math.min(viewport.height, Math.ceil(box.y + box.height + 7));
	await ctx.shot(page, { name, description, clip: { x, y, width: right - x, height: bottom - y } });
}

/** Crop the smallest box around several elements (viewport coordinates, padded). */
async function shotUnion(
	ctx: CaptureContext,
	page: Page,
	targets: Locator[],
	name: string,
	description: string,
	pad = 16,
): Promise<void> {
	const boxes = [];
	for (const target of targets) {
		const box = await target.boundingBox();
		if (!box) throw new Error(`${name}: a target is not visible`);
		boxes.push(box);
	}
	const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
	const floor = Math.ceil(await topBarBottom(page));
	const x = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.x)) - pad));
	const y = Math.max(floor, Math.floor(Math.min(...boxes.map((b) => b.y)) - pad));
	const right = Math.min(
		viewport.width,
		Math.ceil(Math.max(...boxes.map((b) => b.x + b.width)) + pad),
	);
	const bottom = Math.min(
		viewport.height,
		Math.ceil(Math.max(...boxes.map((b) => b.y + b.height)) + pad),
	);
	await ctx.shot(page, { name, description, clip: { x, y, width: right - x, height: bottom - y } });
}

/** Wait until the preview viewport finished loading the public page. */
async function previewReady(page: Page): Promise<void> {
	await page
		.getByRole("img", { name: "Picture of your page" })
		.first()
		.waitFor({ state: "visible", timeout: 30_000 });
	await page.waitForTimeout(400);
}

// ─── Admin page structure ────────────────────────────────────────────────────

async function shell(ctx: CaptureContext): Promise<void> {
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "desktop", scheme, signedIn: true });
		await ctx.goto(page, "/admin/links");
		await previewReady(page);
		await parkPointer(page);
		await ctx.shot(page, {
			name: `admin-shell-${scheme}`,
			description: `Page destination (/admin/links) at 1440px: sidebar, top bar, PageHeader, SubTabs, block list and preview rail (${scheme})`,
		});
	}

	// Sidebar collapsed to its icon rail (Cmd/Ctrl+B), preview rail kept.
	{
		const page = await open(ctx, { device: "desktop", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/design");
		await previewReady(page);
		await page.getByRole("button", { name: "Collapse sidebar" }).first().click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 400 });
		await ctx.shot(page, {
			name: "admin-shell-sidebar-collapsed-light",
			description: "Design → Theme with the sidebar collapsed to its icon rail",
		});
	}

	// Top bar and page header crops (2x).
	{
		// 1100px wide, so the bar crop stays legible at docs width.
		const page = await open(ctx, {
			device: "element",
			scheme: "light",
			signedIn: true,
			viewport: { width: 1100, height: 800 },
		});
		// Design → Sharing: the breadcrumb maps the "seo" path segment to "Sharing".
		await ctx.goto(page, "/admin/design/seo");
		await page.getByRole("radio", { name: "Sharing" }).waitFor();
		await parkPointer(page);
		await ctx.shot(page.locator("header.sticky").first(), {
			name: "top-bar-light",
			description:
				"64px top bar on Design → Sharing: breadcrumb Design › Sharing, Share, View page",
			padding: 0,
		});
		await ctx.goto(page, "/admin/design/branding");
		await previewReady(page);
		await parkPointer(page);
		await shotUnion(
			ctx,
			page,
			[
				page.locator("main header").first(),
				page.getByRole("navigation", { name: "Design sections" }),
			],
			"page-header-subtabs-light",
			"PageHeader h1 above the path-segment SubTabs strip on Design → Branding",
		);
	}

	// Phone: top bar + bottom tab bar.
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "phone", scheme, signedIn: true });
		await ctx.goto(page, "/admin/links");
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(page, {
			name: `admin-shell-mobile-${scheme}`,
			description: `Page on a 390px phone: compact top bar, page content and the 56px bottom tab bar (${scheme})`,
		});
	}
}

// ─── Preview rail and sheet ──────────────────────────────────────────────────

async function preview(ctx: CaptureContext): Promise<void> {
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "element", scheme, signedIn: true });
		await ctx.goto(page, "/admin/links/profile");
		await previewReady(page);
		await parkPointer(page);
		await shotRail(
			ctx,
			page,
			`preview-rail-${scheme}`,
			`Expanded preview rail: header row, mode toggle, status line and the 390px viewport (${scheme})`,
		);
	}

	// Collapsed rail (localStorage admin.preview.collapsed, per context only).
	{
		const page = await open(ctx, { device: "desktop", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/links/profile");
		await previewReady(page);
		await page.getByRole("button", { name: "Hide preview" }).click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 400 });
		await fitEditorPage(page);
		await ctx.shot(page, {
			name: "preview-rail-collapsed-light",
			description: "Profile with the preview rail collapsed to its 40px Show preview button",
		});
	}

	// SEO: the rail's alternate view (Sharing).
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "element", scheme, signedIn: true });
		await ctx.goto(page, "/admin/design/seo");
		await page.getByRole("radio", { name: "Sharing" }).waitFor();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 1500 });
		// The stack's own address is localhost; an owner sees their domain in both cards.
		await rail(page)
			.locator('p[dir="ltr"]')
			.evaluateAll((lines) => {
				for (const line of lines) line.textContent = "example.com";
			});
		await shotRail(
			ctx,
			page,
			`preview-rail-social-card-${scheme}`,
			`Sharing preview: the rail header toggles between Page and Sharing (${scheme})`,
		);
	}

	// Phone: header Preview action → full-height sheet.
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "phone", scheme, signedIn: true });
		await ctx.goto(page, "/admin/links");
		await page.getByRole("button", { name: "Show preview" }).click();
		await previewReady(page);
		await ctx.prepare(page, { settleMs: 500 });
		await ctx.shot(page, {
			name: `mobile-preview-sheet-${scheme}`,
			description: `MobilePreviewSheet below 1024px: Preview title, preview color mode and Close above the fitted page (${scheme})`,
		});
	}
}

// ─── Unsaved edit → save bar → discard ───────────────────────────────────────

async function chooseLayout(page: Page, label: "Stacked" | "Side by side"): Promise<void> {
	await page.getByRole("radio", { name: new RegExp(`^${label}`) }).click();
}

async function save(ctx: CaptureContext): Promise<void> {
	// Picking a preset is an unsaved edit that the preview shows at once.
	const preset = "Forest";
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "desktop", scheme, signedIn: true });
		await withPublishingStatus(page);
		await ctx.goto(page, "/admin/design");
		await previewReady(page);
		await page.getByRole("radio", { name: preset, exact: true }).click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 800 });
		await ctx.shot(page, {
			name: `unsaved-save-bar-${scheme}`,
			description: `Design → Theme after picking ${preset} without saving: Unsaved changes pill, recolored preview, sticky save bar (${scheme})`,
		});
	}
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		await withPublishingStatus(page);
		await ctx.goto(page, "/admin/design");
		await previewReady(page);
		const pill = publishingStatus(page);
		await page.getByRole("radio", { name: preset, exact: true }).click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 500 });
		// With the whole page in view the bar rests under the last card, not over one.
		await fitEditorPage(page);
		await ctx.shot(page.locator("[data-save-surface]"), {
			name: "save-bar-light",
			description: "StickySaveBar: message, Discard and Save changes",
		});
		await page.setViewportSize({ width: 1440, height: 900 });
		await ctx.shot(pill, {
			name: "state-pill-unsaved-light",
			description: "StatePill reading Unsaved changes while any form is dirty",
			padding: 6,
		});
		// Discard returns the form to its saved baseline, so the popover shows the publishing state.
		await page.getByRole("button", { name: "Discard", exact: true }).click();
		// A page without a preview, in a window so wide that the popover stands beside the column.
		await page.setViewportSize({ width: 1600, height: 900 });
		await ctx.goto(page, "/admin/settings/integrations");
		await pill.click();
		await parkPointer(page);
		await ctx.prepare(page, { keepFocus: true, settleMs: 600 });
		await ctx.shot(publishingDialog(page), {
			name: "state-pill-popover-light",
			description:
				"StatePill popover titled with the publishing state (Publishing not set up), with the reason, See drafts, Check status and Publish",
			padding: 6,
		});
	}

	// Phone: the save bar sits above the bottom tab bar.
	{
		const page = await open(ctx, { device: "phone", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/design");
		await chooseLayout(page, "Stacked");
		await ctx.prepare(page, { settleMs: 400 });
		await scrollClearOfBar(
			page,
			page.locator("[data-save-surface]"),
			page.getByRole("navigation", { name: "Main navigation" }),
		);
		await ctx.shot(page, {
			name: "save-bar-mobile-light",
			description:
				"Design → Theme on a phone after an unsaved layout change: save bar above the tab bar",
		});
	}
}

// ─── Block editor ────────────────────────────────────────────────────────────

async function editor(ctx: CaptureContext): Promise<void> {
	const block = "Book a design review";
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "desktop", scheme, signedIn: true });
		await ctx.goto(page, "/admin/links");
		await previewReady(page);
		await page.getByRole("button", { name: `Edit ${block}` }).click();
		await page.getByRole("heading", { name: "Edit link" }).waitFor();
		await page.locator("#edit-title").fill("Book a 30-minute design review");
		await parkPointer(page);
		// The panel focuses Title on its own shortly after it opens; blurring here
		// would race with that, so show the focused field in every run.
		await ctx.prepare(page, { keepFocus: true, settleMs: 600 });
		await page.locator("#edit-title").focus();
		await ctx.shot(page, {
			name: `block-editor-xl-${scheme}`,
			description: `Block editor at 1440px: it takes the place of the list in the work column, with an unsaved title and its Save changes footer; the preview stays beside it (${scheme})`,
		});
	}

	// 1024–1279px: the same two columns, with a narrower preview.
	{
		const page = await open(ctx, {
			device: "desktop",
			scheme: "light",
			signedIn: true,
			viewport: { width: 1200, height: 900 },
		});
		await ctx.goto(page, "/admin/links");
		await page.getByRole("button", { name: `Edit ${block}` }).click();
		await page.getByRole("heading", { name: "Edit link" }).waitFor();
		await parkPointer(page);
		await ctx.prepare(page, { keepFocus: true, settleMs: 500 });
		await page.locator("#edit-title").focus();
		await ctx.shot(page, {
			name: "block-editor-lg-light",
			description:
				"Block editor at 1200px: in the work column, with the narrower preview beside it",
		});
	}

	// Phone: the editor opens in a tall sheet.
	{
		const page = await open(ctx, { device: "phone", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/links");
		await page.getByRole("button", { name: `Edit ${block}` }).click();
		await page.getByRole("heading", { name: "Edit link" }).waitFor();
		await ctx.prepare(page, { settleMs: 600 });
		await ctx.shot(page, {
			name: "block-editor-mobile-light",
			description:
				"Block editor below 1024px: a tall sheet over the block list with one header row (Edit link, Preview, Close) and the save footer at the bottom",
		});
	}

	// Block list filters: Drafts is a client-side view; adding drafts stays separate.
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/links");
		await page.getByRole("button", { name: /^Drafts/ }).click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 300 });
		await shotUnion(
			ctx,
			page,
			[
				page.getByRole("toolbar", { name: "Filter blocks" }),
				page.getByRole("list", { name: "Page blocks" }),
			],
			"block-filters-drafts-light",
			"Drafts filter with Add 1 draft to page and one draft row",
		);
		await page.getByRole("button", { name: /^Hidden/ }).click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 300 });
		await shotUnion(
			ctx,
			page,
			[
				page.getByRole("toolbar", { name: "Filter blocks" }),
				page.getByRole("list", { name: "Page blocks" }),
			],
			"block-filters-hidden-light",
			"Hidden filter with the Add block button at the left end of its row, above the disabled block row with a muted title and its switch off",
		);
	}

	// Add block: the flat type picker between the button and the list (opening it saves nothing).
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/links");
		await page.getByRole("button", { name: "Add block" }).click();
		const grid = page.getByRole("group", { name: "Add a block" });
		// Bring the control to just under the sticky top bar, so the grid fits below it.
		const barBottom = await topBarBottom(page);
		await grid.evaluate(
			(button, top) => window.scrollBy(0, button.getBoundingClientRect().top - top),
			barBottom + 24,
		);
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 300 });

		await shotUnion(
			ctx,
			page,
			[grid],
			"add-block-picker-light",
			"Add block opened: Add a block picker with Close and the block types",
		);
	}
}

// ─── Settings form ───────────────────────────────────────────────────────────

async function settings(ctx: CaptureContext): Promise<void> {
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "desktop", scheme, signedIn: true });
		await ctx.goto(page, "/admin/settings/email");
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 400 });
		await fitEditorPage(page);
		await ctx.shot(page, {
			name: `settings-form-${scheme}`,
			description: `Settings → Email at 1440px: section tabs, form cards, no preview rail (${scheme})`,
		});
	}
	{
		const page = await open(ctx, { device: "phone", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/settings/email");
		await ctx.prepare(page, { settleMs: 400 });
		await ctx.shot(page, {
			name: "settings-form-mobile-light",
			description: "Settings → Email on a phone: section tabs above the form",
		});
	}
	// Invalid edit: email delivery without an API key or sender. A form with an error sends nothing.
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		// Tall enough for the bar to rest below the card.
		await page.setViewportSize({ width: 1440, height: 1300 });
		await ctx.goto(page, "/admin/settings/email");
		await page.getByRole("radio", { name: "Email only" }).click();
		const bar = page.locator("[data-save-surface]");
		await bar.getByRole("button", { name: "Save changes" }).click();
		await bar.getByText("1 field needs fixing").filter({ visible: true }).first().waitFor();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 400 });
		const card = page.locator('[data-slot="card"]').filter({
			has: page.getByRole("heading", { name: "New messages" }),
		});
		await shotUnion(
			ctx,
			page,
			[card, bar],
			"settings-invalid-light",
			"Settings → Email with Email only and no key: field error and a save bar that says 1 field needs fixing",
		);
	}
}

// ─── Inbox ───────────────────────────────────────────────────────────────────

/**
 * Only an already-read message is opened: opening an unread one marks it read. A
 * full-size button covers each row, so the row's text cannot take the click.
 */
const openReadMessage = (page: Page): Promise<void> =>
	page.getByRole("button", { name: "Sam Okafor", exact: true }).click();

async function inbox(ctx: CaptureContext): Promise<void> {
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "desktop", scheme, signedIn: true });
		await ctx.goto(page, "/admin/inbox");
		await openReadMessage(page);
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 500 });
		await ctx.shot(page, {
			name: `inbox-split-${scheme}`,
			description: `Inbox list and detail at 1440px with a read message open (${scheme})`,
		});
	}
	{
		const page = await open(ctx, { device: "desktop", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/inbox");
		await page.getByRole("button", { name: "Select messages" }).click();
		const boxes = page.getByRole("region", { name: "Message list" }).getByRole("checkbox");
		await boxes.nth(2).check();
		await boxes.nth(3).check();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(page, {
			name: "inbox-select-mode-light",
			description:
				"Inbox select mode: bulk bar with a Select all shown checkbox, count, Mark as read, Mark as unread, Delete and Done",
		});
	}
	{
		const page = await open(ctx, { device: "phone", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/inbox");
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(page, {
			name: "inbox-mobile-light",
			description: "Inbox list on a phone",
		});
		await openReadMessage(page);
		await ctx.prepare(page, { settleMs: 600 });
		await ctx.shot(page, {
			name: "inbox-detail-mobile-light",
			description: "Inbox message in place of the list below 1024px, with Back to Inbox",
		});
	}
}

// ─── Empty states (browser-side response overrides) ──────────────────────────

async function empty(ctx: CaptureContext): Promise<void> {
	// No blocks at all: the list's EmptyState and the preview's sample blocks.
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "desktop", scheme, signedIn: true });
		await overrideTrpc(page, {
			"blocks.list": () => [],
			"blocks.hasDraft": () => ({ hasDraft: false }),
		});
		await ctx.goto(page, "/admin/links");
		await page.getByText("Add your first link", { exact: true }).waitFor();
		await previewReady(page);
		await fitEditorPage(page);
		await parkPointer(page);
		await ctx.shot(page, {
			name: `links-empty-${scheme}`,
			description: `Page → Blocks with no blocks: Add your first link picker and Example links in the preview (${scheme})`,
		});
	}

	// Saved blocks that are all hidden: an honest empty preview, never samples.
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		await overrideTrpc(page, {
			"blocks.list": (data) =>
				Array.isArray(data) ? data.map((b) => ({ ...(b as object), isEnabled: false })) : data,
		});
		await ctx.goto(page, "/admin/links");
		await page.getByText("All your blocks are hidden.").waitFor();
		await previewReady(page);
		await parkPointer(page);
		await shotRail(
			ctx,
			page,
			"preview-no-visible-blocks-light",
			"Every saved block hidden: the preview says All your blocks are hidden.",
		);
	}

	// A failed first load: Load error with Try again instead of a permanent skeleton.
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		await failTrpc(page, "settings.getAll");
		await ctx.goto(page, "/admin/settings/email");
		const alert = page.getByRole("alert").filter({ hasText: "Couldn't load your email settings" });
		await alert.waitFor({ timeout: 45_000 });
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 300 });
		await shotUnion(
			ctx,
			page,
			[
				page.locator("main header").first(),
				page.getByRole("navigation", { name: "Settings sections" }).last(),
				alert,
			],
			"settings-query-error-light",
			"Settings → Email when settings.getAll fails: Load error with Try again in place of the form",
		);
	}

	// Inbox with no messages.
	{
		const page = await open(ctx, { device: "desktop", scheme: "light", signedIn: true });
		await overrideTrpc(page, {
			"forms.list": () => [],
			"forms.count": () => ({ total: 0 }),
			"forms.unreadCount": () => ({ count: 0 }),
		});
		await ctx.goto(page, "/admin/inbox");
		await page.getByText("No messages yet", { exact: true }).waitFor();
		await parkPointer(page);
		await ctx.shot(page, {
			name: "inbox-empty-light",
			description: "Inbox with no messages: the shared EmptyState card under the header controls",
		});
	}
}

// ─── Setup wizard (browser-side hasUsers override) ───────────────────────────

const SETUP_PROGRESS_KEY = "linkden_setup_progress";

/** The card of a sign-in or setup screen (AuthFrame), which is the page's `main`. */
const authCard = (page: Page): Locator => page.locator("main.rounded-xl");

/** Crop a wizard step: the card and the theme control under it. */
const shotWizard = (ctx: CaptureContext, page: Page, name: string, description: string) =>
	ctx.shot(authCard(page).locator(".."), { name, description });

/**
 * Answer the wizard's account creation locally: the request never reaches the
 * server, so no user is created.
 */
async function mockSignUp(page: Page): Promise<void> {
	const now = new Date().toISOString();
	await page.route(/\/api\/auth\/sign-up\/email/, (route) =>
		route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				token: null,
				user: {
					id: "setup-capture",
					name: "Rowan Ellis",
					email: "rowan@example.com",
					emailVerified: false,
					image: null,
					createdAt: now,
					updatedAt: now,
				},
			}),
		}),
	);
}

/** The heading each wizard step opens on. */
const WIZARD_HEADINGS = {
	2: "What should your page say?",
	3: "Pick a look",
	4: /^Your page is (ready|saved)/,
} as const;

/**
 * Open the wizard on `step`. It always starts at step 1 (only typed fields are
 * restored from localStorage), so later steps are reached by submitting the
 * account form against `mockSignUp` and then skipping, which saves nothing.
 */
async function openWizard(
	ctx: CaptureContext,
	options: ContextOptions,
	step: 1 | 2 | 3 | 4 = 1,
	progress?: Record<string, unknown>,
): Promise<Page> {
	const page = await open(ctx, options);
	await overrideTrpc(page, { "public.hasUsers": () => ({ hasUsers: false }) });
	await mockSignUp(page);
	if (progress) {
		await page.addInitScript(
			({ key, value }) => {
				try {
					localStorage.setItem(key, value);
				} catch {
					/* opaque origin */
				}
			},
			{ key: SETUP_PROGRESS_KEY, value: JSON.stringify(progress) },
		);
	}
	await ctx.goto(page, "/admin/setup");
	await page.getByRole("heading", { name: "Create your account" }).waitFor({
		timeout: 30_000,
	});
	if (step > 1) {
		await page.getByLabel("Name").fill("Rowan Ellis");
		await page.getByLabel("Email").fill("rowan@example.com");
		await page.locator("#setup-password").fill("not-a-real-password");
		// The later steps read the saved page as its owner. The account made here is not real.
		await signIn(page.context());
		await page.getByRole("button", { name: "Create account" }).click();
		await page.getByRole("heading", { name: WIZARD_HEADINGS[2] }).waitFor();
	}
	for (const next of [3, 4] as const) {
		if (step < next) break;
		await page.getByRole("button", { name: "Skip for now" }).click();
		await page.getByRole("heading", { name: WIZARD_HEADINGS[next] }).waitFor();
	}
	await parkPointer(page);
	await ctx.prepare(page, { settleMs: 300 });
	return page;
}

async function setup(ctx: CaptureContext): Promise<void> {
	const profile = {
		bio: "Product designer and illustrator. I make calm interfaces, field guides and the occasional zine.",
		themePreset: "default",
	};
	{
		// Light only, as the steps after it: the guide shows the flow in one scheme.
		const page = await openWizard(ctx, { device: "element", scheme: "light" });
		await shotWizard(
			ctx,
			page,
			"setup-account-light",
			"Setup step 1 of 3: the Create your account card with the theme control under it (light)",
		);
	}
	{
		const page = await openWizard(ctx, { device: "element", scheme: "light" }, 2, profile);
		await shotWizard(
			ctx,
			page,
			"setup-profile-light",
			"Setup step 2 of 3: What should your page say?, with Skip for now and no Back",
		);
	}
	{
		const page = await openWizard(ctx, { device: "element", scheme: "light" }, 3);
		await previewReady(page);
		await shotWizard(
			ctx,
			page,
			"setup-theme-light",
			"Setup step 3 of 3: Pick a look, with Back, Skip for now and Finish setup",
		);
	}
	{
		const page = await openWizard(ctx, { device: "element", scheme: "light" }, 4, profile);
		await shotWizard(
			ctx,
			page,
			"setup-launch-light",
			"Setup, the finish screen: the page's address, View page and Add more links, without the step line",
		);
	}
	{
		const page = await openWizard(ctx, { device: "phone", scheme: "light" });
		await ctx.shot(page, {
			name: "setup-account-mobile-light",
			fullPage: true,
			description:
				"Setup step 1 on a 390px phone: the account card at full width less its margins, with the theme control under it",
		});
	}
}

// ─── Login ───────────────────────────────────────────────────────────────────

async function login(ctx: CaptureContext): Promise<void> {
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "desktop", scheme });
		await ctx.goto(page, "/admin/login");
		await page.getByLabel("Email").waitFor();
		await hideDevLogin(page);
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(page, {
			name: `login-${scheme}`,
			description: `Login at 1440px: compact centered card with site branding (${scheme})`,
		});
	}
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "phone", scheme });
		await ctx.goto(page, "/admin/login");
		await page.getByLabel("Email").waitFor();
		await hideDevLogin(page);
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(page, {
			name: `login-mobile-${scheme}`,
			description: `Login on a phone (${scheme})`,
		});
	}
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "element", scheme });
		await ctx.goto(page, "/admin/login");
		await page.getByRole("button", { name: "Forgot password?" }).click();
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(authCard(page), {
			name: `login-forgot-${scheme}`,
			description: `Forgot password without email configured: Email isn't set up card (${scheme})`,
		});
	}
	// Two-factor step: the sign-in POST is answered locally with twoFactorRedirect.
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "element", scheme });
		await mockTwoFactor(page);
		await ctx.goto(page, "/admin/login");
		await page.getByLabel("Email").fill("rowan@example.com");
		await page.locator("#password").fill("not-a-real-password");
		await page.getByRole("button", { name: "Sign in", exact: true }).click();
		await page.getByRole("heading", { name: "Enter your code" }).waitFor();
		// The click left the pointer over the card, where a button could show its hover look.
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(authCard(page), {
			name: `login-two-factor-${scheme}`,
			description: `Enter your code after a password sign-in: code field, 30-day trust, backup-code switch (${scheme})`,
		});
	}
}

// ─── Public layouts ──────────────────────────────────────────────────────────

async function publicLayouts(ctx: CaptureContext): Promise<void> {
	// The split page at 1440px and on a 390px phone are the overview group's
	// public-split-* and public-profile-mobile-* captures; patterns.mdx imports
	// those instead of keeping identical copies here.
	// Below the 896px container threshold a desktop window stacks too.
	for (const scheme of SCHEMES) {
		const page = await open(ctx, {
			device: "desktop",
			scheme,
			viewport: { width: 860, height: 900 },
		});
		await ctx.goto(page, "/");
		await ctx.prepare(page, { settleMs: 800 });
		await ctx.shot(page, {
			name: `public-narrow-860-${scheme}`,
			description: `Split page in an 860px window: under the 896px container threshold it stacks (${scheme})`,
		});
	}
}

// ─── Wallet preview ──────────────────────────────────────────────────────────

async function wallet(ctx: CaptureContext): Promise<void> {
	for (const scheme of SCHEMES) {
		const page = await open(ctx, {
			device: "desktop",
			scheme,
			signedIn: true,
			// Ends between two groups of pass fields.
			viewport: { width: 1440, height: 930 },
		});
		await ctx.goto(page, "/admin/settings/wallet");
		await rail(page)
			.getByRole("group", { name: "Wallet pass preview" })
			.waitFor({ timeout: 30_000 });
		await ctx.prepare(page, { settleMs: 800 });
		// After prepare, so late content can't move it.
		await page
			.locator('[data-slot="card"]')
			.filter({ has: page.getByRole("heading", { name: "Pass design", exact: true }) })
			.evaluate((el) => el.scrollIntoView({ block: "start" }));
		await page.waitForTimeout(300);
		await parkPointer(page);
		await ctx.shot(page, {
			name: `wallet-settings-${scheme}`,
			description: `Settings → Wallet pass, scrolled to Pass design: pass editor beside the 425px wide preview rail (${scheme})`,
		});
	}
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/settings/wallet");
		const card = rail(page).locator(".rounded-\\[20px\\]").first();
		await card.waitFor({ timeout: 30_000 });
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 800 });
		await ctx.shot(card, {
			name: "wallet-pass-card",
			description:
				"WalletPassPreview card: logo chip, header field, name and thumbnail, secondary fields, QR",
			padding: 12,
		});
		// Focus inside a field section outlines the matching zone on the card.
		await page.getByRole("group", { name: "Second row fields" }).locator("input").first().focus();
		await ctx.prepare(page, { keepFocus: true, settleMs: 300 });
		await ctx.shot(card, {
			name: "wallet-zone-highlight",
			description:
				"Focus in the Second row fields editor outlines the secondary row on the pass card, inside the card edges",
			padding: 12,
		});
	}
}

const RUNNERS: Record<Section, (ctx: CaptureContext) => Promise<void>> = {
	shell,
	preview,
	save,
	editor,
	settings,
	inbox,
	empty,
	setup,
	login,
	public: publicLayouts,
	wallet,
};

export async function capture(ctx: CaptureContext): Promise<void> {
	for (const section of SECTIONS) {
		if (!wanted(section)) continue;
		await RUNNERS[section](ctx);
		await Promise.all(ctx.browser.contexts().map((context) => context.close()));
	}
}
