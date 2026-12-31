// LinkDen service worker — root scope. Bump CACHE_VERSION when what is stored, or
// under which key, changes. A change to which answer is used keeps it, because a
// new one deletes every stored copy. The app version (`?v=` on the registration URL, from
// version.json via sw-register.tsx) rolls the cache on every release.
//
//   public /           → network-first (navigation preload), cached copy when the
//                        network or the server fails (5xx), then /offline. Only a
//                        200 render is stored, under one "/" key whatever the query
//                        (?fbclid=, ?utm_*…); a 5xx never replaces the good copy.
//   other navigations  → network-only, then /offline (never cache admin HTML)
//   /offline           → cached at install with the styles, scripts and fonts it
//                        needs, in a cache of its own that is never trimmed
//   /_next/static/*    → cache-first (content-hashed, immutable), capped
//   /api, /trpc, POST… → never touched (auth + data must always hit the network)
const CACHE_VERSION = "v7";
const hostname = new URL(self.location.href).hostname;
const IS_LOOPBACK = hostname === "localhost" || hostname === "[::1]" || /^127\./.test(hostname);
const APP_VERSION = (() => {
	try {
		return new URL(self.location.href).searchParams.get("v") || "0";
	} catch {
		return "0";
	}
})();
const CACHE_NAME = `linkden-${CACHE_VERSION}-${APP_VERSION}`;
const OFFLINE_CACHE_NAME = `${CACHE_NAME}-offline`;
const OFFLINE_URL = "/offline";
const HOME_KEY = "/";
// Hashed chunks from earlier deploys of the same release would otherwise pile up.
const MAX_STATIC_ENTRIES = 300;

/** Same-origin build files that the offline page's HTML asks for. */
function pageAssets(html) {
	const urls = new Set();
	for (const [, value] of html.matchAll(/\b(?:href|src)="([^"]+)"/g)) {
		const url = new URL(value.replaceAll("&amp;", "&"), self.location.href);
		if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/"))
			urls.add(url.href);
	}
	return [...urls];
}

/** The Latin font files in a stylesheet; the page has no text in the other alphabets. */
function latinFonts(css, cssUrl) {
	const urls = new Set();
	for (const [rule] of css.matchAll(/@font-face\s*{[^}]*}/g)) {
		const range = rule.match(/unicode-range:\s*([^;}]+)/i)?.[1];
		if (range && !/^U\+0{0,4}(?:-0{0,2}FF|\?\?)/i.test(range)) continue;
		const file = rule.match(/url\(\s*["']?([^"')]+)/)?.[1];
		if (!file || file.startsWith("data:")) continue;
		const url = new URL(file, cssUrl);
		if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/"))
			urls.add(url.href);
	}
	return [...urls];
}

/** The file that was asked for, from this site: no redirect, no other address, no partial answer. */
function isDirect(response, path) {
	if (response.status !== 200 || response.redirected) return false;
	// A response made by the browser itself has no address.
	if (!response.url) return true;
	const url = new URL(response.url);
	return url.origin === self.location.origin && url.pathname === path;
}

const isHtml = (response) => /^text\/html/i.test(response.headers.get("Content-Type") ?? "");

/** A whole page from this site, never data or plain text in its place. */
const isPage = (response, path) => isDirect(response, path) && isHtml(response);

/** A sign-in or error page can answer 200 in place of a build file. */
function isBuildFile(response, path) {
	return isDirect(response, path) && !isHtml(response);
}

async function precacheAsset(cache, url) {
	const response = await fetch(url);
	if (!isBuildFile(response, new URL(url).pathname)) return;
	const css = new URL(url).pathname.endsWith(".css") ? await response.clone().text() : "";
	await cache.put(url, response);
	await Promise.allSettled(latinFonts(css, url).map((font) => precacheAsset(cache, font)));
}

/**
 * The page is stored first and its assets after it. A missing asset costs some
 * polish; it must not cost the reader the page or block the new worker.
 */
async function precacheOffline() {
	const cache = await caches.open(OFFLINE_CACHE_NAME);
	const response = await fetch(new Request(OFFLINE_URL, { cache: "reload" }));
	// Failing here keeps the old worker and its good copy.
	if (!isPage(response, OFFLINE_URL))
		throw new Error(`Offline page answered ${response.status} from ${response.url || OFFLINE_URL}`);
	const html = await response.clone().text();
	await cache.put(OFFLINE_URL, response);
	await Promise.allSettled(pageAssets(html).map((url) => precacheAsset(cache, url)));
}

self.addEventListener("install", (event) => {
	event.waitUntil(precacheOffline().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		Promise.all([
			caches
				.keys()
				.then((keys) =>
					Promise.all(
						keys
							.filter(
								(key) =>
									key !== CACHE_NAME && key !== OFFLINE_CACHE_NAME && key.startsWith("linkden-"),
							)
							.map((key) => caches.delete(key)),
					),
				),
			// Start the navigation request while the worker boots instead of after.
			self.registration?.navigationPreload?.enable().catch(() => {}),
		]).then(() => self.clients.claim()),
	);
});

/** The preloaded navigation response when there is one, else a normal fetch. */
async function networkFirst(event) {
	try {
		const preloaded = await event.preloadResponse;
		if (preloaded) return preloaded;
	} catch {
		// Preload failed or unsupported — fall through to fetch.
	}
	return fetch(event.request);
}

async function trimStatic(cache) {
	const keys = await cache.keys();
	const statics = keys.filter((req) => new URL(req.url).pathname.startsWith("/_next/static/"));
	const excess = statics.length - MAX_STATIC_ENTRIES;
	// cache.keys() is in insertion order — drop the oldest.
	for (let i = 0; i < excess; i++) await cache.delete(statics[i]);
}

// Every read names its cache: another app on this address may have stored the same path.
const offlinePage = () => caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE_NAME });
// A failed read counts as no copy, so the visitor still gets the server's answer.
const homeCopy = () => caches.match(HOME_KEY, { cacheName: CACHE_NAME }).catch(() => undefined);

self.addEventListener("fetch", (event) => {
	// Local previews use mutable development chunk URLs, so an old worker must pass them through.
	if (IS_LOOPBACK) return;
	const { request } = event;
	if (request.method !== "GET") return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	if (url.pathname.startsWith("/api") || url.pathname.startsWith("/trpc")) return;

	if (request.mode === "navigate") {
		if (url.pathname !== "/") {
			event.respondWith(networkFirst(event).catch(offlinePage));
			return;
		}
		event.respondWith(
			networkFirst(event)
				.then(async (response) => {
					// A 200 only: the API-outage render is a 500 and must not replace the
					// last good copy that offline visits fall back to.
					if (isPage(response, HOME_KEY)) {
						const clone = response.clone();
						event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(HOME_KEY, clone)));
					}
					// The server failed: the last good copy helps the visitor more than its error page.
					return (response.status >= 500 && (await homeCopy())) || response;
				})
				.catch(async () => (await homeCopy()) || offlinePage()),
		);
		return;
	}

	if (url.pathname.startsWith("/_next/static/")) {
		event.respondWith(
			(async () => {
				const cached =
					(await caches.match(request, { cacheName: CACHE_NAME })) ||
					(await caches.match(request, { cacheName: OFFLINE_CACHE_NAME }));
				if (cached) return cached;
				const response = await fetch(request);
				if (isBuildFile(response, url.pathname)) {
					const clone = response.clone();
					event.waitUntil(
						caches
							.open(CACHE_NAME)
							.then((cache) => cache.put(request, clone).then(() => trimStatic(cache))),
					);
				}
				return response;
			})(),
		);
	}
	// Everything else: network only.
});
