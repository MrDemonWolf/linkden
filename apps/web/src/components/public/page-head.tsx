import type { SocialSlug } from "@linkden/validators/social";
import { safeHttpUrl, safeImageSrc } from "@/lib/safe-url";
import type { PageData } from "./page-data";

/** The latin files of the page's two families (src/public-fonts.css, page-head.test.tsx). */
export const PRELOADED_FONTS = [
	"/fonts/dm-sans-aa530716b0d3.woff2",
	"/fonts/sora-d2909123a6a8.woff2",
];

/** Asks for the page's fonts with the page, before the stylesheet names them. */
export function FontPreloads() {
	return PRELOADED_FONTS.map((href) => (
		<link
			key={href}
			rel="preload"
			href={href}
			as="font"
			type="font/woff2"
			// A font request is anonymous even from the same site; another mode would load it twice.
			crossOrigin="anonymous"
		/>
	));
}

/**
 * Without JavaScript: hides what needs it and shows the written privacy policy. In the
 * head, the only place HTML allows a style inside noscript.
 */
export function NoScriptStyle() {
	return (
		<noscript>
			<style>
				{"[data-ld-needs-js]{display:none!important}.ld-privacy-noscript{display:block!important}"}
			</style>
		</noscript>
	);
}

/** An invite, a chat or a payment link is something to do, not a page about the owner. */
const NOT_PROFILES = new Set<string>([
	"discord",
	"telegram",
	"whatsapp",
	"signal",
	"slack",
	"cashapp",
	"venmo",
	"paypal",
] satisfies SocialSlug[]);

/** Who the page is about, for search engines: what the page shows, and nothing else. */
export function ProfileJsonLd({
	data,
	origin,
}: {
	data: Pick<PageData, "profile" | "socialNetworks">;
	/** The site's own address, without a path. */
	origin: string;
}) {
	const { name, image } = data.profile;
	if (!name.trim()) return null;
	const url = `${origin}/`;
	const picture = safeImageSrc(image);
	const sameAs = (data.socialNetworks ?? []).flatMap((n) =>
		NOT_PROFILES.has(n.slug) ? [] : (safeHttpUrl(n.url) ?? []),
	);
	const json = JSON.stringify({
		"@context": "https://schema.org",
		"@type": "ProfilePage",
		url,
		mainEntity: {
			"@type": "Person",
			name: name.trim(),
			url,
			// Only the owner's own words about themselves. The description tag may be our fallback.
			description: data.profile.bio?.trim() || undefined,
			image: picture ? new URL(picture, url).href : undefined,
			sameAs: sameAs.length > 0 ? sameAs : undefined,
		},
	});
	return (
		<script
			type="application/ld+json"
			// biome-ignore lint/security/noDangerouslySetInnerHtml: inert JSON; no `<` leaves it, so owner text can't close the element
			dangerouslySetInnerHTML={{ __html: json.replace(/</g, "\\u003c") }}
		/>
	);
}
