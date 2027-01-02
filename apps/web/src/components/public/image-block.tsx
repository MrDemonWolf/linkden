import { safeHttpUrl, safeImageSrc } from "@/lib/safe-url";
import { palette } from "./page-colors";
import { english, ownerWords } from "./page-direction";

interface ImageBlockProps {
	block: {
		id: string;
		title: string | null;
		url: string | null;
	};
	config: Record<string, unknown>;
	/** The page's first block: its picture loads at once. */
	eager?: boolean;
}

const aspectRatios: Record<string, string> = {
	"16:9": "16 / 9",
	"1:1": "1 / 1",
	"4:5": "4 / 5",
};

const pixelSize = (value: unknown): number | undefined =>
	typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;

const words = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function ImageBlock({ block, config, eager }: ImageBlockProps) {
	const src = safeImageSrc(config.src);
	if (!src) return null;
	const href = safeHttpUrl(block.url);
	const caption = words(config.caption);
	const described = words(config.alt) || words(block.title);
	const alt = described || (href ? "" : "Picture with no description");
	const aspectRatio =
		typeof config.aspect === "string" && Object.hasOwn(aspectRatios, config.aspect)
			? aspectRatios[config.aspect]
			: undefined;
	// Reserve the image's box before it loads, so the blocks below don't jump:
	// its own size when the upload recorded one, else a common ratio that the
	// loaded image's real ratio replaces. A failed image leaves the view and its words
	// take its place: the inline page script marks it.
	const width = pixelSize(config.width);
	const height = pixelSize(config.height);
	const reservedRatio = aspectRatio || (width && height) ? undefined : "auto 4 / 3";
	const fit = config.fit === "cover" ? "cover" : "contain";
	// A link whose only content is an image is named by its alt text; without
	// one, name it from the caption or the destination host (WCAG 2.4.4).
	const linkName = href && !alt && ownerWords(caption, `Open ${new URL(href).hostname}`);
	// What a failed picture shows in its place.
	const instead = described
		? { dir: "auto" as const, children: described }
		: linkName || { ...english, children: alt };

	const picture = (
		<span
			className="relative block min-w-0 w-full overflow-hidden rounded-2xl border shadow-card has-[img[data-ld-failed]]:grid has-[img[data-ld-failed]]:place-items-center has-[img[data-ld-failed]]:overflow-visible"
			style={{ borderColor: palette.border, backgroundColor: palette.card, aspectRatio }}
		>
			<img
				key={src}
				src={src}
				alt={alt}
				lang={alt && !described ? "en" : undefined}
				width={height && width}
				height={width && height}
				loading={eager ? undefined : "lazy"}
				data-ld-img=""
				suppressHydrationWarning
				className={`peer data-ld-failed:sr-only ${aspectRatio ? "absolute inset-0 block h-full w-full" : "block h-auto w-full"}`}
				style={{ objectFit: fit, aspectRatio: reservedRatio }}
			/>
			<span
				// The alt text or the link's hidden name says it to screen readers.
				aria-hidden="true"
				className="hidden min-w-0 max-w-full p-4 text-center text-small peer-data-ld-failed:block"
				style={{ color: palette.cardFg }}
			>
				<span {...instead} />
			</span>
		</span>
	);

	return (
		<figure className="ld-image-block min-w-0 w-full">
			{href ? (
				<a
					href={href}
					target="_blank"
					rel="noopener noreferrer"
					className="block rounded-2xl transition-transform duration-[220ms] ease-out hover:-translate-y-px active:scale-[.985] focus-visible:outline-2 focus-visible:outline-offset-2"
					style={{ outlineColor: palette.ring }}
				>
					{picture}
					{linkName && <span className="sr-only" {...linkName} />}
					<span className="sr-only" lang="en">
						{" (opens in new tab)"}
					</span>
				</a>
			) : (
				picture
			)}
			{caption && (
				<figcaption
					className="mt-2 text-center text-small"
					style={{ color: palette.mutedFg }}
					dir="auto"
				>
					{caption}
				</figcaption>
			)}
		</figure>
	);
}
