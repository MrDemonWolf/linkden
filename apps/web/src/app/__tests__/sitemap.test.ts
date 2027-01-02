import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const SITE_URL = "https://links.example.test";

// The env module validates at import time, so the vars must be set first.
beforeAll(() => {
	process.env.NEXT_PUBLIC_SERVER_URL = "https://api.example.test";
	process.env.NEXT_PUBLIC_SITE_URL = SITE_URL;
});
afterEach(() => vi.unstubAllEnvs());

describe("sitemap + robots", () => {
	it("sitemap lists NEXT_PUBLIC_SITE_URL and claims no change date", async () => {
		const { default: sitemap } = await import("../sitemap");
		expect(sitemap()).toEqual([{ url: SITE_URL }]);
	});

	it("robots points at an absolute sitemap under the site origin", async () => {
		const { default: robots } = await import("../robots");
		const result = robots();
		expect(result.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
		expect(JSON.stringify(result)).not.toContain("example.com");
	});

	it("robots lets crawlers fetch uploaded images and the noindex of the editor and the contact card, not the rest of the API", async () => {
		const { default: robots } = await import("../robots");
		expect(robots().rules).toEqual([
			{
				userAgent: "*",
				allow: ["/", "/api/images/", "/api/vcard"],
				disallow: ["/api/", "/trpc/"],
			},
		]);
	});

	it("a split editor host advertises no sitemap and blocks no crawl", async () => {
		vi.stubEnv("LINKDEN_SERVING_MODE", "split");
		const { default: robots } = await import("../robots");
		const { default: sitemap } = await import("../sitemap");
		expect(robots()).toEqual({ rules: [{ userAgent: "*", allow: "/" }] });
		expect(sitemap()).toEqual([]);
	});
});
