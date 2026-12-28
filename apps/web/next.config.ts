import "@linkden/env/web";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CAPTCHA_ANY_PROVIDER, CAPTCHA_SOURCES } from "@linkden/validators/captcha-origins";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";
import { localHttpOrigin } from "./src/lib/local-development";

// Single source of truth for the app version: root version.json
const { version } = JSON.parse(
	readFileSync(path.resolve(__dirname, "../../version.json"), "utf8"),
) as { version: string };

// Dev-only single-origin mode. Setting DEV_API_ORIGIN makes Next proxy the Hono
// API onto its own origin, so the whole app is reachable through ONE public
// origin (e.g. a `cloudflared tunnel --url http://localhost:3001` quick tunnel).
// Same-origin is what keeps auth working: the Better Auth cookie is SameSite=Lax
// (packages/auth/src/index.ts) and src/proxy.ts reads it from the web domain's
// own jar, so splitting web and API across hostnames breaks both.
// Sign-in cookies travel through it, so only a local origin is accepted.
const devApiValue = process.env.NODE_ENV === "development" ? process.env.DEV_API_ORIGIN : undefined;
const devApiOrigin = localHttpOrigin(devApiValue)?.origin;
if (devApiValue && !devApiOrigin)
	throw new Error("DEV_API_ORIGIN must be a local http:// origin, such as http://127.0.0.1:3000");
const servingMode = process.env.LINKDEN_SERVING_MODE || "legacy";
if (!["legacy", "split"].includes(servingMode)) throw new Error("Invalid LINKDEN_SERVING_MODE");

// The contact form's CAPTCHA widget (components/public/captcha-widget.tsx) loads
// the configured provider's script; only that provider's script is ever
// injected. Frames are already covered by `frame-src https:`.
function contentSecurityPolicy(production: boolean): string {
	const api = process.env.NEXT_PUBLIC_SERVER_URL ?? "";
	const connect = [
		"'self'",
		// Re-cropping an image that was just picked reads its blob: preview.
		"blob:",
		...(URL.canParse(api) ? [new URL(api).origin] : []),
		...Object.values(CAPTCHA_SOURCES).flatMap((provider) => provider.connect),
		...(production ? [] : ["http://localhost:*"]),
	];
	return `${[
		"default-src 'self'",
		// 'unsafe-inline': Next writes inline scripts, and a nonce would make every page dynamic.
		`script-src 'self' 'unsafe-inline'${production ? "" : " 'unsafe-eval'"} ${CAPTCHA_ANY_PROVIDER.script.join(" ")}`,
		// Nothing here writes onclick= attributes, so inserted markup cannot run code through them.
		"script-src-attr 'none'",
		`style-src 'self' 'unsafe-inline' ${CAPTCHA_ANY_PROVIDER.style.join(" ")}`,
		"img-src 'self' data: blob: https:",
		// Any https: frame is intentional: link-in-bio blocks may embed YouTube, Spotify, etc.
		"frame-src https:",
		`connect-src ${connect.join(" ")}`,
		"worker-src 'self'",
		"font-src 'self' data:",
		"object-src 'none'",
		"base-uri 'self'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	].join("; ")};`;
}

const nextConfig: NextConfig = {
	env: {
		NEXT_PUBLIC_APP_VERSION: version,
		LINKDEN_SERVING_MODE: servingMode,
	},
	typedRoutes: true,
	reactCompiler: true,
	poweredByHeader: false,
	transpilePackages: ["@linkden/ui"],
	turbopack: {
		// Pin workspace root to the monorepo containing this app's bun.lock,
		// avoiding ambiguity when Claude Code worktrees create extra lockfiles.
		root: path.resolve(__dirname, "../.."),
	},
	// Dev-server-only. Plain asset GETs are same-origin and send no Origin header,
	// but the HMR WebSocket handshake does — without this it is rejected by Next's
	// cross-site dev guard and Fast Refresh dies behind a tunnel. Matched as a
	// hostname, so no scheme.
	allowedDevOrigins: ["127.0.0.1", "*.trycloudflare.com"],
	async rewrites() {
		if (!devApiOrigin) return [];
		// Explicit dev proxying must precede the filesystem API bridge's loopback fallback.
		// Enumerated paths leave /og and other Next handlers on the web server.
		return {
			beforeFiles: [
				{ source: "/trpc/:path*", destination: `${devApiOrigin}/trpc/:path*` },
				{
					source: "/api/auth/:path*",
					destination: `${devApiOrigin}/api/auth/:path*`,
				},
				{
					source: "/api/images/:path*",
					destination: `${devApiOrigin}/api/images/:path*`,
				},
				{ source: "/api/upload", destination: `${devApiOrigin}/api/upload` },
				{
					source: "/api/admin/wallet-pass",
					destination: `${devApiOrigin}/api/admin/wallet-pass`,
				},
				{ source: "/api/vcard", destination: `${devApiOrigin}/api/vcard` },
				{ source: "/api/health", destination: `${devApiOrigin}/api/health` },
			],
		};
	},
	async headers() {
		return [
			{
				// Apply security headers to all routes
				source: "/(.*)",
				headers: [
					{ key: "X-Content-Type-Options", value: "nosniff" },
					{ key: "X-Frame-Options", value: "DENY" },
					// This host only: the owner may run other things on subdomains. Browsers
					// ignore it over plain HTTP, so local previews are safe.
					{ key: "Strict-Transport-Security", value: "max-age=31536000" },
					{ key: "Cross-Origin-Opener-Policy", value: "same-origin" },
					{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
					{
						key: "Permissions-Policy",
						value: "camera=(), microphone=(), geolocation=(), payment=()",
					},
					{
						key: "Content-Security-Policy",
						value: contentSecurityPolicy(process.env.NODE_ENV === "production"),
					},
				],
			},
			{
				// Keep the editor out of search results. In split mode this whole host is the
				// editor. robots.txt must keep allowing it, or crawlers never see this header.
				source: servingMode === "split" ? "/(.*)" : "/admin/:path*",
				headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
			},
			{
				// Ask Chromium for the OS light/dark preference so a `system`
				// default server-renders in the right palette (app/page.tsx reads
				// it). Critical-CH makes a first visit retry once with the hint
				// instead of painting light and flipping after hydration.
				source: "/",
				headers: [
					{ key: "Accept-CH", value: "Sec-CH-Prefers-Color-Scheme" },
					{ key: "Critical-CH", value: "Sec-CH-Prefers-Color-Scheme" },
				],
			},
		];
	},
};

export default nextConfig;

initOpenNextCloudflareForDev();
