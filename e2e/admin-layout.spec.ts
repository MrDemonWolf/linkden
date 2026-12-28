import { expect, test } from "@playwright/test";
import { devLogin } from "./dev-login";

// Authenticated coverage against an existing admin's data. Opt in on a loopback
// stack with DEV_LOGIN=true; apart from the sign-in session it writes nothing.
test("admin destinations fit their viewport and retain the shared navigation", async ({
	page,
	baseURL,
}, info) => {
	test.setTimeout(180_000); // Visits all 13 destinations, including cold Next compilations.
	await devLogin(page, baseURL);
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	for (const route of [
		"links",
		"links/profile",
		"links/social",
		"design",
		"design/banner",
		"design/branding",
		"design/seo",
		"inbox",
		"settings",
		"settings/email",
		"settings/integrations",
		"settings/wallet",
		"settings/data",
	]) {
		await page.goto(`/admin/${route}`);
		// A rate-limited session check retries for up to 11s before the shell renders.
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
		await expect(
			page.getByRole("navigation", { name: "Main navigation", exact: true }),
		).toBeVisible();
		await expect(page.getByRole("status", { name: /^Loading/ })).toHaveCount(0);
		// The previews' own status is named by its text, which `name` never matches.
		await expect(page.getByRole("status").filter({ hasText: /^\s*Loading/ })).toHaveCount(0);
		await expect
			.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
			.toBeLessThanOrEqual(1);
		await expect(page.getByText(/couldn't load|failed to load/i)).toHaveCount(0);
		if (["links/profile", "design", "inbox", "settings"].includes(route)) {
			await page.screenshot({
				path: info.outputPath(`${route.replaceAll("/", "-")}.png`),
				fullPage: true,
			});
		}
	}
	expect(errors).toEqual([]);
});
