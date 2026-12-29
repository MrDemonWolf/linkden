// ─── Embed Block ───────────────────────────────────────────────────────────
// Security model for embedded content:
//   - Known providers (YouTube, Spotify, SoundCloud) are parsed and rewritten
//     to their official embed endpoints. This guarantees a safe origin since
//     the URL is constructed from a regex match, not passed through raw.
//   - Custom embeds must use https: protocol — javascript:, data:, and http:
//     are rejected. The iframe also has sandbox="allow-scripts allow-same-origin"
//     which restricts the embed from navigating the top frame, submitting forms,
//     or accessing APIs it shouldn't.
//   - In preview mode, no iframe is rendered at all — just a placeholder div.
//
// Privacy: loading the iframe sends the visitor's IP and this page to the
// provider and runs its scripts. With the consent banner on, the iframe waits
// (EmbedGate) for consent — the visitor allowed "Embedded media" (the
// `functional` category) or clicks "Load" on this embed. With the banner off,
// it is in the page straight away.

import { EMBED_PROVIDER_MAP, getEmbedSrc } from "@linkden/validators/embed";
import { safeHttpUrl } from "@/lib/safe-url";
import { classFor } from "./action-button";
import { EmbedGate } from "./embed-gate";
import { palette } from "./page-colors";
import { english } from "./page-direction";

interface EmbedBlockProps {
	block: {
		id: string;
		title: string | null;
		embedType: string | null;
		embedUrl: string | null;
	};
	config: Record<string, unknown>;
	/** Heading level of the title (headingLevels). */
	level?: number;
	isPreview?: boolean;
	/** The privacy banner is on, so the player waits. */
	gated: boolean;
	/** The banner offers this choice (consentOffered), so a saved answer counts. */
	consentStored: boolean;
}

const aspectRatioClasses: Record<string, string> = {
	"16:9": "aspect-video",
	"4:3": "aspect-[4/3]",
	"1:1": "aspect-square",
};

const maxWidthClasses: Record<string, string> = {
	sm: "max-w-sm",
	md: "max-w-md",
	lg: "max-w-lg",
	full: "max-w-full",
};

/** Whether the block draws its title, as a heading (headingLevels counts it). */
export const showsEmbedTitle = (block: EmbedBlockProps["block"], config: Record<string, unknown>) =>
	config.showTitle !== false &&
	!!block.title?.trim() &&
	!!getEmbedSrc(block.embedType, block.embedUrl);

export function EmbedBlock({
	block,
	config,
	level = 2,
	isPreview,
	gated,
	consentStored,
}: EmbedBlockProps) {
	const src = getEmbedSrc(block.embedType, block.embedUrl);
	if (!src) return null;

	const ratioClass = classFor(aspectRatioClasses, config.aspectRatio) ?? "aspect-video";
	const provider = block.embedType ? EMBED_PROVIDER_MAP[block.embedType]?.label : undefined;
	const blockTitle = block.title?.trim();
	const frameTitle = blockTitle || provider || "Embedded content";
	const titleLang = blockTitle || provider ? undefined : "en";
	const showTitle = showsEmbedTitle(block, config);
	const address = safeHttpUrl(block.embedUrl) ?? src;
	const Heading = `h${level}` as "h2";

	const frame = (
		<iframe
			src={src}
			className="h-full w-full"
			allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
			allowFullScreen
			loading="lazy"
			// YouTube requires a Referer to identify the site that embeds its player.
			referrerPolicy="strict-origin-when-cross-origin"
			title={frameTitle}
			lang={titleLang}
			sandbox="allow-scripts allow-same-origin"
		/>
	);
	const box = `min-w-0 overflow-hidden rounded-2xl ${ratioClass}`;

	return (
		<div
			className={`ld-embed-block mx-auto min-w-0 w-full ${classFor(maxWidthClasses, config.maxWidth) ?? "max-w-full"}`}
		>
			{showTitle && (
				<Heading
					className="mb-2 text-sm font-medium"
					style={{ color: palette.mutedFg, transition: "color 0.5s ease" }}
				>
					<span dir="auto">{block.title}</span>
				</Heading>
			)}
			{isPreview ? (
				<div className={box}>
					<div
						className="flex h-full w-full items-center justify-center text-xs"
						style={{
							backgroundColor: palette.muted,
							color: palette.mutedFg,
							transition: "background-color 0.5s ease, color 0.5s ease",
						}}
					>
						{block.embedType ? `${block.embedType} embed` : "Embed"}
					</div>
				</div>
			) : gated ? (
				<>
					<EmbedGate
						frame={frame}
						title={frameTitle}
						titleLang={titleLang}
						ratioClass={ratioClass}
						stored={consentStored}
						loadLabel={`Load ${provider ?? "embed"}`}
					>
						<p className="min-w-0 w-full text-small">
							<span {...english}>
								{provider ? `This ${provider} content` : "This content"} loads from{" "}
								{new URL(src).hostname}, which receives your IP address.
							</span>
						</p>
					</EmbedGate>
					<noscript>
						<a
							href={address}
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex min-h-11 max-w-full items-center underline"
						>
							<span className="min-w-0" dir={blockTitle ? "auto" : "ltr"}>
								{blockTitle || address}
							</span>
							<span className="sr-only" lang="en">
								{" "}
								(opens in new tab)
							</span>
						</a>
					</noscript>
				</>
			) : (
				<div className={box} data-ld-print="hide">
					{frame}
				</div>
			)}
			{!isPreview && (
				<p data-ld-print="only">
					{blockTitle && !showTitle && (
						<>
							<span dir="auto">{blockTitle}</span>{" "}
						</>
					)}
					<span dir="ltr">{blockTitle && !showTitle ? `(${address})` : address}</span>
				</p>
			)}
		</div>
	);
}
