// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { themePresets } from "../../../../../../packages/ui/src/themes";
import { blockTypeSchema } from "../../../../../../packages/validators/src/blocks";
import { shareImage, siteDescription, siteUrl } from "../../../lib/site";
import { BreadcrumbJsonLd, SoftwareJsonLd } from "../json-ld";
import { docsMetadata, sitemapEntries } from "../metadata";

const repo = resolve(__dirname, "../../../../../..");

function jsonLd(element: ReactElement) {
	const html = renderToStaticMarkup(element);
	const json = html.match(/^<script type="application\/ld\+json">(.*)<\/script>$/)?.[1] ?? "";
	expect(json).not.toContain("<");
	return JSON.parse(json);
}

describe("site metadata", () => {
	it("publishes under the base path the deploy workflow builds with", () => {
		const workflow = readFileSync(resolve(repo, ".github/workflows/deploy-docs.yml"), "utf8");
		const basePath = workflow.match(/NEXT_PUBLIC_BASE_PATH: (\S+)/)?.[1];
		expect(new URL(siteUrl).pathname).toBe(basePath);
	});

	it("counts block types and themes correctly", () => {
		expect(siteDescription).toContain("9 block types, 11 themes");
		expect(siteDescription.length).toBeLessThanOrEqual(160);
		expect(blockTypeSchema.options).toHaveLength(9);
		expect(themePresets).toHaveLength(11);
	});
});

describe("docs page metadata", () => {
	const page = {
		slugs: ["guide", "blocks"],
		title: "Blocks",
		description: "Nine block types.",
	};

	it("gives a page its own title, description, address and image", () => {
		const url = "https://mrdemonwolf.github.io/linkden/docs/guide/blocks";
		const image = {
			url: "https://mrdemonwolf.github.io/linkden/og/docs/guide/blocks.png",
			width: 1200,
			height: 630,
			alt: "Blocks. LinkDen docs.",
		};
		const own = { title: "Blocks", description: "Nine block types.", images: [image] };
		expect(docsMetadata(page)).toMatchObject({
			title: "Blocks",
			description: "Nine block types.",
			alternates: { canonical: url },
			openGraph: { ...own, url, siteName: "LinkDen", locale: "en_US" },
			twitter: { ...own, card: "summary_large_image" },
		});
	});

	it("does not repeat the product name in the docs index title", () => {
		const metadata = docsMetadata({ slugs: [], title: "LinkDen documentation" });
		expect(metadata.title).toEqual({ absolute: "LinkDen documentation" });
		expect(metadata.alternates?.canonical).toBe(`${siteUrl}/docs`);
	});

	it("lists the home page and every docs page in the sitemap", () => {
		expect(sitemapEntries([{ slugs: [] }, page])).toEqual([
			{ url: `${siteUrl}/` },
			{ url: `${siteUrl}/docs` },
			{ url: `${siteUrl}/docs/guide/blocks` },
		]);
	});
});

describe("structured data", () => {
	it("describes the software without ratings", () => {
		const data = jsonLd(<SoftwareJsonLd />);
		expect(data).toMatchObject({
			"@type": "SoftwareApplication",
			url: `${siteUrl}/`,
			image: shareImage.url,
			softwareRequirements: "A Cloudflare account with Workers, D1 and R2",
		});
		expect(data).not.toHaveProperty("aggregateRating");
		expect(data).not.toHaveProperty("operatingSystem");
	});

	it("numbers breadcrumbs from the home page and escapes markup", () => {
		const data = jsonLd(
			<BreadcrumbJsonLd
				trail={[
					{ slugs: [], title: "LinkDen documentation" },
					{ slugs: ["x"], title: "</script>" },
				]}
			/>,
		);
		expect(data.itemListElement).toEqual([
			{ "@type": "ListItem", position: 1, name: "LinkDen", item: `${siteUrl}/` },
			{ "@type": "ListItem", position: 2, name: "Documentation", item: `${siteUrl}/docs` },
			{ "@type": "ListItem", position: 3, name: "</script>", item: `${siteUrl}/docs/x` },
		]);
	});
});
