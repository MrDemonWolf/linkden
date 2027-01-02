import { expect, test } from "@playwright/test";
import { devLogin, screenSize } from "./dev-login";

// What Safari's engine does differently with focus. The unit tests have no layout and no engine,
// so run this with PW_ENGINE=webkit too. It saves nothing.
test.beforeEach(async ({ page, baseURL, isMobile }) => {
	test.setTimeout(90_000); // Cold Next compilations.
	await page.setViewportSize(screenSize(isMobile));
	await devLogin(page, baseURL);
});

test("Tab leaves a text field above the save bar", async ({ page }) => {
	// Short, so that fields wait below the bar whatever the saved settings show.
	await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height: 600 });
	await page.goto("/admin/design/branding");
	const start = page.locator("#branding-footer-text");
	await expect(start).toBeVisible({ timeout: 30_000 });
	await start.fill("Unsaved");
	await expect(page.locator("[data-save-surface]")).toBeVisible();
	await start.focus();
	// The first field ends 8px above the bar, so every field after it starts out behind the bar or below it.
	await start.evaluate((field) => {
		const bar = document.querySelector("[data-save-surface]");
		if (bar)
			scrollBy(0, field.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 8);
	});
	/** How far the focused text field ends above the bar. "end" in the bar, null on anything else. */
	const room = () =>
		page.evaluate(() => {
			const field = document.activeElement;
			const bar = document.querySelector("[data-save-surface]");
			if (!field || !bar || bar.contains(field)) return "end";
			const typed =
				field instanceof HTMLTextAreaElement ||
				(field instanceof HTMLInputElement &&
					["text", "url", "email", "tel", "date"].includes(field.type));
			if (!typed) return null;
			return bar.getBoundingClientRect().top - field.getBoundingClientRect().bottom;
		});
	let fields = 0;
	for (let presses = 0; presses < 60; presses++) {
		await page.keyboard.press("Tab");
		const now = await room();
		if (now === "end") break;
		if (now === null) continue;
		fields++;
		await expect.poll(room).toBeGreaterThan(0);
	}
	expect(fields).toBeGreaterThan(1);
});

test("closing a dialog gives focus back to the button that was pressed", async ({ page }) => {
	await page.goto("/admin/links/social");
	const add = page.getByRole("button", { name: /^Add Mastodon,/ });
	await expect(add).toBeVisible({ timeout: 30_000 });
	await add.click();
	const dialog = page.getByRole("dialog", { name: "Add Mastodon" });
	await expect(dialog).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0);
	await expect(add).toBeFocused();
});

test("staying on the page gives focus back to the link that was pressed", async ({ page }) => {
	await page.goto("/admin/design/branding");
	const field = page.locator("#branding-footer-text");
	await expect(field).toBeVisible({ timeout: 30_000 });
	await field.fill("Unsaved");
	await expect(page.locator("[data-save-surface]")).toBeVisible();
	const link = page
		.getByRole("navigation", { name: "Main navigation", exact: true })
		.getByRole("link", { name: /^Inbox/ });
	await link.click();
	const question = page.getByRole("alertdialog", { name: "Leave without saving?" });
	await expect(question).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(question).toHaveCount(0);
	await expect(link).toBeFocused();
});

test("a slow press on a long list low on the page opens it and picks nothing", async ({ page }) => {
	await page.goto("/admin/settings");
	const zone = page.locator("#timezone");
	await expect(zone).toBeVisible({ timeout: 30_000 });
	await expect(zone).toBeEnabled();
	await zone.evaluate((list) => list.scrollIntoView({ block: "center", behavior: "instant" }));
	const before = { value: await zone.innerText(), top: await page.evaluate(() => scrollY) };
	await zone.hover();
	await page.mouse.down();
	await expect(page.getByRole("listbox")).toBeVisible();
	// Base UI takes a release this late as the choice of the option under the pointer.
	await page.waitForTimeout(450);
	await page.mouse.up();
	await expect(page.getByRole("listbox")).toBeVisible();
	expect({ value: await zone.innerText(), top: await page.evaluate(() => scrollY) }).toEqual(
		before,
	);
});
