// @vitest-environment node

import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ogContentFromPage, ogImagePath } from "../og-params";

const api = vi.hoisted(() => ({
	page: vi.fn(),
	image: vi.fn(),
	rendered: [] as ReactElement[],
}));
vi.mock("next/og", () => ({
	ImageResponse: class extends Response {
		constructor(element: ReactElement) {
			super("Mock image", { headers: { "Content-Type": "image/png" } });
			api.rendered.push(element);
		}
	},
}));
vi.mock("@opennextjs/cloudflare", () => ({
	getCloudflareContext: () => ({
		env: {
			RL_OG: { limit: async () => ({ success: true }) },
			ASSETS: {
				fetch: async (url: string) =>
					new Response(
						new Uint8Array(
							await readFile(path.join(process.cwd(), "apps/web/public", new URL(url).pathname)),
						),
					),
			},
		},
		ctx: { waitUntil: (promise: Promise<unknown>) => void promise },
	}),
}));
vi.mock("@/lib/public-page", () => ({ getPublicPage: api.page }));
vi.mock("@/lib/server-api", () => ({
	apiFetch: async (pathname: string) =>
		pathname.startsWith("/api/images/")
			? api.image(pathname)
			: new Response(JSON.stringify({ session: null })),
}));
const { GET } = await import("../../app/og/route");

const origin = "https://profile.example.test";
const put = vi.fn(async (_url: string, _response: Response) => {});

/** The Profile card for a stored profile, asked for under the URL the page itself links to. */
async function card(profile: { name?: string; bio?: string; image?: string }) {
	const page = {
		profile: { name: "Wolf", bio: "Links", image: null, ...profile },
		settings: { customPrimary: "#123456", seoOgTemplate: "profile" },
	};
	api.page.mockResolvedValue(page);
	const content = ogContentFromPage(page, null, origin, new Set([origin]));
	const response = await GET(new NextRequest(`${origin}${ogImagePath(content)}`));
	return { response, markup: renderToStaticMarkup(api.rendered.at(-1)!) };
}

beforeEach(() => {
	api.rendered.length = 0;
	api.image.mockReset();
	put.mockClear();
	vi.stubGlobal("caches", { default: { match: async () => undefined, put } });
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe("share image avatar", () => {
	const image = "/api/images/avatar/a.png";
	const png = new Uint8Array([1, 2, 3]);

	it("draws the stored upload from the API as a data: URL", async () => {
		api.image.mockResolvedValue(new Response(png, { headers: { "Content-Type": "image/png" } }));
		const { response, markup } = await card({ image });
		expect(api.image).toHaveBeenCalledExactlyOnceWith(image);
		expect(markup).toContain(`data:image/png;base64,${Buffer.from(png).toString("base64")}`);
		expect(response.headers.get("Cache-Control")).toContain("s-maxage=604800");
		expect(put).toHaveBeenCalledOnce();
	});

	it("never fetches an avatar on another origin", async () => {
		const { markup } = await card({ image: "https://evil.example/api/images/avatar/a.png" });
		expect(api.image).not.toHaveBeenCalled();
		expect(markup).not.toContain("<img");
	});

	it.each(["image/webp", "text/html"])("falls back to initials for %s", async (type) => {
		api.image.mockResolvedValue(new Response(png, { headers: { "Content-Type": type } }));
		const { response, markup } = await card({ image });
		expect(markup).not.toContain("<img");
		expect(response.headers.get("Cache-Control")).toContain("public");
	});

	it.each([
		["a 503", () => Promise.resolve(new Response("Down", { status: 503 }))],
		["a 429", () => Promise.resolve(new Response("Slow down", { status: 429 }))],
		["a thrown error", () => Promise.reject(new Error("No binding"))],
	])("does not keep the initials card after %s", async (_, answer) => {
		api.image.mockImplementation(answer);
		const { response, markup } = await card({ image });
		expect(response.status).toBe(200);
		expect(markup).not.toContain("<img");
		expect(response.headers.get("Cache-Control")).toBe("private, no-store");
		expect(put).not.toHaveBeenCalled();
	});

	it("keeps the initials card when the avatar is gone for good", async () => {
		api.image.mockResolvedValue(new Response("Not found", { status: 404 }));
		const { response } = await card({ image });
		expect(response.headers.get("Cache-Control")).toContain("public");
		expect(put).toHaveBeenCalledOnce();
	});
});

describe("share image text", () => {
	it("draws the site's letter for a name of only an emoji", async () => {
		const { markup } = await card({ name: "🐺" });
		expect(markup).toContain(">profile.example.test</div>");
		expect(markup).toContain(">P</div>");
		expect(markup).not.toContain("🐺");
	});

	it("takes the initials from the part of the name the fonts can draw", async () => {
		const { markup } = await card({ name: "東京 Ada Lovelace" });
		expect(markup).toContain(">AL</div>");
		expect(markup).not.toContain("東");
	});

	it("gives the renderer no text it would fetch glyphs for", async () => {
		const { response, markup } = await card({ name: "東京 🐺", bio: "Streamer 🐺" });
		expect(markup).toContain(">profile.example.test</div>");
		expect(markup).toContain(">Streamer</div>");
		expect(markup).not.toMatch(/[東京🐺]/u);
		expect(response.headers.get("Cache-Control")).toContain("public");
	});
});

describe("share image canonical redirect", () => {
	it("stays on this origin and is not redirected again", async () => {
		api.page.mockResolvedValue(null);
		const first = await GET(new NextRequest(`${origin}/og?name=Wolf&extra=1`));
		expect(first.status).toBe(307);
		const location = new URL(first.headers.get("Location")!);
		expect([location.origin, location.pathname]).toEqual([origin, "/og"]);
		expect((await GET(new NextRequest(location))).status).toBe(200);
	});
});
