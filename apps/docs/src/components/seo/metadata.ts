import type { Metadata, MetadataRoute } from "next";
import { shareImage, siteUrl } from "../../lib/site";

export interface SeoPage {
	/** Path segments below /docs. Empty for the docs index. */
	slugs: string[];
	title: string;
	description?: string;
}

/** The export serves pages without a trailing slash. */
export function docsPath(slugs: string[]): string {
	return ["/docs", ...slugs].join("/");
}

/** Site path of a docs page's share card. The generator writes to the same path. */
export function docsCardPath(slugs: string[]): string {
	return `/og${docsPath(slugs)}.png`;
}

export function docsMetadata({ slugs, title, description }: SeoPage): Metadata {
	const url = `${siteUrl}${docsPath(slugs)}`;
	const images = [
		{ ...shareImage, url: `${siteUrl}${docsCardPath(slugs)}`, alt: `${title}. LinkDen docs.` },
	];
	return {
		// "LinkDen documentation | LinkDen" says the name twice.
		title: title.includes("LinkDen") ? { absolute: title } : title,
		description,
		alternates: { canonical: url },
		// Next replaces the layout's openGraph object, so the shared fields are repeated here.
		openGraph: {
			type: "article",
			locale: "en_US",
			siteName: "LinkDen",
			url,
			title,
			description,
			images,
		},
		twitter: { card: "summary_large_image", title, description, images },
	};
}

export function sitemapEntries(pages: { slugs: string[] }[]): MetadataRoute.Sitemap {
	// No lastModified: the pages carry no edit date, and the build time would be a false one.
	return [
		{ url: `${siteUrl}/` },
		...pages.map(({ slugs }) => ({ url: `${siteUrl}${docsPath(slugs)}` })),
	];
}
