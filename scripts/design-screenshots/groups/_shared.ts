// ─── Shared by the capture groups ────────────────────────────────────────────
// capture.ts takes no file whose name starts with an underscore for a group.

import type { Locator, Page } from "@playwright/test";
import { PUBLISHING_NOT_SET_UP } from "../../../packages/validators/src/publication-config";

export type Override = (data: unknown) => unknown;

/**
 * Rewrite the data of some tRPC queries in the browser (GET only; batched or
 * not). Registered after `readOnly`, so it runs first and hands every other
 * request back to it. Nothing changes on the server.
 */
export async function overrideTrpc(page: Page, overrides: Record<string, Override>): Promise<void> {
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

/**
 * Show the publishing status in the top bar. A stack in direct mode has none,
 * so this browser gets the answer of a static server that isn't set up. Use it
 * in every picture whose description names the status, and in no other.
 */
export async function withPublishingStatus(page: Page): Promise<void> {
	await overrideTrpc(page, {
		"publication.status": (data) =>
			data && typeof data === "object" && "mode" in data && data.mode === "direct"
				? { ...data, mode: "static", available: false, unavailableReason: PUBLISHING_NOT_SET_UP }
				: data,
	});
}

/** The button in the top bar: "Publishing: Published", or "Publish: Ready to publish". */
export const publishingStatus = (page: Page): Locator =>
	page.getByRole("button", { name: /^Publish(ing)?:/ });

/** Its popover, whose title is the state itself. */
export const publishingDialog = (page: Page): Locator =>
	page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Check status" }) });

/**
 * Grow the viewport to the whole editor page, so the sidebar reaches the footer.
 * The preview column grows with the viewport, so its height is held first.
 */
export async function fitEditorPage(page: Page): Promise<void> {
	const height = await page.evaluate(() => {
		const preview = document.querySelector<HTMLElement>('aside[aria-label="Preview"]');
		if (preview) preview.style.height = `${preview.offsetHeight}px`;
		return document.documentElement.scrollHeight;
	});
	await page.setViewportSize({ width: 1440, height: Math.max(900, height) });
}

/** One row of the block list, found by its block's name. */
export const blockRow = (page: Page, name: string): Locator =>
	page
		.locator("div:has(> [data-edit-block])")
		.filter({ has: page.getByRole("button", { name: `Reorder ${name}`, exact: true }) });

/**
 * Hide the development sign-in, which a deployed site doesn't have. A style, because
 * the button comes after the page, and again after the code step.
 */
export async function hideDevLogin(page: Page): Promise<void> {
	await page.addStyleTag({ content: "main button.border-dashed { display: none !important }" });
}

/** "View page" in the top bar: a link that looks like a button. */
export const viewPage = (page: Page): Locator =>
	page.locator("header").getByRole("link", { name: "View page" });
