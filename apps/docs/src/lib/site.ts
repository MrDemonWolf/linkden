export const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

/**
 * Where the site is published. Canonical links, share images and the sitemap always name this
 * address, including in a local build without a base path. Its path must match
 * NEXT_PUBLIC_BASE_PATH in .github/workflows/deploy-docs.yml.
 */
export const siteUrl = "https://mrdemonwolf.github.io/linkden";

export const siteTitle = "LinkDen: self-hosted link in bio page builder";
export const siteDescription =
	"A link in bio page you host in your own Cloudflare account. 9 block types, 11 themes and a contact form. No visit or click tracking. Free and open source.";

/** Text on the home share card. The generator and the image's alt text both read it. */
export const homeCard = {
	title: "Your link in bio, on your own Cloudflare.",
	description:
		"A free, open source page for your links, contact form and contact card. Host it in your own Cloudflare account.",
};

/** Home page link preview, drawn by scripts/share-cards. Docs pages use their own card. */
export const shareImage = {
	url: `${siteUrl}/og/home.png`,
	width: 1200,
	height: 630,
	alt: `LinkDen. ${homeCard.title} ${homeCard.description}`,
};
