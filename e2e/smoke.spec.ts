import { expect, test } from "@playwright/test";

// State-agnostic smoke checks: they pass on a fresh DB (no admin yet) and on a
// configured instance, so the suite is safe to run at any point in a dev cycle.

// biome-ignore lint/suspicious/noUndeclaredEnvVars: Playwright runtime override, not a cached turbo task
const BUILT = process.env.PW_BUILT === "1";

test("public page renders with live data", async ({ page }) => {
	// The public page is server-rendered (app/page.tsx -> getPublicPageResult),
	// so the browser never calls public.getPage itself: the proof that
	// web -> API -> D1 works is in the HTML. When the API is unreachable the
	// server renders the PageLoadError card instead of the page.
	const res = await page.goto("/");
	expect(res?.status()).toBe(200);
	await expect(page.getByText(/this page didn't load/i)).toHaveCount(0);
	// Fresh DB: "/" redirects to the setup wizard. Configured: the profile
	// page. Both have one heading that says where you are.
	await expect(page.getByRole("main")).toBeVisible();
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("public.getPage answers through the API", async ({ request }) => {
	// Hits the API directly, bypassing the web API bridge, so it covers the
	// tRPC route + D1 read on its own.
	// biome-ignore lint/suspicious/noUndeclaredEnvVars: Playwright-only override, not a turbo task input
	const apiOrigin = process.env.PW_API_URL ?? "http://127.0.0.1:3000";
	const res = await request.get(`${apiOrigin}/trpc/public.getPage`);
	expect(res.status()).toBe(200);
	const body = (await res.json()) as { result?: { data?: unknown } };
	expect(body.result?.data).toBeDefined();
});

test("health endpoint responds through the web origin", async ({ request }) => {
	// Exercises the same-origin API bridge used by the editor.
	const res = await request.get("/api/health");
	expect(res.status()).toBe(200);
	const body = (await res.json()) as { status: string; database: string };
	expect(body.status).toBe("ok");
	expect(body.database).toBe("ok");
});

test("the web API bridge preserves cross-site write rejection", async ({ request }) => {
	for (const path of ["/trpc/settings.update", "/trpc/public.trackView"]) {
		const res = await request.post(path, {
			headers: { Origin: "https://untrusted.example", "Sec-Fetch-Site": "cross-site" },
			data: { key: "profile_name", value: "Must never be saved" },
		});
		expect(res.status()).toBe(403);
		expect(await res.json()).toEqual({
			error:
				"The request didn't come from your site. Open the editor at its usual address, then try again.",
		});
	}
});

test("the web API bridge preserves auth body limits", async ({ request, baseURL }) => {
	const res = await request.post("/api/auth/sign-in/email", {
		headers: { Origin: new URL(baseURL as string).origin },
		data: { email: "oversize@example.test", password: "x".repeat(70_000) },
	});
	expect(res.status()).toBe(413);
});

test("the web API bridge preserves tRPC body limits", async ({ request }) => {
	const res = await request.post("/trpc/public.trackView", {
		data: { pad: "x".repeat(1_100_000) },
		headers: { "Sec-Fetch-Site": "same-origin" },
	});
	expect(res.status()).toBe(413);
	expect(await res.json()).toEqual({ error: "Payload Too Large" });
});

test("/og is served by Next, not proxied to the API", async ({ request }) => {
	const res = await request.get("/og");
	// `next start` has no Workers limiter, and a production build refuses to draw without one.
	if (BUILT) return expect(res.status()).toBe(429);
	expect(res.status()).toBe(200);
	expect(res.headers()["content-type"]).toContain("image/png");
});

test("/admin is gated", async ({ page }) => {
	await page.goto("/admin");
	// proxy.ts first 307s the legacy /admin root to /admin/links, then sends the
	// unauthenticated request to a plain sign-in, which leads back there.
	await expect(page).toHaveURL(/\/admin\/login$/);
	await expect(page.getByRole("heading").first()).toBeVisible();
});

test("the sign-in page breaks no rule of its own security policy", async ({ page }) => {
	// zod asks for eval once unless it is told not to (`packages/validators/src/zod-config.ts`),
	// and a policy without `unsafe-eval` reports the refusal, also when the library catches it.
	test.skip(!BUILT, "Only the built app sends the production policy");
	await page.addInitScript(() => {
		const refused: string[] = [];
		Object.assign(window, { refused });
		document.addEventListener("securitypolicyviolation", (event) => {
			refused.push(`${event.effectiveDirective}: ${event.blockedURI}`);
		});
	});
	await page.goto("/admin/login");
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
	// The page's own code has run once it has asked the server who is signed in.
	await page.waitForLoadState("networkidle");
	expect(await page.evaluate(() => (window as unknown as { refused: string[] }).refused)).toEqual(
		[],
	);
});

// Every destination and every legacy shim answers without an error. Signed out they
// land on sign-in, because the edge proxy runs before the route is looked up, so this
// does not prove that a route exists: admin-layout.spec.ts opens each destination
// signed in, and lib/__tests__/admin-redirects.test.ts holds the legacy map.
const ADMIN_ROUTES = [
	"/admin/links",
	"/admin/links/profile",
	"/admin/links/social",
	"/admin/design",
	"/admin/design/banner",
	"/admin/design/branding",
	"/admin/design/seo",
	"/admin/inbox",
	"/admin/settings",
	"/admin/settings/email",
	"/admin/settings/integrations",
	"/admin/settings/wallet",
	"/admin/settings/data",
	// legacy shims → lib/admin-redirects.ts
	"/admin/builder",
	"/admin/builder?tab=social",
	"/admin/appearance",
	"/admin/analytics",
	"/admin/connections",
	"/admin/forms",
	"/admin/social",
	"/admin/account",
	"/admin/wallet",
	"/admin/settings?tab=seo",
];

for (const route of ADMIN_ROUTES) {
	test(`${route} resolves`, async ({ page }) => {
		const res = await page.goto(route);
		expect(res?.status()).toBeLessThan(400);
		await expect(page).toHaveURL(/\/admin\//);
		await expect(page.locator("body")).not.toContainText(/404|Page not found/);
	});
}

test("setup wizard or login is reachable", async ({ page }) => {
	// Fresh DB: /admin/setup shows the wizard. Configured DB: it redirects to
	// /admin/login. Both are healthy states; a 500 or blank page is not.
	const res = await page.goto("/admin/setup");
	expect(res?.status()).toBeLessThan(400);
	await expect(page).toHaveURL(/\/admin\/(setup|login)/);
	// The wizard asks the server first, and tries again when that doesn't work at once.
	await expect(page.getByRole("heading", { level: 1 })).toHaveText(
		/^(Sign in|Create your account)$/,
		{ timeout: 15_000 },
	);
});

test("the emailed reset-password link is not bounced to login", async ({ page }) => {
	// Opened by someone who is signed out by definition: the proxy and the admin
	// shell must both let it through with its ?token= intact.
	await page.context().clearCookies();
	await page.goto("/admin/reset-password?token=x");
	// The page's own code is running once a field keeps what is typed.
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	const field = page.getByRole("textbox", { name: "New password", exact: true });
	await field.fill("a new password");
	await expect(field).toHaveValue("a new password");
	const url = new URL(page.url());
	expect(url.pathname).toBe("/admin/reset-password");
	expect(url.searchParams.get("token")).toBe("x");
});
