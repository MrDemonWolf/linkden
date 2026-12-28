import { env } from "@linkden/env/web";
import { resolvePageMetadata } from "@linkden/validators/public-settings";
import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
	COLOR_MODE_COOKIE,
	COLOR_SCHEME_HINT_HEADER,
	ColorModeScript,
	resolveInitialColorMode,
} from "@/components/public/color-mode-script";
import { FontPreloads, ProfileJsonLd } from "@/components/public/page-head";
import { barColors, barPair } from "@/components/public/page-palette";
import type { PageRuntime } from "@/components/public/page-runtime";
import { PublicPage } from "@/components/public/public-page";
import { hasSessionCookie } from "@/lib/admin-routes";
import { ogAllowedOrigins, ogContentFromPage, ogImagePath } from "@/lib/og-params";
import { preparePageBlocks } from "@/lib/page-blocks";
import { getPublicPage, getPublicPageResult } from "@/lib/public-page";
import { safeImageSrc } from "@/lib/safe-url";

// The page's metadata, viewport colour and OG card live here, not in the root
// layout: only "/" needs the profile, so admin routes, /offline and 404s no
// longer wait on (or pay for) the public-page API call.

export async function generateViewport(): Promise<Viewport> {
	const [data, cookieStore] = await Promise.all([getPublicPage(), cookies()]);
	return {
		width: "device-width",
		initialScale: 1,
		maximumScale: 5,
		// Browser chrome matches the page's primary colour.
		themeColor: data
			? barColors(data.settings, cookieStore.get(COLOR_MODE_COOKIE)?.value)
			: "#0A1633",
	};
}

export async function generateMetadata(): Promise<Metadata> {
	const data = await getPublicPage();
	const settings = data?.settings;

	const { title, description } = resolvePageMetadata(settings, data?.profile);

	let ogImageUrl: string | undefined;
	if (settings?.seoOgMode === "template") {
		// Built with the route's own normaliser, so crawlers hit the canonical
		// /og URL directly instead of taking a 307 first.
		const siteOrigin = new URL(env.NEXT_PUBLIC_SITE_URL).origin;
		ogImageUrl = ogImagePath(
			ogContentFromPage(data, settings.seoOgTemplate, siteOrigin, ogAllowedOrigins(siteOrigin)),
		);
	} else {
		ogImageUrl = safeImageSrc(settings?.seoOgImage) ?? undefined;
	}
	const images = ogImageUrl ? [{ url: ogImageUrl, width: 1200, height: 630, alt: title }] : [];
	const favicon = safeImageSrc(settings?.brandingFaviconUrl);

	return {
		title,
		description,
		...(favicon ? { icons: { icon: favicon, apple: favicon } } : {}),
		// Resolved against the root layout's metadataBase (the configured site URL),
		// matching the static build's tags (components/public/static-document.tsx).
		alternates: { canonical: "/" },
		openGraph: {
			type: "website",
			url: "/",
			title,
			description,
			...(images.length ? { images } : {}),
		},
		twitter: {
			card: "summary_large_image",
			title,
			description,
			...(images.length ? { images } : {}),
		},
	};
}

/** The live page sends to the API and serves its contact cards from there. */
const runtime: PageRuntime = {
	contact: { kind: "trpc", url: env.NEXT_PUBLIC_SERVER_URL },
	vcardHref: (blockId) =>
		`${env.NEXT_PUBLIC_SERVER_URL}/api/vcard${blockId ? `?block=${encodeURIComponent(blockId)}` : ""}`,
};

// Server-rendered: the HTML already carries the hero + blocks (no spinner), and
// the color mode is resolved from the cookie so a returning visitor gets no
// flash. `cookies()` makes the route dynamic, which is what we want — the page
// must reflect the current DB on every request.
export default async function Home() {
	const result = await getPublicPageResult();
	// API unreachable: throw so app/error.tsx renders the retry card with a 500.
	// A 200 error page would be indexed by crawlers and would replace the
	// service worker's last good copy of "/" (it caches only 2xx).
	if (!result.ok) throw new Error("Public page data is unavailable");
	const data = result.data;
	// Not set up yet (no admin row): send the visitor straight into the setup
	// wizard, WordPress-style, so the owner lands there right after deploying.
	if (!data.profile) redirect("/admin/setup");

	const [cookieStore, headerStore, blocks] = await Promise.all([
		cookies(),
		headers(),
		// Icons and readiness worked out here, so the client ships no icon tables and no zod.
		preparePageBlocks(data.blocks),
	]);
	const initialColorMode = resolveInitialColorMode({
		cookieMode: cookieStore.get(COLOR_MODE_COOKIE)?.value,
		systemHint: headerStore.get(COLOR_SCHEME_HINT_HEADER) ?? undefined,
		defaultColorMode: data.settings.defaultColorMode,
	});

	return (
		<>
			<FontPreloads />
			<ProfileJsonLd
				data={{ ...data, profile: data.profile }}
				origin={new URL(env.NEXT_PUBLIC_SITE_URL).origin}
			/>
			<ColorModeScript
				defaultColorMode={data.settings.defaultColorMode}
				lang={data.settings.siteLanguage}
				bar={barPair(data.settings)}
			/>
			<PublicPage
				data={{ ...data, blocks, profile: data.profile }}
				initialColorMode={initialColorMode}
				runtime={runtime}
				maybeAdmin={hasSessionCookie(cookieStore)}
			/>
		</>
	);
}
