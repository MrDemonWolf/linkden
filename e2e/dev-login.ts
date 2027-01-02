import { expect, type Page, test } from "@playwright/test";

/** Phones in the mobile project, a wide window in the desktop one: the two sizes every screen is held to. */
export const screenSize = (isMobile: boolean) =>
	isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };

/**
 * Sign in for the opt-in admin specs (PW_ADMIN_REVIEW=1) through a loopback
 * stack's DEV_LOGIN=true, then block every browser write to the API, unless a
 * spec that cleans up after itself asks for `writes`.
 *
 * Dev login itself writes: it adds a session, and on an empty database it would
 * create the admin (parallel workers would race to do it). So an existing admin
 * is required, and the spec skips when `/` still leads to setup. With
 * PW_SEED_ADMIN=1 global-setup.ts has made one, so there it fails instead: a
 * job must not turn green by skipping.
 */
export async function devLogin(
	page: Page,
	baseURL: string | undefined,
	{ writes = false }: { writes?: boolean } = {},
) {
	// biome-ignore lint/suspicious/noUndeclaredEnvVars: opt-in Playwright check, not a cached turbo task
	test.skip(process.env.PW_ADMIN_REVIEW !== "1", "Requires an existing local review stack");
	const { hostname, origin } = new URL(baseURL as string);
	expect(["localhost", "127.0.0.1", "[::1]"]).toContain(hostname);
	const home = await page.request.get("/");
	const isNew = new URL(home.url()).pathname === "/admin/setup";
	// biome-ignore lint/suspicious/noUndeclaredEnvVars: opt-in Playwright check, not a cached turbo task
	if (process.env.PW_SEED_ADMIN === "1") expect(isNew, "global-setup.ts made no admin").toBe(false);
	test.skip(isNew, "Requires an existing admin");
	const login = await page.request.post("/api/auth/dev-login", { headers: { origin }, data: {} });
	expect(login.status()).toBe(200);
	if (writes) return;
	// In Safari's engine, requests pass a built app's service worker without reaching page.route.
	await page.context().addInitScript(() => {
		navigator.serviceWorker.register = () => new Promise(() => {});
	});
	await page.route(/\/(trpc|api)\//, (route) =>
		["GET", "HEAD", "OPTIONS"].includes(route.request().method())
			? route.fallback()
			: route.abort(),
	);
}
