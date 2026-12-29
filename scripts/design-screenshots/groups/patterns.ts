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
import { type CaptureContext, type ContextOptions, env, openPage, type Scheme } from "../lib";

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

type Override = (data: unknown) => unknown;

/**
 * Rewrite the data of some tRPC queries in the browser (GET only; batched or
 * not). Registered after `readOnly`, so it runs first and hands every other
 * request back to it.
 */
async function overrideTrpc(page: Page, overrides: Record<string, Override>): Promise<void> {
	await page.route(/\/trpc\//, async (route) => {
		const request = route.request();
		if (request.method() !== "GET") return route.fallback();
		const url = new URL(request.url());
		const paths = decodeURIComponent(url.pathname.replace(/^.*\/trpc\//, "")).split(",");
		if (!paths.some((path) => path in overrides)) return route.fallback();
		const response = await route.fetch();
		const body: unknown = await response.json();
		const batch = url.searchParams.has("batch");
		const items = (batch ? body : [body]) as Array<{ result?: { data: unknown } } | undefined>;
		paths.forEach((path, i) => {
			const fn = overrides[path];
			const item = items[i];
			if (fn && item?.result) items[i] = { result: { data: fn(item.result.data) } };
		});
		await route.fulfill({ response, json: batch ? items : items[0] });
	});
}

// Direct mode has no status button. Show the unconfigured static state in this browser only.
export async function withPublishingStatus(page: Page): Promise<void> {
	await overrideTrpc(page, {
		"publication.status": (data) =>
			data && typeof data === "object" && "mode" in data && data.mode === "direct"
				? {
						...data,
						mode: "static",
						available: false,
						unavailableReason: "Publishing isn't set up on this server. See the hosting guide.",
					}
				: data,
	});
}

export const publishingDialog = (page: Page): Locator =>
	page.getByRole("dialog").filter({ has: page.getByRole("button", { name: /^Publish(ing…)?$/ }) });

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
	const bottom = Math.min(viewport.height, Math.ceil(box.y + box.height + pad));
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
		.getByRole("img", { name: "Page preview" })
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
				"64px top bar on Design → Sharing: sidebar trigger, breadcrumb Design › Sharing, StatePill, Share your page, View page",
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

	// Phone: top bar + bottom tab bar, and the account menu.
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "phone", scheme, signedIn: true });
		await ctx.goto(page, "/admin/links");
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(page, {
			name: `admin-shell-mobile-${scheme}`,
			description: `Page on a 390px phone: compact top bar, page content and the 56px bottom tab bar (${scheme})`,
		});
	}
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "phone", scheme, signedIn: true });
		await ctx.goto(page, "/admin/links");
		await page.getByRole("button", { name: "account menu" }).click();
		await ctx.prepare(page, { keepFocus: true, settleMs: 300 });
		await ctx.shot(page, {
			name: `bottom-nav-more-mobile-${scheme}`,
			description: `Bottom tab bar with the account menu open (${scheme})`,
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
		const pill = page.getByRole("button", { name: /^Publish(ing)?:/ });
		await page.getByRole("radio", { name: preset, exact: true }).click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 500 });
		await ctx.shot(page.locator("[data-save-surface]"), {
			name: "save-bar-light",
			description: "StickySaveBar: message, Discard and Save changes",
		});
		await ctx.shot(pill, {
			name: "state-pill-unsaved-light",
			description: "StatePill reading Unsaved changes while any form is dirty",
			padding: 12,
		});
		// Discard returns the form to its saved baseline; the bar disappears.
		await page.getByRole("button", { name: "Discard" }).click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(pill, {
			name: "state-pill-after-discard-light",
			description: "StatePill after Discard: back to the publication label",
			padding: 12,
		});
		await pill.click();
		await ctx.prepare(page, { keepFocus: true, settleMs: 600 });
		const popover = publishingDialog(page);
		await ctx.shot(popover, {
			name: "state-pill-popover-light",
			description: "Publishing status and explanation with Check status and Publish",
		});
	}

	// Phone: the save bar sits above the bottom tab bar.
	{
		const page = await open(ctx, { device: "phone", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/design");
		await chooseLayout(page, "Stacked");
		await ctx.prepare(page, { settleMs: 400 });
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
			description: `Block editor at 1440px: the panel tops the rail with its Save changes footer pinned, with an unsaved title; the preview follows below the fold (${scheme})`,
		});
	}

	// Rail scrolled to the seam: editor footer above, page preview below (2x).
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/links");
		await previewReady(page);
		await page.getByRole("button", { name: `Edit ${block}` }).click();
		await page.getByRole("heading", { name: "Edit link" }).waitFor();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 400 });
		// Scroll after `prepare`, so nothing it waits on can move the rail back.
		const scrolled = await rail(page).evaluate(async (aside) => {
			const save = aside.querySelector("[data-save-surface]");
			if (!save) return -1;
			const offset = save.getBoundingClientRect().bottom - aside.getBoundingClientRect().top;
			aside.scrollTop += offset - 240;
			await new Promise<void>((done) =>
				requestAnimationFrame(() => requestAnimationFrame(() => done())),
			);
			return aside.scrollTop;
		});
		if (scrolled <= 0) throw new Error("block-editor-xl-seam-light: the rail did not scroll");
		await shotRail(
			ctx,
			page,
			"block-editor-xl-seam-light",
			"Preview rail scrolled to the seam: the editor fields in view and the editor footer above the page preview",
		);
	}

	// 1024–1279px: the panel takes the preview's place, with Show preview.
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
				"Block editor at 1200px: the panel, with its pinned footer, replaces the preview; Show preview peeks at the page",
		});
	}

	// Phone: the editor opens in a 90dvh bottom sheet.
	{
		const page = await open(ctx, { device: "phone", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/links");
		await page.getByRole("button", { name: `Edit ${block}` }).click();
		await page.getByRole("heading", { name: "Edit link" }).waitFor();
		await ctx.prepare(page, { settleMs: 600 });
		await ctx.shot(page, {
			name: "block-editor-mobile-light",
			description:
				"Block editor below 1024px: a 90dvh bottom sheet over the block list, Preview at the top and Save changes pinned at the bottom",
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
				page.getByRole("group", { name: "Filter blocks" }),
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
				page.getByRole("group", { name: "Filter blocks" }),
				page.getByRole("list", { name: "Page blocks" }),
			],
			"block-filters-hidden-light",
			"Hidden filter with the Add block button at the right end of its row, above the disabled block row with a faded icon, a muted title and its switch off",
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
	// Invalid edit: email delivery without an API key or sender. Save disables.
	{
		const page = await open(ctx, { device: "element", scheme: "light", signedIn: true });
		await ctx.goto(page, "/admin/settings/email");
		await page.getByRole("radio", { name: "Email only" }).click();
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 400 });
		const card = page.locator('[data-slot="card"]').filter({
			has: page.getByRole("heading", { name: "New messages" }),
		});
		await shotUnion(
			ctx,
			page,
			[card, page.locator("[data-save-surface]")],
			"settings-invalid-light",
			"Settings → Email with Email only and no key: field error and save bar message",
		);
	}
}

// ─── Inbox ───────────────────────────────────────────────────────────────────

/** Only already-read messages are opened: opening an unread one marks it read. */
const READ_MESSAGE = "Sam Okafor";

async function inbox(ctx: CaptureContext): Promise<void> {
	for (const scheme of SCHEMES) {
		const page = await open(ctx, { device: "desktop", scheme, signedIn: true });
		await ctx.goto(page, "/admin/inbox");
		await page
			.getByRole("region", { name: "Message list" })
			.getByText(READ_MESSAGE)
			.first()
			.click();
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
				"Inbox select mode: bulk bar with a Select all shown checkbox, count, Mark as read, Delete and Done",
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
		await page
			.getByRole("region", { name: "Message list" })
			.getByText(READ_MESSAGE)
			.first()
			.click();
		await ctx.prepare(page, { settleMs: 600 });
		await ctx.shot(page, {
			name: "inbox-detail-mobile-light",
			description: "Inbox message with Back to Inbox on a phone",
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

/** Crop the wizard column from the brand row to the bottom of the step card. */
async function shotWizard(
	ctx: CaptureContext,
	page: Page,
	name: string,
	description: string,
): Promise<void> {
	const rect = await page.evaluate(() => {
		const column = document.querySelector("main > div");
		const card = column?.querySelector(":scope > div.min-w-0 > div.rounded-xl");
		const brand = column?.firstElementChild;
		if (!column || !card || !brand) return null;
		const c = column.getBoundingClientRect();
		const top = brand.getBoundingClientRect().top + window.scrollY;
		const bottom = card.getBoundingClientRect().bottom + window.scrollY;
		return { x: c.left, y: top, width: c.width, height: bottom - top };
	});
	if (!rect) throw new Error(`${name}: wizard column not found`);
	const pad = 16;
	await ctx.shot(page, {
		name,
		description,
		fullPage: true,
		clip: {
			x: Math.max(0, Math.floor(rect.x - pad)),
			y: Math.max(0, Math.floor(rect.y - pad)),
			width: Math.ceil(rect.width + 2 * pad),
			height: Math.ceil(rect.height + 2 * pad),
		},
	});
}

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
	for (const scheme of SCHEMES) {
		const page = await openWizard(ctx, { device: "element", scheme });
		await shotWizard(
			ctx,
			page,
			`setup-account-${scheme}`,
			`Setup step 1: step indicator and the Create your account card (${scheme})`,
		);
	}
	{
		const page = await openWizard(ctx, { device: "element", scheme: "light" }, 2, profile);
		await shotWizard(
			ctx,
			page,
			"setup-profile-light",
			"Setup step 2: What should your page say?, with Skip for now and no Back",
		);
	}
	{
		const page = await openWizard(ctx, { device: "element", scheme: "light" }, 3, profile);
		await shotWizard(
			ctx,
			page,
			"setup-theme-light",
			"Setup step 3: Pick a look, with Back, Skip for now and Finish setup",
		);
	}
	{
		const page = await openWizard(ctx, { device: "element", scheme: "light" }, 4, profile);
		await shotWizard(
			ctx,
			page,
			"setup-launch-light",
			"Setup step 4: the launch card, without the step indicator",
		);
	}
	// Phone: below sm the column starts under the top-right theme toggle (pt-20).
	{
		const page = await openWizard(ctx, { device: "phone", scheme: "light" });
		await ctx.shot(page, {
			name: "setup-account-mobile-light",
			fullPage: true,
			description:
				"Setup step 1 on a 390px phone: theme toggle at the top right, brand row below it, step indicator and the account card",
		});
	}
}

// ─── Login ───────────────────────────────────────────────────────────────────

/** The development-only bypass button is not part of the deployed login page. */
async function hideDevLogin(page: Page): Promise<void> {
	await page
		.getByRole("button", { name: "Dev login (bypass)" })
		.waitFor({ timeout: 5_000 })
		.catch(() => {});
	await page.evaluate(() => {
		for (const button of document.querySelectorAll("button")) {
			if (button.textContent?.trim() === "Dev login (bypass)") button.style.display = "none";
		}
	});
}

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
		await ctx.shot(page.locator("main .rounded-xl").first(), {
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
		// The click left the pointer over "Use a backup code instead", which underlines it.
		await parkPointer(page);
		await ctx.prepare(page, { settleMs: 300 });
		await ctx.shot(page.locator("main .rounded-xl").first(), {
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
		const page = await open(ctx, { device: "desktop", scheme, signedIn: true });
		await ctx.goto(page, "/admin/settings/wallet");
		await rail(page)
			.getByRole("group", { name: "Wallet pass preview" })
			.waitFor({ timeout: 30_000 });
		await ctx.prepare(page, { settleMs: 800 });
		await parkPointer(page);
		await ctx.shot(page, {
			name: `wallet-settings-${scheme}`,
			description: `Settings → Wallet pass: pass editor beside the 425px wide preview rail (${scheme})`,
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
