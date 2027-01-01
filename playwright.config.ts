import { defineConfig, devices } from "@playwright/test";

// E2E suite — deliberately split from Vitest. `bun run test` stays unit-only;
// run this with `bun run test:e2e`. Specs live in e2e/*.spec.ts, which the
// Vitest include (**/*.test.{ts,tsx}) never matches.
//
// Locally it uses the servers that are already up (web :3001, wrangler :3000), or
// starts them and waits until both answer. In CI it always starts its own.
// biome-ignore lint/suspicious/noUndeclaredEnvVars: Playwright runtime override, not a cached turbo task
const BASE_URL = process.env.PW_BASE_URL ?? "http://127.0.0.1:3001";
// biome-ignore lint/suspicious/noUndeclaredEnvVars: Playwright runtime override, not a cached turbo task
const API_URL = process.env.PW_API_URL ?? "http://127.0.0.1:3000";
const webUrl = new URL(BASE_URL);
const apiUrl = new URL(API_URL);
const webPort = webUrl.port || (webUrl.protocol === "https:" ? "443" : "80");
const apiPort = apiUrl.port || (apiUrl.protocol === "https:" ? "443" : "80");
// `next build` first. The built app sends the production security policy, `next dev` a looser one.
// biome-ignore lint/suspicious/noUndeclaredEnvVars: Playwright runtime override, not a cached turbo task
const NEXT_COMMAND = process.env.PW_BUILT === "1" ? "start" : "dev";

// PW_ENGINE=webkit or firefox runs the same projects in Safari's or Firefox's engine. With it,
// CI runs only the two engine specs and the block editor's, in Firefox. Firefox has no phone
// profile.
const PROJECTS = {
	// Both projects run on Chromium, so one browser is enough for them.
	// e2e/public-page.spec.ts starts WebKit and Firefox itself.
	chromium: [
		{ name: "desktop", use: { ...devices["Desktop Chrome"] } },
		{ name: "mobile", use: { ...devices["Pixel 7"] } },
	],
	webkit: [
		{ name: "desktop", use: { ...devices["Desktop Safari"] } },
		{ name: "mobile", use: { ...devices["iPhone 17 Pro"] } },
	],
	firefox: [{ name: "desktop", use: { ...devices["Desktop Firefox"] } }],
};
// biome-ignore lint/suspicious/noUndeclaredEnvVars: Playwright runtime override, not a cached turbo task
const ENGINE = (process.env.PW_ENGINE ?? "chromium") as keyof typeof PROJECTS;
if (!PROJECTS[ENGINE]) throw new Error(`PW_ENGINE is chromium, webkit or firefox, not ${ENGINE}`);

export default defineConfig({
	testDir: "./e2e",
	outputDir: "./e2e/.results",
	globalSetup: "./e2e/global-setup.ts",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	// A race that shows one time in three is a fault. The second try is for its trace.
	failOnFlakyTests: !!process.env.CI,
	reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
	use: {
		baseURL: BASE_URL,
		trace: "on-first-retry",
		screenshot: "only-on-failure",
	},
	projects: PROJECTS[ENGINE],
	webServer: [
		{
			command: `bun run --cwd apps/server wrangler dev --ip 127.0.0.1 --port ${apiPort}`,
			url: `${API_URL}/api/health`,
			// In CI a server that is already running is an error: it is not this checkout.
			reuseExistingServer: !process.env.CI,
			timeout: 120_000,
		},
		{
			command: `bun run --cwd apps/web next ${NEXT_COMMAND} --hostname 127.0.0.1 --port ${webPort}`,
			url: BASE_URL,
			env: {
				INTERNAL_SERVER_URL: API_URL,
				NEXT_PUBLIC_SERVER_URL: BASE_URL,
				NEXT_PUBLIC_SITE_URL: BASE_URL,
			},
			reuseExistingServer: !process.env.CI,
			timeout: 120_000,
		},
	],
});
