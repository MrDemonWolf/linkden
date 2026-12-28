import { expect, type Page, test } from "@playwright/test";

/**
 * Sign in for the opt-in admin specs (PW_ADMIN_REVIEW=1) through a loopback
 * stack's DEV_LOGIN=true, then block every browser write to the API.
 *
 * Dev login itself writes: it adds a session, and on an empty database it would
 * create the admin (parallel workers would race to do it). So an existing admin
 * is required, and the spec skips when `/` still leads to setup.
 */
export async function devLogin(page: Page, baseURL: string | undefined) {
	// biome-ignore lint/suspicious/noUndeclaredEnvVars: opt-in Playwright check, not a cached turbo task
	test.skip(!process.env.PW_ADMIN_REVIEW, "Requires an existing local review stack");
	const { hostname, origin } = new URL(baseURL as string);
	expect(["localhost", "127.0.0.1", "[::1]"]).toContain(hostname);
	const home = await page.request.get("/");
	test.skip(new URL(home.url()).pathname === "/admin/setup", "Requires an existing admin");
	const login = await page.request.post("/api/auth/dev-login", { headers: { origin }, data: {} });
	expect(login.status()).toBe(200);
	await page.route(/\/(trpc|api)\//, (route) =>
		["GET", "HEAD", "OPTIONS"].includes(route.request().method())
			? route.fallback()
			: route.abort(),
	);
}
