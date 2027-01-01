import { expect, type Locator, type Page, test } from "@playwright/test";
import { devLogin, screenSize } from "./dev-login";
import { answerApi, blocksInMemory } from "./editor-api";

// The session ends while something is typed: nothing is lost, nobody is sent
// away, and one Save after signing in again stores it. The end is answered by
// the test, so the real session and the owner's data stay as they are.

/** Answers everything as the API does without a session, for as long as it is ended. */
async function sessionSwitch(page: Page) {
	let isEnded = false;
	await page.route("**/api/auth/**", (route) => {
		if (!isEnded) return route.fallback();
		if (route.request().url().includes("/get-session")) return route.fulfill({ json: null });
		return route.fulfill({ status: 401, json: { code: "UNAUTHORIZED", message: "Unauthorized" } });
	});
	await page.route("**/trpc/**", (route) => {
		if (!isEnded) return route.fallback();
		const url = new URL(route.request().url());
		const error = {
			error: {
				message: "Authentication required",
				code: -32001,
				data: { code: "UNAUTHORIZED", httpStatus: 401 },
			},
		};
		const names = url.pathname.split("/").pop()?.split(",") ?? [];
		return route.fulfill({
			status: 401,
			json: url.searchParams.has("batch") ? names.map(() => error) : error,
		});
	});
	/** Back in the tab after a while elsewhere, which is when it asks for the session. */
	const comeBack = async () => {
		await page.clock.fastForward("10:00");
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	};
	return {
		end: async () => {
			isEnded = true;
			await comeBack();
		},
		signIn: async () => {
			isEnded = false;
			await comeBack();
		},
	};
}

/** The text stays through the end, a failed Save, and signing in again. */
async function survives(page: Page, field: Locator, text: string, press: () => Promise<void>) {
	const session = await sessionSwitch(page);
	const address = page.url();
	await field.fill(text);
	await session.end();
	const notice = page.getByText("You're signed out. Your changes are still here.", { exact: true });
	await expect(notice.first()).toBeAttached();
	await expect(field).toHaveValue(text);
	await press();
	await expect(page.getByText(/You're signed out/).last()).toBeVisible();
	const signIn = page.getByRole("link", { name: /^Sign in/ }).last();
	await expect(signIn).toHaveAttribute("href", "/admin/login?tab=1");
	await expect(signIn).toHaveAttribute("target", "_blank");
	await expect(field).toHaveValue(text);
	expect(page.url()).toBe(address);

	await session.signIn();
	await expect(notice).toHaveCount(0);
	await expect(field).toHaveValue(text);
	expect(page.url()).toBe(address);
}

const saveButton = (page: Page) => page.getByRole("button", { name: /^(Save changes|Try again)$/ });

test("a page form", async ({ page, baseURL, isMobile }) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	await page.clock.install();
	const writes = await answerApi(page, {
		"settings.updateBulk": () => ({ success: true }),
	});
	await page.goto("/admin/links/profile");
	const press = () => saveButton(page).click();
	await survives(page, page.getByRole("textbox", { name: "Bio" }), "Typed before the end", press);
	expect(writes).toEqual([]);
	await press();
	await expect.poll(() => writes.length).toBe(1);
	expect(JSON.stringify(writes[0]?.input)).toContain("Typed before the end");
	await page.unrouteAll({ behavior: "wait" });
});

test("the block editor", async ({ page, baseURL, isMobile }) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	await page.clock.install();
	const blocks = blocksInMemory([{ id: "shop", title: "Shop", url: "https://example.com/shop" }]);
	await answerApi(page, blocks.answers);
	await page.goto("/admin/links");
	await page.getByRole("button", { name: "Edit Shop" }).click();
	const press = () => saveButton(page).click();
	const title = page.getByRole("textbox", { name: "Title (optional)", exact: true });
	await survives(page, title, "Typed before the end", press);
	expect(blocks.rows()[0]?.title).toBe("Shop");
	await press();
	await expect(page.getByRole("button", { name: "Edit Typed before the end" })).toBeVisible();
	expect(blocks.rows()[0]?.title).toBe("Typed before the end");
	await page.unrouteAll({ behavior: "wait" });
});

test("a dialog", async ({ page, baseURL, isMobile }) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	await page.clock.install();
	const sent: unknown[] = [];
	await page.route("**/api/auth/two-factor/enable", (route) => {
		sent.push(route.request().postDataJSON());
		return route.fulfill({
			json: {
				// Better Auth 1.7 answers by method.
				method: "totp",
				totpURI: "otpauth://totp/LinkDen:ada@example.com?secret=JBSWY3DPEHPK3PXP&issuer=LinkDen",
				backupCodes: ["one-code", "two-code"],
			},
		});
	});
	await page.goto("/admin/settings");
	await page.getByRole("button", { name: "Turn on two-factor sign-in" }).click();
	const dialog = page.getByRole("dialog", { name: "Turn on two-factor sign-in" });
	const press = () => dialog.getByRole("button", { name: "Continue" }).click();
	await survives(
		page,
		dialog.getByLabel("Current password", { exact: true }),
		"typed-before",
		press,
	);
	expect(sent).toEqual([]);
	await press();
	await expect(dialog.getByText(/^Step 2 of 3/)).toBeVisible();
	expect(sent).toMatchObject([{ password: "typed-before" }]);
	await page.unrouteAll({ behavior: "wait" });
});
