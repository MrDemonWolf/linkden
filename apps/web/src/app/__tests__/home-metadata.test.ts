import { resolvePublicPageSettings } from "@linkden/validators/public-settings";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getPublicPage = vi.hoisted(() => {
	process.env.NEXT_PUBLIC_SERVER_URL = "https://links.example.test";
	process.env.NEXT_PUBLIC_SITE_URL = "https://links.example.test";
	return vi.fn();
});
vi.mock("@/lib/public-page", () => ({ getPublicPage, getPublicPageResult: vi.fn() }));
const saved = vi.hoisted(() => ({ mode: undefined as string | undefined }));
vi.mock("next/headers", () => ({
	cookies: async () => ({ get: () => saved.mode && { value: saved.mode } }),
	headers: async () => new Headers(),
}));

// Loaded once, outside the per-test time limit: it brings the whole page along.
const { generateMetadata, generateViewport } = await import("../page");

const page = (
	settings: Record<string, string>,
	profile: { name?: string; bio?: string | null } = {},
) => ({
	profile: { name: "Ada", bio: "Engineer", image: null, ...profile },
	settings: resolvePublicPageSettings(settings, false),
});

beforeEach(() => {
	getPublicPage.mockReset();
	saved.mode = undefined;
});

describe("the browser bar's color", () => {
	it("is the primary of the mode a visitor chose, else one per system mode", async () => {
		getPublicPage.mockResolvedValue(page({ default_color_mode: "system" }));
		expect((await generateViewport()).themeColor).toEqual([
			{ media: "(prefers-color-scheme: light)", color: "#091533" },
			{ media: "(prefers-color-scheme: dark)", color: "#0FACED" },
		]);
		saved.mode = "dark";
		expect((await generateViewport()).themeColor).toEqual([{ color: "#0FACED" }]);
	});

	it("has a fixed color when the page can't be read", async () => {
		getPublicPage.mockResolvedValue(null);
		expect((await generateViewport()).themeColor).toBe("#0A1633");
		// Zoom has no limit.
		expect(await generateViewport()).not.toHaveProperty("maximumScale");
	});
});

describe("home page metadata", () => {
	it("gives a fresh install the profile's title, bio and default link preview image", async () => {
		getPublicPage.mockResolvedValue(page({}));
		const metadata = await generateMetadata();
		expect(metadata.title).toBe("Ada");
		expect(metadata.description).toBe("Engineer");
		expect(JSON.stringify(metadata.openGraph)).toContain("/og?template=minimal&name=Ada");
		expect(JSON.stringify(metadata.twitter)).toContain("/og?template=minimal&name=Ada");
	});

	it("names the page's own address, relative to the layout's metadataBase", async () => {
		getPublicPage.mockResolvedValue(page({}));
		const metadata = await generateMetadata();
		expect(metadata.alternates).toEqual({ canonical: "/" });
		expect(metadata.openGraph).toMatchObject({ type: "website", url: "/" });
	});

	it("never leaves the title or description empty", async () => {
		getPublicPage.mockResolvedValue(page({}, { name: "", bio: null }));
		const metadata = await generateMetadata();
		for (const tags of [metadata, metadata.openGraph, metadata.twitter])
			expect(tags).toMatchObject({ title: "Links", description: "Links, all on one page." });
		expect(JSON.stringify(metadata.openGraph)).toContain("/og?template=minimal&name=Links&");
	});

	it("keeps a Hebrew name and says what the picture shows", async () => {
		getPublicPage.mockResolvedValue(
			page({ site_language: "he" }, { name: "דוד לוי", bio: "שלום" }),
		);
		const metadata = await generateMetadata();
		expect(metadata).toMatchObject({ title: "דוד לוי", description: "שלום" });
		for (const tags of [metadata.openGraph, metadata.twitter])
			expect(tags).toMatchObject({ images: [{ alt: "דוד לוי" }] });
	});

	it("gives out picture addresses in their parsed form, and none that can't be used", async () => {
		const pictures = (url: string) => page({ seo_og_image: url, branding_favicon_url: url });
		getPublicPage.mockResolvedValue(pictures("https:/cdn.test/a.png"));
		const metadata = await generateMetadata();
		expect(metadata.openGraph).toMatchObject({ images: [{ url: "https://cdn.test/a.png" }] });
		expect(metadata.icons).toEqual({
			icon: "https://cdn.test/a.png",
			apple: "https://cdn.test/a.png",
		});
		getPublicPage.mockResolvedValue(pictures("not a url"));
		const without = await generateMetadata();
		expect(without.openGraph).not.toHaveProperty("images");
		expect(without).not.toHaveProperty("icons");
	});

	it("uses a stored custom image, and the template card when custom is chosen without one", async () => {
		getPublicPage.mockResolvedValue(page({ seo_og_image: "/api/images/og_image/1.png" }));
		expect(JSON.stringify((await generateMetadata()).openGraph)).toContain(
			"/api/images/og_image/1.png",
		);
		getPublicPage.mockResolvedValue(page({ seo_og_mode: "custom" }));
		expect(JSON.stringify((await generateMetadata()).openGraph)).toContain("template=minimal");
	});
});
