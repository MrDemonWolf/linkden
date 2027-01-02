import { expect, test } from "@playwright/test";
import { devLogin, screenSize } from "./dev-login";
import { pressTab, slowPress } from "./page-checks";

// In Safari's engine, requests pass a built app's service worker without reaching page.route.
test.use({ serviceWorkers: "block" });

/** At the limit for session checks, the editor tries again for up to 11 seconds. */
const signedIn = expect.configure({ timeout: 15_000 });

test("signing in goes to the first problem, then to the page that was asked for", async ({
	page,
	baseURL,
	isMobile,
}) => {
	const { origin, hostname } = new URL(baseURL as string);
	// biome-ignore lint/suspicious/noUndeclaredEnvVars: opt-in Playwright check, not a cached turbo task
	test.skip(process.env.PW_ADMIN_REVIEW !== "1", "Requires an existing local review stack");
	expect(["localhost", "127.0.0.1", "[::1]"]).toContain(hostname);
	await page.setViewportSize(screenSize(isMobile));
	const sent: Array<{ email: string; password: string }> = [];
	await page.route("**/api/auth/sign-in/email", async (route) => {
		const body = route.request().postDataJSON();
		sent.push(body);
		if (body.password !== "the right one")
			return route.fulfill({
				status: 401,
				json: { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" },
			});
		// Dev login gives this browser a real session; the password never leaves the test.
		const login = await page.request.post("/api/auth/dev-login", {
			headers: { origin },
			data: {},
		});
		return route.fulfill({ status: login.status(), json: await login.json() });
	});

	await page.goto("/admin/settings/data");
	await expect(page).toHaveURL(/\/admin\/login\?from=%2Fadmin%2Fsettings%2Fdata$/);
	const main = page.getByRole("main");
	const email = main.getByLabel("Email", { exact: true });
	const password = main.getByLabel("Password", { exact: true });
	const signIn = main.getByRole("button", { name: "Sign in", exact: true });
	// What a password manager looks for.
	await expect(email).toHaveAttribute("autocomplete", /username|email/);
	await expect(password).toHaveAttribute("autocomplete", "current-password");

	await signIn.click();
	await expect(email).toBeFocused();
	await expect(email).toHaveAttribute("aria-invalid", "true");
	expect(sent).toEqual([]);

	await email.fill("ada@example.com");
	await password.fill("a wrong one");
	await password.press("Enter");
	await expect(
		main
			.getByText("That email and password don't match. Try again, or reset your password.")
			.first(),
	).toBeVisible();
	await expect(email).toHaveValue("ada@example.com");

	await password.fill("the right one");
	await password.press("Enter");
	await expect(page).toHaveURL(/\/admin\/settings\/data$/);
	await signedIn(page.getByRole("heading", { level: 1, name: "Data" })).toBeVisible();
	expect(sent.map(({ password }) => password)).toEqual(["a wrong one", "the right one"]);
	await page.unrouteAll({ behavior: "wait" });
});

test("one press on Forgot password works straight from a wrong email", async ({
	page,
	isMobile,
}) => {
	// biome-ignore lint/suspicious/noUndeclaredEnvVars: opt-in Playwright check, not a cached turbo task
	test.skip(process.env.PW_ADMIN_REVIEW !== "1", "Requires an existing local review stack");
	await page.setViewportSize(screenSize(isMobile));
	// By way of the reset screen: a form that came from the server may not listen yet.
	await page.goto("/admin/login?forgot=1");
	const heading = page.getByRole("heading", { level: 1 });
	const back = page.getByRole("button", { name: "Back to sign-in" });
	await expect(async () => {
		if (await back.isVisible()) await back.click();
		await expect(heading).toHaveText("Sign in", { timeout: 500 });
	}).toPass();
	await page.getByRole("textbox", { name: "Email" }).fill("not an address");
	await slowPress(page, page.getByRole("button", { name: "Forgot password?" }));
	await expect(heading).toHaveText(/^(Reset your password|Email isn't set up)$/);
});

test("an address with no page says so and leads back", async ({ page, isMobile }) => {
	await page.setViewportSize(screenSize(isMobile));
	const answer = await page.goto("/no-such-page");
	expect(answer?.status()).toBe(404);
	await expect(page.getByRole("heading", { level: 1 })).toContainText("Page not found");
	const home = page.getByRole("link", { name: "Go to the home page" });
	await expect(home).toHaveAttribute("href", "/");
	await pressTab(page);
	await expect(home).toBeFocused();
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
	).toBeLessThanOrEqual(0);
});

test("an editor address with no page keeps the navigation", async ({ page, baseURL, isMobile }) => {
	await devLogin(page, baseURL);
	await page.setViewportSize(screenSize(isMobile));
	await page.goto("/admin/no-such-page");
	await signedIn(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
	await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
	await page.getByRole("link", { name: "Go to your blocks" }).click();
	await expect(page).toHaveURL(/\/admin\/links$/);
	await expect(page.getByRole("heading", { level: 1, name: "Blocks" })).toBeVisible();
	await page.unrouteAll({ behavior: "wait" });
});
