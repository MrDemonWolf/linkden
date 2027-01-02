import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

const CACHE = "linkden-v7-1.2.3";
const OFFLINE_CACHE = `${CACHE}-offline`;

/** A response as the browser hands it over, with the address that finally answered. */
function answeredBy(url: string, { redirected = false, ...init }: ResponseInit & Redirect = {}) {
	const response = new Response("body", init);
	Object.defineProperties(response, { url: { value: url }, redirected: { value: redirected } });
	return response;
}
interface Redirect {
	redirected?: boolean;
}
/** A page answer. Without a type, `new Response("…")` is plain text. */
const page = (body = "ok") =>
	new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });

describe("service worker navigation policy", () => {
	const handlers = new Map<string, Handler>();
	const cache = {
		add: vi.fn(),
		put: vi.fn(async () => {}),
		keys: vi.fn(async (): Promise<{ url: string }[]> => []),
		delete: vi.fn(),
	};
	const caches = {
		open: vi.fn(async () => cache),
		match: vi.fn(
			async (_key?: unknown, _options?: { cacheName?: string }): Promise<Response | undefined> =>
				new Response("offline"),
		),
		keys: vi.fn(async () => ["linkden-v2", "unrelated-cache"]),
		delete: vi.fn(async () => true),
	};
	const fetch = vi.fn(async (_input?: unknown) => page());
	const skipWaiting = vi.fn();

	function loadWorker(origin = "https://linkden.test") {
		handlers.clear();
		vi.clearAllMocks();
		const source = readFileSync(resolve(process.cwd(), "apps/web/public/sw.js"), "utf8");
		runInNewContext(source, {
			Request: class extends Request {
				// A worker resolves relative addresses against its own; Node's Request cannot.
				constructor(input: string, init?: RequestInit) {
					super(new URL(input, origin), init);
				}
			},
			Response,
			URL,
			caches,
			fetch,
			self: {
				location: { origin, href: `${origin}/sw.js?v=1.2.3` },
				clients: { claim: vi.fn() },
				skipWaiting,
				addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
			},
		});
	}
	beforeEach(() => loadWorker());

	it.each([
		"http://localhost:3001",
		"http://127.0.0.1:3001",
		"http://127.1.2.3:3001",
		"http://[::1]:3001",
	])("never intercepts mutable local assets at %s", (origin) => {
		loadWorker(origin);
		const respondWith = vi.fn();
		handlers.get("fetch")?.({
			request: { method: "GET", url: `${origin}/_next/static/chunks/dev.js` },
			respondWith,
		});
		expect(respondWith).not.toHaveBeenCalled();
		expect(caches.match).not.toHaveBeenCalled();
	});

	it("caches only the public root navigation", async () => {
		const waitUntil = vi.fn();
		const respondWith = vi.fn();
		handlers.get("fetch")?.({
			request: { method: "GET", mode: "navigate", url: "https://linkden.test/" },
			respondWith,
			waitUntil,
		});
		await respondWith.mock.calls[0]?.[0];

		expect(cache.put).toHaveBeenCalledOnce();
		expect(waitUntil).toHaveBeenCalledOnce();
	});

	it("never caches or replays an admin navigation", async () => {
		fetch.mockRejectedValueOnce(new Error("offline"));
		const respondWith = vi.fn();
		handlers.get("fetch")?.({
			request: { method: "GET", mode: "navigate", url: "https://linkden.test/admin/links" },
			respondWith,
			waitUntil: vi.fn(),
		});
		await respondWith.mock.calls[0]?.[0];

		expect(cache.put).not.toHaveBeenCalled();
		expect(caches.match).toHaveBeenCalledWith("/offline", { cacheName: OFFLINE_CACHE });
		expect(caches.match).not.toHaveBeenCalledWith(
			expect.objectContaining({ url: "https://linkden.test/admin/links" }),
		);
	});

	it("deletes the previous LinkDen cache during activation", async () => {
		let activation: Promise<unknown> | undefined;
		handlers.get("activate")?.({
			waitUntil: (promise: Promise<unknown>) => (activation = promise),
		});
		await activation;

		expect(caches.delete).toHaveBeenCalledWith("linkden-v2");
		expect(caches.delete).not.toHaveBeenCalledWith("unrelated-cache");
	});

	async function navigate(url: string, extra: Record<string, unknown> = {}, mode = "navigate") {
		const waitUntil = vi.fn();
		const respondWith = vi.fn();
		handlers.get("fetch")?.({
			request: { method: "GET", mode, url },
			respondWith,
			waitUntil,
			...extra,
		});
		const response = await respondWith.mock.calls[0]?.[0];
		await Promise.all(waitUntil.mock.calls.map((c) => c[0]));
		return response as Response;
	}

	it("stores the home page under one key whatever the query string", async () => {
		await navigate("https://linkden.test/?fbclid=abc&utm_source=ig");
		expect(cache.put).toHaveBeenCalledWith("/", expect.any(Response));
	});

	it("answers an outage (5xx) with the last good copy and never replaces that copy", async () => {
		const stored = page("last good copy");
		caches.match.mockResolvedValueOnce(stored);
		fetch.mockResolvedValueOnce(new Response("Couldn't load this page", { status: 500 }));
		expect(await navigate("https://linkden.test/?fbclid=abc")).toBe(stored);
		expect(caches.match).toHaveBeenCalledWith("/", { cacheName: CACHE });
		expect(cache.put).not.toHaveBeenCalled();
	});

	it("shows the error page in an outage when no copy is stored", async () => {
		caches.match.mockResolvedValueOnce(undefined);
		const failed = new Response("Couldn't load this page", { status: 500 });
		fetch.mockResolvedValueOnce(failed);
		expect(await navigate("https://linkden.test/")).toBe(failed);
		expect(cache.put).not.toHaveBeenCalled();
	});

	it("shows the error page in an outage when the stored copy cannot be read", async () => {
		caches.match.mockRejectedValue(new Error("storage failed"));
		const failed = new Response("Couldn't load this page", { status: 500 });
		fetch.mockResolvedValueOnce(failed);
		const answer = navigate("https://linkden.test/").finally(() =>
			caches.match.mockImplementation(async () => new Response("offline")),
		);
		expect(await answer).toBe(failed);
	});

	it("passes a 404 or 429 on, without the stored copy", async () => {
		for (const status of [404, 429]) {
			const refused = new Response("no", { status });
			fetch.mockResolvedValueOnce(refused);
			expect(await navigate("https://linkden.test/")).toBe(refused);
		}
		expect(caches.match).not.toHaveBeenCalled();
	});

	it('keeps the saved home page when "/" answers with data', async () => {
		const data = answeredBy("https://linkden.test/", {
			headers: { "Content-Type": "application/json" },
		});
		fetch.mockResolvedValueOnce(data);
		expect(await navigate("https://linkden.test/")).toBe(data);
		expect(cache.put).not.toHaveBeenCalled();
	});

	it.each([
		{ url: "https://linkden.test/admin/links", redirected: true },
		{ url: "https://linkden.test/admin/login", redirected: false },
		{ url: "https://another.test/", redirected: false },
	])(
		"does not cache a root response that resolves outside the public root: %s",
		async ({ url, redirected }) => {
			const response = page("private destination");
			Object.defineProperties(response, { url: { value: url }, redirected: { value: redirected } });
			fetch.mockResolvedValueOnce(response);
			expect(await navigate("https://linkden.test/")).toBe(response);
			expect(cache.put).not.toHaveBeenCalled();
		},
	);

	it("serves the cached home page offline, ignoring the query", async () => {
		fetch.mockRejectedValueOnce(new Error("offline"));
		await navigate("https://linkden.test/?utm_campaign=x");
		expect(caches.match).toHaveBeenCalledWith("/", { cacheName: CACHE });
	});

	it("uses the navigation preload response instead of a second fetch", async () => {
		const preloaded = page("preloaded");
		await navigate("https://linkden.test/", { preloadResponse: Promise.resolve(preloaded) });
		expect(fetch).not.toHaveBeenCalled();
		expect(cache.put).toHaveBeenCalledOnce();
	});

	it("names its cache after the release so each deploy starts clean", async () => {
		let activation: Promise<unknown> | undefined;
		caches.keys.mockResolvedValueOnce([
			"linkden-v6-1.2.3",
			"linkden-v7-1.2.2",
			"linkden-v7-1.2.2-offline",
			"linkden-v7-1.2.3",
			"linkden-v7-1.2.3-offline",
		]);
		handlers.get("activate")?.({
			waitUntil: (promise: Promise<unknown>) => (activation = promise),
		});
		await activation;
		expect(caches.delete.mock.calls.flat()).toEqual([
			"linkden-v6-1.2.3",
			"linkden-v7-1.2.2",
			"linkden-v7-1.2.2-offline",
		]);
	});

	it.each([
		["the API", { method: "GET", url: "https://linkden.test/api/health" }],
		["tRPC", { method: "GET", url: "https://linkden.test/trpc/public.getPage" }],
		["a form post", { method: "POST", mode: "navigate", url: "https://linkden.test/" }],
		["another site", { method: "GET", url: "https://other.test/_next/static/x.js" }],
	])("never touches %s", (_, request) => {
		const respondWith = vi.fn();
		handlers.get("fetch")?.({ request, respondWith, waitUntil: vi.fn() });
		expect(respondWith).not.toHaveBeenCalled();
		expect(caches.match).not.toHaveBeenCalled();
	});

	describe("what another app on this address stored", () => {
		const stored = (copies: Record<string, string>) =>
			caches.match.mockImplementation(async (_key, options) => {
				if (!options?.cacheName) return new Response("stale");
				const copy = copies[options.cacheName];
				return copy ? new Response(copy) : undefined;
			});
		afterEach(() => caches.match.mockImplementation(async () => new Response("offline")));

		it("is never served as the offline page or the home page", async () => {
			stored({ [CACHE]: "home", [OFFLINE_CACHE]: "offline page" });
			fetch.mockRejectedValueOnce(new Error("offline"));
			expect(await (await navigate("https://linkden.test/old")).text()).toBe("offline page");
			fetch.mockRejectedValueOnce(new Error("offline"));
			expect(await (await navigate("https://linkden.test/")).text()).toBe("home");
			stored({ [OFFLINE_CACHE]: "offline page" });
			fetch.mockRejectedValueOnce(new Error("offline"));
			expect(await (await navigate("https://linkden.test/")).text()).toBe("offline page");
		});

		it("is never served as a build file", async () => {
			const file = "https://linkden.test/_next/static/chunks/app.js";
			stored({ [CACHE]: "release copy", [OFFLINE_CACHE]: "offline copy" });
			expect(await (await navigate(file, {}, "no-cors")).text()).toBe("release copy");
			stored({ [OFFLINE_CACHE]: "offline copy" });
			expect(await (await navigate(file, {}, "no-cors")).text()).toBe("offline copy");
			expect(fetch).not.toHaveBeenCalled();
		});
	});

	describe("build files", () => {
		const file = "https://linkden.test/_next/static/chunks/app.js";
		beforeEach(() => caches.match.mockImplementation(async () => undefined));
		afterEach(() => caches.match.mockImplementation(async () => new Response("offline")));

		it("are stored under the release once they arrive", async () => {
			const response = answeredBy(file, { headers: { "Content-Type": "text/javascript" } });
			fetch.mockResolvedValueOnce(response);
			expect(await navigate(file, {}, "no-cors")).toBe(response);
			expect(caches.open).toHaveBeenCalledWith(CACHE);
			expect(cache.put).toHaveBeenCalledOnce();
		});

		it.each([
			["a missing file", answeredBy(file, { status: 404 })],
			["a page in its place", answeredBy(file, { headers: { "Content-Type": "text/html" } })],
			["a redirect", answeredBy(file, { redirected: true })],
			["another site", answeredBy("https://gate.test/_next/static/chunks/app.js")],
		])("are returned but not stored when the answer is %s", async (_, response) => {
			fetch.mockResolvedValueOnce(response);
			expect(await navigate(file, {}, "no-cors")).toBe(response);
			expect(cache.put).not.toHaveBeenCalled();
		});

		it("drops the oldest one past 300", async () => {
			const keys = Array.from({ length: 301 }, (_, i) => ({
				url: `https://linkden.test/_next/static/chunks/${i}.js`,
			}));
			fetch.mockResolvedValueOnce(
				answeredBy(file, { headers: { "Content-Type": "text/javascript" } }),
			);
			cache.keys.mockResolvedValueOnce([{ url: "https://linkden.test/" }, ...keys]);
			await navigate(file, {}, "no-cors");
			expect(cache.delete.mock.calls).toEqual([[keys[0]]]);
		});
	});

	describe("installing the offline page", () => {
		const origin = "https://linkden.test";
		const styled = `<link rel="stylesheet" href="/_next/static/chunks/app.css?dpl=1&amp;x=2">
			<script src="/_next/static/chunks/app.js"></script><script src="https://other.test/_next/static/x.js"></script>
			<link rel="icon" href="/logo.svg"><a href="">Try again</a>`;
		const css = `@font-face{font-family:Roboto;src:url(../media/latin.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131}
			@font-face{font-family:Roboto;src:url(../media/minified.woff2);unicode-range:U+??,U+131}
			@font-face{font-family:Roboto;src:url(../media/latin-ext.woff2);unicode-range:U+0100-02BA}
			@font-face{font-family:Fallback;src:local("Arial")}
			@font-face{font-family:Public;src:url(/fonts/public.woff2)}`;

		async function install(files: Record<string, string>, failing: string[] = []) {
			fetch.mockImplementation(async (input: unknown) => {
				const url = new URL(input instanceof Request ? input.url : String(input), origin);
				const path = url.pathname + url.search;
				if (failing.includes(path)) throw new Error("network");
				if (!(path in files)) return new Response("missing", { status: 404 });
				return path === "/offline" ? page(files[path]) : new Response(files[path]);
			});
			let installed: Promise<unknown> | undefined;
			handlers.get("install")?.({
				waitUntil: (promise: Promise<unknown>) => (installed = promise),
			});
			await installed;
			return (cache.put.mock.calls as unknown as [string][]).map(([key]) =>
				key.replace(origin, ""),
			);
		}
		afterEach(() => fetch.mockImplementation(async () => page()));

		it("stores the page, its styles and scripts, and only the Latin fonts", async () => {
			const stored = await install({
				"/offline": styled,
				"/_next/static/chunks/app.css?dpl=1&x=2": css,
				"/_next/static/chunks/app.js": "js",
				"/_next/static/media/latin.woff2": "font",
				"/_next/static/media/minified.woff2": "font",
				"/_next/static/media/latin-ext.woff2": "font",
			});
			expect(stored[0]).toBe("/offline");
			expect([...stored].sort()).toEqual([
				"/_next/static/chunks/app.css?dpl=1&x=2",
				"/_next/static/chunks/app.js",
				"/_next/static/media/latin.woff2",
				"/_next/static/media/minified.woff2",
				"/offline",
			]);
			expect(caches.open).toHaveBeenCalledWith("linkden-v7-1.2.3-offline");
			expect(skipWaiting).toHaveBeenCalledOnce();
		});

		it("stores the page when it names no assets", async () => {
			expect(await install({ "/offline": "<h1>Can't reach this page</h1>" })).toEqual(["/offline"]);
			expect(skipWaiting).toHaveBeenCalledOnce();
		});

		it("still stores the page and the rest when one asset is missing and one fails", async () => {
			const stored = await install(
				{ "/offline": styled, "/_next/static/chunks/app.css?dpl=1&x=2": css },
				["/_next/static/chunks/app.js"],
			);
			expect(stored).toEqual(["/offline", "/_next/static/chunks/app.css?dpl=1&x=2"]);
			expect(skipWaiting).toHaveBeenCalledOnce();
		});

		it("keeps the old worker when the page itself cannot be read", async () => {
			await expect(install({})).rejects.toThrow("Offline page answered 404");
			expect(cache.put).not.toHaveBeenCalled();
			expect(skipWaiting).not.toHaveBeenCalled();
		});

		it.each([
			[
				"a sign-in page answers instead",
				{ redirected: true, headers: { "Content-Type": "text/html" } },
			],
			["/offline answers with data", { headers: { "Content-Type": "application/json" } }],
		])("keeps the old worker when %s", async (_, answer) => {
			fetch.mockResolvedValueOnce(answeredBy(`${origin}/offline`, answer));
			let installed: Promise<unknown> | undefined;
			handlers.get("install")?.({
				waitUntil: (promise: Promise<unknown>) => (installed = promise),
			});
			await expect(installed).rejects.toThrow("Offline page answered 200");
			expect(cache.put).not.toHaveBeenCalled();
			expect(skipWaiting).not.toHaveBeenCalled();
		});
	});
});
