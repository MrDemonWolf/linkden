import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PageData } from "../page-data";
import { FontPreloads, NoScriptStyle, PRELOADED_FONTS, ProfileJsonLd } from "../page-head";
import { pageData } from "./page-fixture";

const web = path.resolve(process.cwd(), "apps/web");

describe("FontPreloads", () => {
	it("asks for the latin file of each family the page's stylesheet uses", () => {
		const css = readFileSync(path.join(web, "src/public-fonts.css"), "utf8");
		const latin = css
			.split("@font-face")
			.filter((rule) => rule.includes("U+0000-00FF") || rule.includes("U+0-FF"))
			.map((rule) => rule.match(/url\(([^)]+)\)/)?.[1]);
		expect(latin.sort()).toEqual([...PRELOADED_FONTS].sort());
		for (const file of PRELOADED_FONTS)
			expect(existsSync(path.join(web, "public", file)), file).toBe(true);
	});

	it("asks the way the stylesheet does, so nothing loads twice", () => {
		const html = renderToStaticMarkup(<FontPreloads />);
		expect(html.match(/as="font"/g)).toHaveLength(PRELOADED_FONTS.length);
		expect(html.match(/crossorigin="anonymous"/gi)).toHaveLength(PRELOADED_FONTS.length);
	});
});

describe("NoScriptStyle", () => {
	it("hides what needs JavaScript and shows the written policy", () => {
		expect(renderToStaticMarkup(<NoScriptStyle />)).toBe(
			"<noscript><style>[data-ld-needs-js]{display:none!important}.ld-privacy-noscript{display:block!important}</style></noscript>",
		);
	});
});

describe("ProfileJsonLd", () => {
	const draw = (
		profile: Partial<PageData["profile"]>,
		socialNetworks: PageData["socialNetworks"] = [],
	) =>
		renderToStaticMarkup(
			<ProfileJsonLd
				data={{ ...pageData({}, [], profile), socialNetworks }}
				origin="https://ada.test"
			/>,
		);
	const read = (html: string) => JSON.parse(html.replace(/^<script[^>]*>|<\/script>$/g, ""));
	const network = (url: string, slug = "x") => ({ slug, name: slug, url, hex: "", svgPath: "" });

	it("names the person, their picture and their profiles", () => {
		expect(
			read(
				draw({ bio: "Engineer", image: "/api/images/avatar/a.png" }, [
					network("https://github.com/ada"),
					network("javascript:alert(1)"),
				]),
			),
		).toEqual({
			"@context": "https://schema.org",
			"@type": "ProfilePage",
			url: "https://ada.test/",
			mainEntity: {
				"@type": "Person",
				name: "Ada",
				url: "https://ada.test/",
				description: "Engineer",
				image: "https://ada.test/api/images/avatar/a.png",
				sameAs: ["https://github.com/ada"],
			},
		});
	});

	it("lists pages about the owner, not invites, chats or payments", () => {
		const invite = network("https://discord.gg/abc", "discord");
		const all = [
			network("https://github.com/ada", "github"),
			invite,
			network("https://t.me/ada", "telegram"),
			network("https://wa.me/15550100", "whatsapp"),
			network("https://paypal.me/ada", "paypal"),
		];
		expect(read(draw({}, all)).mainEntity.sameAs).toEqual(["https://github.com/ada"]);
		expect(read(draw({}, [invite])).mainEntity).not.toHaveProperty("sameAs");
	});

	it("leaves out what the page doesn't have", () => {
		expect(Object.keys(read(draw({ image: "data:image/png;base64,x" })).mainEntity)).toEqual([
			"@type",
			"name",
			"url",
		]);
		expect(draw({ name: "  " })).toBe("");
	});

	it("never repeats our fallback or the search text as a fact", () => {
		const data = pageData({ seoDescription: "Search text" }, [], { bio: "  " });
		const html = renderToStaticMarkup(<ProfileJsonLd data={data} origin="https://ada.test" />);
		expect(read(html).mainEntity).not.toHaveProperty("description");
	});

	it("can't be closed by the owner's words", () => {
		const html = draw({ bio: "</script><script>alert(1)</script>" });
		expect(html.match(/<\/script>/g)).toHaveLength(1);
		expect(read(html).mainEntity.description).toBe("</script><script>alert(1)</script>");
	});
});
