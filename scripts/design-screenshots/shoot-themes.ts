// ─── Capture the sample page in every theme ──────────────────────────────────
// bunx --package=tsx tsx scripts/design-screenshots/shoot-themes.ts <work-dir> [output-dir]
//
// Step 2 of the landing page's theme captures (README.md, section 4). Photographs the
// pages build-themes.ts wrote, in light and dark, and saves WebP files. No server: every
// request is answered from the local build or refused, and host lookups are turned off.
// The default output is the landing page's own folder, so it replaces those images.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { themePresets } from "../../packages/ui/src/themes";
import { DEVICES, REPO_ROOT, WEBP_QUALITY } from "./lib";
import { THEME_PAGE_ORIGIN } from "./theme-page";

const [workArg, outArg] = process.argv.slice(2);
if (!workArg) throw new Error("Pass the folder build-themes.ts printed");
const workDir = path.resolve(workArg);
const outDir = outArg
	? path.resolve(outArg)
	: path.join(REPO_ROOT, "apps/docs/src/components/home/themes");
const pngDir = mkdtempSync(path.join(tmpdir(), "linkden-theme-shots-"));
mkdirSync(outDir, { recursive: true });

const CONTENT_TYPES: Record<string, string> = {
	".css": "text/css",
	".html": "text/html",
	".js": "text/javascript",
	".png": "image/png",
	".svg": "image/svg+xml",
	".webp": "image/webp",
	".woff2": "font/woff2",
};

const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND"] });
try {
	for (const theme of themePresets) {
		const site = path.join(workDir, theme.name);
		if (!existsSync(path.join(site, "index.html"))) throw new Error(`No built page in ${site}`);
		// Named after the label the landing page shows ("default" is Classic, "abyssal" is Violet).
		const slug = theme.label.toLowerCase().replaceAll(" ", "-");
		for (const scheme of ["light", "dark"] as const) {
			const context = await browser.newContext({
				...DEVICES.phone,
				colorScheme: scheme,
				reducedMotion: "reduce",
			});
			await context.route("**/*", (route) => {
				const url = new URL(route.request().url());
				const file = path.join(site, url.pathname === "/" ? "index.html" : url.pathname);
				if (url.origin !== THEME_PAGE_ORIGIN || !existsSync(file)) {
					console.warn(`Refused ${url.href}`);
					return route.abort();
				}
				return route.fulfill({
					body: readFileSync(file),
					contentType: CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream",
				});
			});
			const page = await context.newPage();
			await page.goto(`${THEME_PAGE_ORIGIN}/`, { waitUntil: "load" });
			await page.evaluate(() => document.fonts.ready);
			await page.waitForTimeout(500);
			const png = path.join(pngDir, `${slug}-${scheme}.png`);
			await page.screenshot({ path: png });
			const webp = path.join(outDir, `${slug}-${scheme}.webp`);
			const encoded = spawnSync(
				"cwebp",
				["-quiet", "-q", String(WEBP_QUALITY), "-metadata", "none", png, "-o", webp],
				{ encoding: "utf8" },
			);
			if (encoded.status !== 0) {
				throw new Error(
					`cwebp failed for ${png}: ${(encoded.stderr || String(encoded.error)).trim()}`,
				);
			}
			console.log(`${webp} (${statSync(webp).size} bytes)`);
			await context.close();
		}
	}
} finally {
	await browser.close();
}
