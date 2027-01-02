// @vitest-environment node

import { readFile } from "node:fs/promises";
import path from "node:path";
import { getContrastRatio } from "@linkden/ui/color-contrast";
import { findThemePreset } from "@linkden/ui/themes";
import { OG_TEMPLATE_IDS, THEME_PRESET_NAMES } from "@linkden/validators/settings-registry";
import { NextRequest } from "next/server";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canonicalOgSearch, normalizeOgParams, ogContentFromPage, ogImagePath } from "../og-params";
import {
	loadOgFonts,
	OG_FONT_FILES,
	OG_IMAGE_SIZE,
	ogPalette,
	renderOgTemplate,
} from "../og-template";

const api = vi.hoisted(() => ({
	page: vi.fn(),
	session: vi.fn(),
	limit: vi.fn(),
	asset: vi.fn(),
	rendered: [] as { element: ReactElement; options: unknown }[],
}));
vi.mock("next/og", () => ({
	ImageResponse: class extends Response {
		constructor(element: ReactElement, options: unknown) {
			super("Mock image", { headers: { "Content-Type": "image/png" } });
			api.rendered.push({ element, options });
		}
	},
}));
vi.mock("@opennextjs/cloudflare", () => ({
	getCloudflareContext: () => ({
		env: { RL_OG: { limit: api.limit }, ASSETS: { fetch: api.asset } },
		ctx: {
			waitUntil: (promise: Promise<unknown>) => {
				void promise;
			},
		},
	}),
}));
vi.mock("@/lib/public-page", () => ({ getPublicPage: api.page }));
vi.mock("@/lib/server-api", () => ({ apiFetch: api.session }));
const readFont = async (file: string) =>
	new Uint8Array(await readFile(path.join(process.cwd(), "apps/web/public/og-fonts", file))).buffer;
const { GET } = await import("../../app/og/route");

const origin = "https://profile.example.test";
const page = {
	profile: { name: "Stored <b>Wolf</b>", bio: "Stored bio", image: null },
	settings: { customPrimary: "#123456", themePreset: "default" },
};
const query = (template = "minimal") =>
	normalizeOgParams(
		new URLSearchParams({ template, name: "Query Name", bio: "Query bio", theme: "#abcdef" }),
	);
const request = (template = "minimal", cookie?: string) =>
	new NextRequest(
		`${origin}/og?${canonicalOgSearch(query(template), "")}`,
		cookie ? { headers: { cookie } } : undefined,
	);
/** The address the page itself names for its stored profile. */
const storedRequest = (template = "minimal", cookie?: string) =>
	new NextRequest(
		`${origin}${ogImagePath(ogContentFromPage(page, template, origin, new Set([origin])))}`,
		cookie ? { headers: { cookie } } : undefined,
	);
beforeEach(() => {
	api.rendered.length = 0;
	api.page.mockReset().mockResolvedValue(page);
	api.limit.mockReset().mockResolvedValue({ success: true });
	api.session.mockReset().mockResolvedValue(new Response(JSON.stringify({ session: null })));
	api.asset
		.mockReset()
		.mockImplementation(
			async (url: string) =>
				new Response(await readFont(new URL(url).pathname.replace("/og-fonts/", ""))),
		);
	vi.stubGlobal("caches", undefined);
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe("share image fonts", () => {
	// First in the file: the route keeps loaded fonts for the life of its module.
	it("falls back to the bundled face, uncached, when the font assets cannot be read", async () => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		api.asset.mockImplementation(async () => new Response("Not found", { status: 404 }));
		const response = await GET(request());
		expect(response.status).toBe(200);
		expect(api.rendered[0]!.options).toEqual(OG_IMAGE_SIZE);
		expect(response.headers.get("Cache-Control")).toBe("private, no-store");
		log.mockRestore();
	});

	/** The route with nothing cached yet: it keeps loaded fonts for the life of its module. */
	const freshRoute = async () => {
		vi.resetModules();
		return import("../../app/og/route");
	};

	it("reads from disk in development, not the ASSETS binding or the request's origin", async () => {
		vi.stubEnv("NODE_ENV", "development");
		const expected = await loadOgFonts(readFont);
		// `next dev` runs in apps/web.
		const cwd = vi.spyOn(process, "cwd").mockReturnValue(path.join(process.cwd(), "apps/web"));
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		// The origin here is https, as behind a tunnel, where the dev server answers only http.
		const fetched = vi.fn();
		vi.stubGlobal("fetch", fetched);
		try {
			const route = await freshRoute();
			const response = await route.GET(storedRequest());
			const { fonts } = api.rendered[0]!.options as { fonts: unknown };
			expect(fonts).toEqual(expected);
			expect(fetched).not.toHaveBeenCalled();
			expect(api.asset).not.toHaveBeenCalled();
			expect(log).not.toHaveBeenCalled();
			expect(response.headers.get("Cache-Control")).toContain("public");
		} finally {
			cwd.mockRestore();
			log.mockRestore();
		}
	});

	it("reads only through the ASSETS binding in production, never from its own origin", async () => {
		vi.stubEnv("NODE_ENV", "production");
		const fetched = vi.fn();
		vi.stubGlobal("fetch", fetched);
		const route = await freshRoute();
		await route.GET(request());
		expect(api.asset).toHaveBeenCalledTimes(OG_FONT_FILES.length);
		// A missing file is not looked for anywhere else.
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		api.asset.mockImplementation(async () => new Response("Not found", { status: 404 }));
		const broken = await freshRoute();
		const response = await broken.GET(request());
		expect(api.rendered[1]!.options).toEqual(OG_IMAGE_SIZE);
		expect(response.headers.get("Cache-Control")).toBe("private, no-store");
		expect(fetched).not.toHaveBeenCalled();
		log.mockRestore();
	});

	it("gives the live card every shared font file, read once from the static assets", async () => {
		await GET(request());
		const { fonts } = api.rendered[0]!.options as { fonts: unknown };
		expect(fonts).toEqual(await loadOgFonts(readFont));
		expect(api.asset).toHaveBeenCalledTimes(OG_FONT_FILES.length);
		await GET(request("bold"));
		expect(api.asset).toHaveBeenCalledTimes(OG_FONT_FILES.length);
	});

	it("ships real static TrueType files", async () => {
		for (const { file } of OG_FONT_FILES)
			expect(Buffer.from(await readFont(file)).readUInt32BE(0)).toBe(0x00010000);
	});

	it("has a bold and a regular face in the family that fills missing letters", () => {
		const fallback = OG_FONT_FILES.filter(({ name }) => name === "Geist");
		expect(fallback.map(({ weight }) => weight)).toEqual([400, 700]);
	});
});

describe("share image colours", () => {
	const themes = [
		// Also the themes that are no longer offered: pages still use them.
		...THEME_PRESET_NAMES.flatMap((id) => findThemePreset(id)?.cssVars.light["--ld-primary"] ?? []),
		...["#fde047", "#ffffff", "#000000", "#808080", "#0d4d8c", "#00ff00"],
	];
	it.each(OG_TEMPLATE_IDS)("keeps %s text at 4.5:1 and marks at 3:1", (template) => {
		expect(THEME_PRESET_NAMES).toHaveLength(12);
		// Twelve preset colours and the six above: no preset is left out for lack of a primary.
		expect(themes).toHaveLength(18);
		for (const theme of themes) {
			const colors = ogPalette(template, theme);
			// Profile writes on its white card; its tinted page carries no text.
			const grounds = template === "gradient" ? [colors.ground, colors.groundEnd] : [colors.ground];
			for (const ground of grounds) {
				for (const text of [colors.ink, colors.soft, colors.label])
					expect(getContrastRatio(text, ground), `${theme} ${text}`).toBeGreaterThanOrEqual(4.5);
				expect(getContrastRatio(colors.mark, ground), theme).toBeGreaterThanOrEqual(3);
			}
		}
	});

	it("draws Bold's label in a readable tint of the default theme", () => {
		const { label, ground } = ogPalette("bold", "#091533");
		expect(getContrastRatio("#091533", ground)).toBeLessThan(1.2);
		expect(getContrastRatio(label, ground)).toBeGreaterThanOrEqual(4.5);
	});
});

describe("share image text sizes", () => {
	const markup = (template: string, name: string, bio: string) =>
		renderToStaticMarkup(
			renderOgTemplate(
				normalizeOgParams(new URLSearchParams({ template, name, bio, theme: "#123456" })),
				"",
			),
		);
	// A chat shows the card about a third as wide, so the three with room keep a larger bio.
	const bioSizes: Record<(typeof OG_TEMPLATE_IDS)[number], number[]> = {
		minimal: [40, 36, 32],
		gradient: [40, 36, 32],
		bold: [40, 36, 32],
		profile: [24, 24, 24], // One unbroken word this long always gives the compact card.
		doorway: [36, 30, 24],
	};
	it.each(OG_TEMPLATE_IDS)("steps %s down for long text inside a bounded box", (template) => {
		const sizes = (html: string) =>
			[...html.matchAll(/max-width:(\d+)px[^"]*?font-size:(\d+)px/g)].map((m) => Number(m[2]));
		const short = sizes(markup(template, "Wolf", ""));
		const long = [90, 180, 300].map((length) =>
			sizes(markup(template, "n".repeat(50), "b".repeat(length))),
		);
		expect(short).toHaveLength(1);
		for (const both of long) {
			expect(both).toHaveLength(2);
			expect(both[0]).toBeLessThan(short[0]!);
		}
		expect(long.map((both) => both[1])).toEqual(bioSizes[template]);
	});

	it("keeps one word from standing alone on the last line", () => {
		expect(markup("minimal", "Wolf", "a bio")).toContain("text-wrap:pretty");
		expect(markup("doorway", "Wolf", "a bio")).not.toContain("text-wrap:pretty");
	});

	it("draws Bold's label large enough for a chat", () => {
		expect(markup("bold", "Wolf", "")).toMatch(/font-size:30px[^>]*>LINKS</);
	});

	it("keeps Profile's large photo until the bio needs more lines than it has room for", () => {
		const bio =
			"Product designer and illustrator. I make calm interfaces, field guides and the occasional zine. ".repeat(
				3,
			);
		const large = (name: string, length: number, change = (text: string) => text) =>
			markup("profile", name, change(bio.slice(0, length))).includes("width:136px");
		expect(large("Rowan Ellis", 95)).toBe(true);
		for (const length of [80, 95])
			expect(markup("profile", "Rowan Ellis", bio.slice(0, length))).toContain("font-size:28px");
		expect(markup("profile", "Rowan Ellis", bio.slice(0, 45))).toContain("font-size:32px");
		expect(markup("profile", "Rowan Ellis", bio.slice(0, 160))).toContain("font-size:30px");
		expect(large("Alexandra Montgomery-Wolfe", 95)).toBe(true);
		expect(large("Rowan Ellis", 200)).toBe(false);
		// Capitals are wider, and a name that may take three lines leaves less room.
		expect(large("Rowan Ellis", 125)).toBe(true);
		expect(large("Rowan Ellis", 125, (text) => text.toUpperCase())).toBe(false);
		expect(large("W".repeat(32), 125)).toBe(false);
	});
});

it.each(["profile", "doorway"] as const)(
	"share cards use the same initials as the page (%s)",
	(template) => {
		const { params } = ogContentFromPage(
			{ ...page, profile: { ...page.profile, name: "Ada King Lovelace" } },
			template,
			origin,
			new Set([origin]),
		);
		expect(renderToStaticMarkup(renderOgTemplate(params, ""))).toContain(">AL</div>");
	},
);

describe("shared OG templates and live route preservation", () => {
	it.each(OG_TEMPLATE_IDS)(
		"uses the exact shared %s presentation for anonymous stored content",
		async (template) => {
			const response = await GET(request(template));
			expect(response.status).toBe(200);
			expect(api.rendered).toHaveLength(1);
			const expected = ogContentFromPage(page, template, origin, new Set([origin]));
			const markup = renderToStaticMarkup(api.rendered[0]!.element);
			expect(markup).toBe(renderToStaticMarkup(renderOgTemplate(expected.params, "")));
			expect(markup).toContain("Stored &lt;b&gt;Wolf&lt;/b&gt;");
			expect(markup).not.toContain("Query Name");
			expect(markup).not.toMatch(/linkden/i);
			expect(markup).not.toContain("<b>Wolf</b>");
			expect(api.rendered[0]!.options).toMatchObject(OG_IMAGE_SIZE);
			expect(response.headers.get("Cache-Control")).toBe("private, no-store");
			const own = await GET(storedRequest(template));
			expect(own.headers.get("Cache-Control")).toContain("s-maxage=604800");
		},
	);

	it("keeps a card only under the address that names it", async () => {
		const put = vi.fn(async () => {});
		vi.stubGlobal("caches", { default: { match: async () => undefined, put } });
		const image = "/api/images/avatars/1.png";
		const named = (name: string, avatar = image) => ({
			...page,
			profile: { ...page.profile, name, image: avatar },
		});
		// The page names the photo on the site's own address, which can differ from the request's.
		vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.example.test");
		const address = (stored: typeof page) =>
			`${origin}${ogImagePath(ogContentFromPage(stored, "profile", "https://site.example.test", new Set(["https://site.example.test"])))}`;
		const ask = async (stored: unknown, url: string) => {
			api.page.mockResolvedValue(stored);
			// Each call reads the avatar again, and a Response can be read once.
			api.session.mockImplementation(
				async () => new Response("png", { headers: { "Content-Type": "image/png" } }),
			);
			return (await GET(new NextRequest(url))).headers.get("Cache-Control");
		};
		const old = address(named("Old") as never);
		expect(await ask(named("New"), old)).toBe("private, no-store");
		expect(await ask(named("Old", "/api/images/avatars/2.png"), old)).toBe("private, no-store");
		expect(put).not.toHaveBeenCalled();
		expect(await ask(named("Old"), old)).toContain("s-maxage=604800");
		expect(put).toHaveBeenCalledOnce();
	});

	it("canonicalizes before auth, database or rendering work", async () => {
		const response = await GET(new NextRequest(`${origin}/og`));
		expect(response.status).toBe(307);
		expect(api.page).not.toHaveBeenCalled();
		expect(api.session).not.toHaveBeenCalled();
		expect(api.limit).not.toHaveBeenCalled();
		expect(api.rendered).toEqual([]);
	});

	it("requires a validated session before rendering uncached query-supplied preview content", async () => {
		const response = await GET(storedRequest("bold", "better-auth.session_token=forged"));
		expect(renderToStaticMarkup(api.rendered[0]!.element)).toContain(
			"Stored &lt;b&gt;Wolf&lt;/b&gt;",
		);
		expect(response.headers.get("Cache-Control")).toContain("public");
		api.rendered.length = 0;
		api.page.mockClear();
		api.session.mockResolvedValue(new Response(JSON.stringify({ session: { id: "valid" } })));
		const preview = await GET(request("bold", "better-auth.session_token=valid"));
		expect(renderToStaticMarkup(api.rendered[0]!.element)).toContain("Query Name");
		expect(preview.headers.get("Cache-Control")).toBe("private, no-store");
		expect(api.page).not.toHaveBeenCalled();
	});

	it("keeps the existing limiter and cache-hit bypass", async () => {
		api.limit.mockResolvedValue({ success: false });
		expect((await GET(request())).status).toBe(429);
		expect(api.page).not.toHaveBeenCalled();
		expect(api.rendered).toEqual([]);
		api.limit.mockClear();
		vi.stubGlobal("caches", {
			default: { match: vi.fn(async () => new Response("Cached image")) },
		});
		expect(await (await GET(request())).text()).toBe("Cached image");
		expect(api.limit).not.toHaveBeenCalled();
		expect(api.rendered).toEqual([]);
	});
});
