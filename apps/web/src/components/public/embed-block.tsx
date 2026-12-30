// ─── Embed Block ───────────────────────────────────────────────────────────
// Security model for embedded content:
//   - Known providers (YouTube, Spotify, SoundCloud) are parsed and rewritten
//     to their official embed endpoints. This guarantees a safe origin since
//     the URL is constructed from a regex match, not passed through raw.
//   - Custom embeds must use https: protocol — javascript:, data:, and http:
//     are rejected. The iframe's sandbox keeps the embed from navigating the top
//     frame and submitting forms. A link the visitor presses may open a tab, which
//     leaves the sandbox so that the site there works.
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
	const site = provider ?? new URL(address).hostname;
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
			sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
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
						{provider && block.embedType !== "custom" ? `${provider} embed` : "Embed"}
					</div>
				</div>
			) : gated ? (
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
			) : (
				<div className={box} data-ld-print="hide">
					{frame}
				</div>
			)}
			{/* Always there, so nothing moves when the player opens: a blocked player has no other way on. */}
			<a
				href={address}
				target="_blank"
				rel="noopener noreferrer"
				data-ld-print="hide"
				className="mt-1 inline-flex min-h-6 max-w-full items-center rounded-sm text-small underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 pointer-coarse:min-h-11"
				style={{ color: palette.mutedFg, outlineColor: palette.ring }}
			>
				<span className="min-w-0">
					<span {...english}>Open on {site}</span>
					{blockTitle && (
						<span className="sr-only">
							{": "}
							<span dir="auto">{blockTitle}</span>
						</span>
					)}
					<span className="sr-only" lang="en">
						{" (opens in new tab)"}
					</span>
				</span>
			</a>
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
