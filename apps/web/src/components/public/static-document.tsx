import { resolvePageMetadata } from "@linkden/validators/public-settings";
import { renderToReadableStream } from "react-dom/server";
import { OG_IMAGE_SIZE } from "@/lib/og-template";
import { safeImageSrc } from "@/lib/safe-url";
import type { createPublicationArtifacts } from "../../../../../scripts/lib/public-artifacts";
import { ColorModeScript } from "./color-mode-script";
import { pageDirection, pageLanguage } from "./page-direction";
import { FontPreloads, NoScriptStyle, ProfileJsonLd } from "./page-head";
import { barColors, barPair } from "./page-palette";
import { StaticPage, type StaticPagePayload } from "./static-page";

type Snapshot = ReturnType<typeof createPublicationArtifacts>["snapshot"];

/** Escape JSON for an inert script element; owner text must never close the element. */
export const publicPayloadJson = (payload: StaticPagePayload) =>
	JSON.stringify(payload)
		.replace(/</g, "\\u003c")
		.replace(/\u2028/g, "\\u2028")
		.replace(/\u2029/g, "\\u2029");

export async function renderStaticDocument(
	snapshot: Snapshot,
	payload: StaticPagePayload,
	assets: { script: string; stylesheet: string },
) {
	const { title, description } = resolvePageMetadata(payload.data.settings, payload.data.profile);
	const favicon = safeImageSrc(snapshot.settings.branding_favicon_url);
	const ogImage = safeImageSrc(payload.data.settings.seoOgImage);
	const stream = await renderToReadableStream(
		<html
			lang={pageLanguage(payload.data.settings.siteLanguage) ?? "en"}
			dir={pageDirection(payload.data.settings.siteLanguage)}
			data-ld-mode={payload.initialColorMode}
		>
			{/* biome-ignore lint/style/noHeadElement: standalone static HTML, outside the Next application */}
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				{barColors(payload.data.settings).map(({ color, media }) => (
					<meta key={media ?? color} name="theme-color" media={media} content={color} />
				))}
				<title>{title}</title>
				<meta name="description" content={description} />
				<link rel="canonical" href={`${snapshot.publicOrigin}/`} />
				<meta property="og:type" content="website" />
				<meta property="og:title" content={title} />
				<meta property="og:description" content={description} />
				<meta property="og:url" content={`${snapshot.publicOrigin}/`} />
				<meta name="twitter:card" content="summary_large_image" />
				<meta name="twitter:title" content={title} />
				<meta name="twitter:description" content={description} />
				{ogImage && (
					<>
						{/* Size and alt text match the live page's metadata (app/page.tsx). */}
						<meta property="og:image" content={ogImage} />
						<meta property="og:image:width" content={String(OG_IMAGE_SIZE.width)} />
						<meta property="og:image:height" content={String(OG_IMAGE_SIZE.height)} />
						<meta property="og:image:alt" content={title} />
						<meta name="twitter:image" content={ogImage} />
						<meta name="twitter:image:alt" content={title} />
					</>
				)}
				{favicon ? (
					<link rel="icon" href={favicon} />
				) : (
					<>
						<link rel="icon" href="/logo.svg" type="image/svg+xml" />
						<link rel="icon" href="/favicon/favicon-96x96.png" sizes="96x96" type="image/png" />
					</>
				)}
				<link rel="apple-touch-icon" href={favicon || "/favicon/apple-touch-icon.png"} />
				<link rel="manifest" href="/manifest.webmanifest" />
				<FontPreloads />
				<link rel="stylesheet" href={assets.stylesheet} />
				<NoScriptStyle />
				<ProfileJsonLd data={payload.data} origin={snapshot.publicOrigin} />
				{/* Native UI follows the attribute that ColorModeScript and the mode toggle keep current. */}
				<style>{"html{color-scheme:light}html[data-ld-mode=dark]{color-scheme:dark}"}</style>
				<ColorModeScript
					defaultColorMode={payload.data.settings.defaultColorMode}
					lang={payload.data.settings.siteLanguage}
					bar={barPair(payload.data.settings)}
				/>
			</head>
			<body className="public-scope antialiased">
				<div id="public-profile">
					<StaticPage payload={payload} />
				</div>
				<script
					id="public-profile-data"
					type="application/json"
					// biome-ignore lint/security/noDangerouslySetInnerHtml: escaped inert JSON, never executable owner text
					dangerouslySetInnerHTML={{ __html: publicPayloadJson(payload) }}
				/>
				<script type="module" src={assets.script} />
			</body>
		</html>,
	);
	await stream.allReady;
	return await new Response(stream).text();
}
