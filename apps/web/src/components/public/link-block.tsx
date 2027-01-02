import { getReadableTextColor } from "@linkden/ui/color-contrast";
import { safeHttpUrl, safeImageSrc } from "@/lib/safe-url";
import { classFor, RADIUS_CLASSES } from "./action-button";
import { BlockIcon, type ResolvedBlockIcon } from "./block-icon";
import { palette } from "./page-colors";
import type { RenderIcon } from "./page-data";
import { english, ownerWords, ownWords } from "./page-direction";
import { ArrowIcon } from "./page-icons";
import type { InkFor } from "./page-palette";

interface LinkBlockProps {
	block: {
		id: string;
		title: string | null;
		url: string | null;
		icon: string | null;
		/** Resolved glyph (lib/block-icons.ts); absent in the editor preview. */
		iconSvg?: ResolvedBlockIcon | null;
		/** What the block still needs (lib/page-blocks.ts). */
		missing?: string | null;
	};
	config: Record<string, unknown>;
	/** Editor preview only: draws an icon that has no resolved glyph. */
	renderIcon?: RenderIcon;
	/** Checks the owner's own text color; without it the page's is used. */
	inkFor?: InkFor;
	/** The page's first block: its picture loads at once. */
	eager?: boolean;
}

const textAlignClasses: Record<string, string> = {
	left: "text-left",
	center: "text-center",
	right: "text-right",
};

// Under 18rem of page (a phone with large text) the row stands as a column:
// beside two 44px slots the title would have no room.
const NARROW_SIDE: Record<string, string> = {
	left: "@max-[18rem]:ltr:self-start @max-[18rem]:rtl:self-end",
	right: "@max-[18rem]:ltr:self-end @max-[18rem]:rtl:self-start",
};

// Edge colors are CSS vars that the anchor sets inline (see `vars`), so
// the same markup works in the admin preview, which renders outside `.ld-page`.
const CARD =
	"ld-link-block group relative w-full border border-(--ld-card-edge) shadow-card backdrop-blur-xl transition-[translate,scale,border-color,background-color,color] duration-[220ms] ease-out hover:-translate-y-px hover:border-(--ld-card-edge-hover) active:scale-[.985] focus-visible:outline-2 focus-visible:outline-offset-2";

/**
 * Signal accent: grows from the start edge on hover. Parent needs `group` +
 * `overflow-hidden`. primary→accent rather than →secondary: every preset's
 * `--ld-secondary` is a surface tint, not a second hue.
 */
function Accent() {
	return (
		<span
			aria-hidden="true"
			className="pointer-events-none absolute start-0 top-1/2 h-0 w-0.5 -translate-y-1/2 rounded-e-full transition-[height] duration-[220ms] ease-out group-hover:h-6"
			style={{ backgroundImage: `linear-gradient(${palette.primary}, ${palette.accent})` }}
		/>
	);
}

export function LinkBlock({ block, config, renderIcon, inkFor, eager }: LinkBlockProps) {
	const href = safeHttpUrl(block.url);
	const emoji = ownWords(config.emoji);
	const emojiPosition = (config.emojiPosition as string) || "left";
	const textAlign = (config.textAlign as string) || "center";
	const description = ownWords(config.description);
	const thumbnail = safeImageSrc(config.thumbnail) ?? undefined;
	const variant = (config.variant as string) || (thumbnail ? "thumbnail" : "classic");
	const isHighlighted = config.isHighlighted as boolean | undefined;
	const isOutlined = config.isOutlined as boolean | undefined;
	const customBgColor = config.customBgColor as string | undefined;
	const customTextColor = config.customTextColor as string | undefined;
	const radius = classFor(RADIUS_CLASSES, config.borderRadius) ?? "rounded-2xl";
	const newTab = config.newTab !== false;

	// Solid surface + its readable text. White-on-bright-primary fails contrast
	// (1.37–2.58:1), so highlighted/custom surfaces pick the legible one.
	const surface = isHighlighted ? palette.primary : customBgColor || palette.card;
	const featured = variant === "featured" && !!thumbnail;
	// An outlined row paints nothing, so its text stands on the page.
	const seeThrough = isOutlined && !featured;
	const ownInk = (painted: string, standard: string) =>
		(customTextColor && inkFor?.(customTextColor, painted, standard)) || standard;
	const ink = seeThrough
		? ownInk("bg", palette.fg)
		: isHighlighted
			? palette.onPrimary
			: customBgColor
				? ownInk(customBgColor, getReadableTextColor(customBgColor))
				: ownInk("card", palette.cardFg);
	const descriptionColor = !seeThrough && (isHighlighted || customBgColor) ? ink : palette.mutedFg;
	const words = ownerWords(block.title, href ? `Visit ${new URL(href).hostname}` : "Untitled link");

	const vars = {
		// The owner's custom CSS reads this one: always the theme's main color.
		"--ld-primary": palette.primary,
		"--ld-card-edge": isHighlighted ? palette.primaryEdge : palette.border,
		"--ld-card-edge-hover": isHighlighted ? palette.primaryEdge : palette.primary,
		outlineColor: palette.ring,
	} as React.CSSProperties;
	const cardStyle: React.CSSProperties = {
		...vars,
		backgroundColor: isOutlined
			? "transparent"
			: isHighlighted || customBgColor
				? surface
				: `color-mix(in srgb, ${surface} 85%, transparent)`,
		color: ink,
	};

	// Editor preview only: visitors never get a link that has no usable address.
	if (block.missing === "address")
		return (
			<div
				className={`ld-link-block flex min-h-[60px] flex-col items-center justify-center border border-dashed px-3 py-2 text-center ${radius}`}
				style={{ borderColor: palette.fieldEdge, color: palette.fg }}
			>
				<span className="text-body font-semibold" {...ownerWords(block.title, "Untitled link")} />
				<span className="text-small" style={{ color: palette.mutedFg }} {...english}>
					{block.url?.trim() ? "Check the address" : "Add an address"} to show this link
				</span>
			</div>
		);

	const anchorProps = {
		href: href ?? undefined,
		target: newTab ? "_blank" : undefined,
		rel: config.noFollow ? "noopener noreferrer nofollow" : "noopener noreferrer",
	};

	const iconOrEmoji = block.icon ? (
		renderIcon && block.iconSvg === undefined ? (
			renderIcon(block.icon)
		) : (
			<BlockIcon icon={block.icon} svg={block.iconSvg} />
		)
	) : emoji && emojiPosition === "left" ? (
		<span className="text-xl leading-none" aria-hidden="true">
			{emoji}
		</span>
	) : null;

	const opensOutside = newTab && (
		<span className="sr-only" lang="en">
			{" "}
			(opens in new tab)
		</span>
	);

	// ── Featured: 16:9 cover, title as a solid label over the bottom-left edge ──
	if (featured) {
		return (
			<a
				{...anchorProps}
				className="ld-link-block group block w-full rounded-2xl transition-transform duration-[220ms] ease-out hover:-translate-y-px active:scale-[.985] focus-visible:outline-2 focus-visible:outline-offset-2"
				style={vars}
			>
				<span className="relative flow-root">
					<span className="relative block overflow-hidden rounded-2xl border border-(--ld-card-edge) shadow-card transition-[border-color] duration-[220ms] ease-out group-hover:border-(--ld-card-edge-hover) has-[img[data-ld-failed]]:bg-(--pt-muted)">
						{/* alt="" — the label below names the link; a title alt would read twice. */}
						<img
							src={thumbnail}
							alt=""
							data-ld-img=""
							suppressHydrationWarning
							loading={eager ? undefined : "lazy"}
							className="aspect-video w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.02] data-ld-failed:invisible"
						/>
						<Accent />
					</span>
					{/* A long title grows down, not up over the picture. */}
					<span
						className="relative -mt-8 -mb-3 ms-3 flex min-h-11 w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-md border border-(--ld-card-edge) px-[15px] py-2 text-body font-semibold shadow-card @max-[18rem]:flex-col @max-[18rem]:items-start @max-[18rem]:gap-1 print:mt-2 print:mb-0"
						style={{ backgroundColor: surface, color: ink }}
					>
						{iconOrEmoji}
						<span className="min-w-0" data-ld-print-url={href ?? undefined} {...words} />
						{opensOutside}
					</span>
				</span>
				{description && (
					<span
						className="mx-3 mt-5 block px-4 text-small @max-[18rem]:mx-0 @max-[18rem]:px-3"
						style={{ color: palette.mutedFg }}
					>
						{/* Inside, so the words choose their direction and not the side: the title's side is the page's. */}
						<span dir="auto">{description}</span>
					</span>
				)}
			</a>
		);
	}

	// ── Classic / thumbnail row: 60px card, 44×44 leading slot, trailing arrow ──
	const lead =
		variant === "thumbnail" && thumbnail ? (
			<img
				src={thumbnail}
				alt=""
				data-ld-img=""
				suppressHydrationWarning
				loading="lazy"
				className="h-11 w-11 rounded-md object-cover data-ld-failed:invisible"
			/>
		) : (
			iconOrEmoji
		);
	const ownTrail = emoji && emojiPosition === "right";
	const trail = ownTrail ? (
		<span className="text-xl leading-none" aria-hidden="true">
			{emoji}
		</span>
	) : (
		<ArrowIcon className="h-5 w-5 opacity-70 transition-[opacity,translate] duration-[220ms] ease-out group-hover:translate-x-0.5 group-hover:opacity-100 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />
	);

	const side = classFor(NARROW_SIDE, textAlign) ?? "";

	// The same pill on a card up to 84px high; on a taller one a full round would cut the text.
	const shape = radius === "rounded-full" ? "rounded-[42px]" : radius;

	return (
		<a
			{...anchorProps}
			className={`${CARD} flex min-h-[60px] items-center gap-3 overflow-hidden py-2 ps-3 pe-2 @max-[18rem]:flex-col @max-[18rem]:gap-1 @max-[18rem]:px-3 ${shape}`}
			style={cardStyle}
		>
			<Accent />
			{lead ? (
				<span className={`flex h-11 w-11 shrink-0 items-center justify-center ${side}`}>
					{lead}
				</span>
			) : (
				// Balance the trailing 44px slot so a centered title is truly centered.
				textAlign === "center" && (
					<span className="w-11 shrink-0 @max-[18rem]:hidden" aria-hidden="true" />
				)
			)}
			<span
				className={`min-w-0 flex-1 @max-[18rem]:w-full @max-[18rem]:flex-none ${classFor(textAlignClasses, textAlign) ?? "text-center"}`}
			>
				<span
					className="block text-body font-semibold"
					data-ld-print-url={href ?? undefined}
					{...words}
				/>
				{opensOutside}
				{description && (
					<span
						className="block text-small font-normal"
						style={{ color: descriptionColor }}
						dir="auto"
					>
						{description}
					</span>
				)}
			</span>
			<span
				className={`flex h-11 w-11 shrink-0 items-center justify-center ${ownTrail ? side : "@max-[18rem]:hidden"}`}
			>
				{trail}
			</span>
		</a>
	);
}
