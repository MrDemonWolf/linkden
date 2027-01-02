import { MAX_UPLOAD_BYTES } from "@linkden/validators/uploads";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { hasSessionCookie } from "@/lib/admin-routes";
import { familyCoverage, supportedName, supportedText } from "@/lib/og-glyphs";
import {
	canonicalOgSearch,
	normalizeOgAvatar,
	normalizeOgParams,
	type OgContent,
	ogAllowedOrigins,
	ogContentFromPage,
	ogDrawsAvatar,
	ogRateLimitKey,
} from "@/lib/og-params";
import { loadOgFonts, OG_IMAGE_SIZE, renderOgTemplate } from "@/lib/og-template";
import { getPublicPage } from "@/lib/public-page";
import { apiFetch } from "@/lib/server-api";

/**
 * A session cookie's presence proves nothing — anyone can send one. Ask the
 * API (Better Auth) whether it is a live session before rendering query-supplied
 * preview content. Any failure counts as "not signed in".
 */
async function hasValidSession(req: NextRequest): Promise<boolean> {
	try {
		const res = await apiFetch("/api/auth/get-session", {
			headers: { cookie: req.headers.get("cookie") ?? "" },
			cache: "no-store",
		});
		if (!res.ok) return false;
		const body = (await res.json().catch(() => null)) as { session?: unknown } | null;
		return Boolean(body?.session);
	} catch {
		return false;
	}
}

// Node runtime (the default): OpenNext Cloudflare serves no Edge-runtime
// routes, so `runtime = "edge"` left /og — every og:image — unreachable.

const PUBLIC_CACHE_CONTROL = "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400";

type RateLimitBinding = {
	limit(options: { key: string }): Promise<{ success: boolean }>;
};

async function allowOgRender(req: NextRequest): Promise<boolean> {
	let limiter: RateLimitBinding | undefined;
	try {
		limiter = (getCloudflareContext().env as { RL_OG?: RateLimitBinding }).RL_OG;
	} catch {
		// `next dev` has no Cloudflare bindings; production always supplies RL_OG.
		return process.env.NODE_ENV !== "production";
	}
	if (!limiter) return process.env.NODE_ENV !== "production";

	return (await limiter.limit({ key: ogRateLimitKey(req.headers) })).success;
}

/** The colo's Workers cache (a Worker's own responses never reach the CDN cache). */
function edgeCache(): Cache | undefined {
	const c = (globalThis as { caches?: { default?: Cache } }).caches;
	return c?.default;
}

function waitUntil(promise: Promise<unknown>) {
	try {
		getCloudflareContext().ctx.waitUntil(promise);
	} catch {
		// `next dev` — no execution context; let it settle on its own.
		promise.catch(() => {});
	}
}

/**
 * The avatar as a data: URL, read through the API service binding. Satori
 * would otherwise fetch the /api/images URL itself, and a Worker's fetch to its
 * own zone skips the zone's Routes (lib/server-api.ts) — it would hit this web
 * worker, not the API. An empty `src` (initials fallback) on any failure or a
 * format the renderer can't decode (it has no WebP support). `retry` marks a
 * failure that may pass, so its card is not kept.
 */
async function avatarDataUrl(src: string): Promise<{ src: string; retry: boolean }> {
	if (!src) return { src: "", retry: false };
	try {
		const res = await apiFetch(new URL(src).pathname);
		const type = res.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
		if (!res.ok || !/^image\/(png|jpeg|gif)$/.test(type))
			return { src: "", retry: res.status === 429 || res.status >= 500 };
		const bytes = await res.arrayBuffer();
		if (bytes.byteLength > MAX_UPLOAD_BYTES) return { src: "", retry: false };
		return {
			src: `data:${type};base64,${Buffer.from(bytes).toString("base64")}`,
			retry: false,
		};
	} catch {
		return { src: "", retry: true };
	}
}

type OgFonts = Awaited<ReturnType<typeof loadOgFonts>>;
let ogFonts: OgFonts | undefined;
let ogFaces: ReadonlySet<number>[] | undefined;

/**
 * The card fonts, read from the Worker's static assets (public/og-fonts) so they
 * add nothing to the Worker script. Kept per isolate: Satori caches its parsed
 * fonts against this array. `undefined` on any failure, and the renderer then
 * uses its bundled Geist face. The next render tries again.
 *
 * Development reads them from disk instead (`next dev` runs in apps/web): under
 * `bun dev` the ASSETS binding exists but serves an old or missing build, and the
 * request's own origin is wrong behind an HTTPS tunnel.
 */
async function cardFonts(): Promise<OgFonts | undefined> {
	if (ogFonts) return ogFonts;
	try {
		if (process.env.NODE_ENV === "development") {
			const { readFile } = await import("node:fs/promises");
			// The comment keeps the bundler from tracing the whole project into the build.
			const folder = `${/* turbopackIgnore: true */ process.cwd()}/public/og-fonts`;
			ogFonts = await loadOgFonts(
				async (file) => new Uint8Array(await readFile(`${folder}/${file}`)).buffer,
			);
			return ogFonts;
		}
		const assets: { fetch(url: string): Promise<Response> } | undefined =
			getCloudflareContext().env.ASSETS;
		ogFonts = await loadOgFonts(async (file) => {
			const res = await assets?.fetch(`https://assets.local/og-fonts/${file}`);
			if (!res?.ok) throw new Error(`Share image font unavailable: ${file}`);
			return res.arrayBuffer();
		});
		return ogFonts;
	} catch (error) {
		console.error("Share image fonts could not be loaded; using the bundled face.", error);
		return undefined;
	}
}

/** The avatar by path only: the page names it on the site's address, this route on the request's. */
const cardKey = ({ params, avatar }: OgContent) =>
	canonicalOgSearch(params, avatar && new URL(avatar).pathname);
const sameCard = (a: OgContent, b: OgContent) => cardKey(a) === cardKey(b);

export async function GET(req: NextRequest) {
	const { searchParams } = req.nextUrl;
	const origin = req.nextUrl.origin;
	// The avatar is fetched by the image renderer, so an arbitrary URL would turn
	// this route into an open image proxy (and an SSRF vector). Only images this
	// deployment serves are allowed (same-origin, the API or the site origin);
	// everything else renders the initials fallback. Only templates that draw it
	// have it in their canonical URL.
	const allowedOrigins = ogAllowedOrigins(origin);
	const params = normalizeOgParams(searchParams);
	const avatar = ogDrawsAvatar(params.template)
		? normalizeOgAvatar(searchParams.get("avatar"), origin, allowedOrigins)
		: "";
	const canonicalSearch = canonicalOgSearch(params, avatar);
	if (searchParams.toString() !== canonicalSearch) {
		const canonicalUrl = new URL(req.nextUrl);
		canonicalUrl.search = canonicalSearch;
		return new Response(null, {
			status: 307,
			headers: { "Cache-Control": "private, no-store", Location: canonicalUrl.toString() },
		});
	}

	// Anonymous requests (crawlers, chat unfurlers, anyone following a shared
	// link) always get the STORED profile: the name/bio/theme/avatar in the
	// query only version the URL, so a crafted /og?name=… can't put someone
	// else's words on this domain. Only a signed-in admin's own browser (the
	// SEO tab's live preview of unsaved values) has its query rendered, and
	// that response is never cached.
	const adminPreview = hasSessionCookie(req.cookies) && (await hasValidSession(req));
	const cache = adminPreview ? undefined : edgeCache();
	if (cache) {
		const hit = await cache.match(req.url).catch(() => undefined);
		// Cache hits skip the limiter: the image hasn't changed.
		if (hit) return hit;
	}

	if (!(await allowOgRender(req))) {
		return new Response("Too many image requests", {
			status: 429,
			headers: { "Cache-Control": "private, no-store", "Retry-After": "60" },
		});
	}

	let content: OgContent = { params, avatar };
	let cacheable = !adminPreview;
	if (!adminPreview) {
		const page = await getPublicPage();
		// API down: generic card, not cached, so the real one renders next time.
		if (!page) cacheable = false;
		content = ogContentFromPage(page, params.template, origin, allowedOrigins);
		// The card is the stored one, so it is only kept under an address that names it: a card
		// kept under an old address would come back with that address.
		if (!sameCard(content, { params, avatar })) cacheable = false;
	}
	const [avatarImage, fonts] = await Promise.all([avatarDataUrl(content.avatar), cardFonts()]);
	// A card in the fallback face, or missing its avatar for now, must not be kept for a week.
	if (!fonts || avatarImage.retry) cacheable = false;

	// The renderer would send unsupported text to third parties (lib/og-glyphs.ts). Only
	// the drawn copy is filtered: the URL and the cache key keep the stored text. A name
	// with nothing left to draw becomes the site address.
	if (fonts) ogFaces ??= familyCoverage(fonts);
	const faces = fonts && ogFaces;
	const drawn = {
		...content.params,
		name: supportedName(content.params.name, faces) || req.nextUrl.hostname,
		bio: supportedText(content.params.bio, faces),
	};
	const element = renderOgTemplate(drawn, avatarImage.src);

	const response = new ImageResponse(element, { ...OG_IMAGE_SIZE, ...(fonts && { fonts }) });

	if (!cacheable) {
		response.headers.set("Cache-Control", "private, no-store");
		return response;
	}
	// 1 day in browsers; the Workers cache (keyed on the canonical URL, which
	// changes whenever the profile does) spares satori + resvg on repeat fetches.
	response.headers.set("Cache-Control", PUBLIC_CACHE_CONTROL);
	if (cache) waitUntil(cache.put(req.url, response.clone()));
	return response;
}
