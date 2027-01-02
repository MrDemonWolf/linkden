import { shareImage, siteDescription, siteUrl } from "../../lib/site";
import { docsPath, type SeoPage } from "./metadata";

function JsonLd({ data }: { data: Record<string, unknown> }) {
	const json = JSON.stringify({ "@context": "https://schema.org", ...data });
	return (
		<script
			type="application/ld+json"
			// biome-ignore lint/security/noDangerouslySetInnerHtml: built from repo content, with "<" escaped.
			dangerouslySetInnerHTML={{ __html: json.replace(/</g, "\\u003c") }}
		/>
	);
}

/** Home page. No rating, review or user count: the repo has no evidence for any. */
export function SoftwareJsonLd() {
	return (
		<JsonLd
			data={{
				"@type": "SoftwareApplication",
				name: "LinkDen",
				description: siteDescription,
				url: `${siteUrl}/`,
				image: shareImage.url,
				applicationCategory: "UtilitiesApplication",
				softwareRequirements: "A Cloudflare account with Workers, D1 and R2",
				license: "https://github.com/MrDemonWolf/linkden/blob/main/LICENSE",
				sameAs: "https://github.com/MrDemonWolf/linkden",
				isAccessibleForFree: true,
				// The software costs nothing. Cloudflare bills the owner's account separately.
				offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
				author: { "@type": "Organization", name: "MrDemonWolf, Inc." },
			}}
		/>
	);
}

/** `trail` runs from the docs index to the current page. Folders without a page are left out. */
export function BreadcrumbJsonLd({ trail }: { trail: Pick<SeoPage, "slugs" | "title">[] }) {
	const items = [
		{ name: "LinkDen", item: `${siteUrl}/` },
		...trail.map(({ slugs, title }) => ({
			name: slugs.length ? title : "Documentation",
			item: `${siteUrl}${docsPath(slugs)}`,
		})),
	];
	return (
		<JsonLd
			data={{
				"@type": "BreadcrumbList",
				itemListElement: items.map((item, index) => ({
					"@type": "ListItem",
					position: index + 1,
					...item,
				})),
			}}
		/>
	);
}
