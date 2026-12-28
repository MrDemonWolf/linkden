import { getMapUrl } from "@/lib/map-url";
import { palette } from "./page-colors";
import { ownWords } from "./page-direction";
import { OpenOutsideIcon, PinIcon } from "./page-icons";

interface LocationBlockProps {
	block: {
		id: string;
		title: string | null;
	};
	config: Record<string, unknown>;
}

export function LocationBlock({ block, config }: LocationBlockProps) {
	const address = ownWords(config.address) || ownWords(block.title);
	const linkType = (config.linkType as string) || "none";
	const customLinkUrl = config.customLinkUrl as string | undefined;
	const coordinates = config.coordinates as { lat: number; lng: number } | undefined;

	if (!address) return null;

	const mapUrl = getMapUrl(linkType, address, coordinates, customLinkUrl);
	const style: React.CSSProperties = { color: palette.mutedFg, transition: "color 0.5s ease" };
	const content = (
		<span className="inline-flex items-center gap-1.5">
			<PinIcon className="h-4 w-4 shrink-0" style={{ color: palette.mutedFg }} />
			<span data-ld-print-url={mapUrl ?? undefined} dir="auto">
				{address}
			</span>
		</span>
	);

	if (mapUrl) {
		return (
			<div className="ld-location-block flex justify-center py-1">
				<a
					href={mapUrl}
					target="_blank"
					rel="noopener noreferrer"
					className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-small underline decoration-dotted underline-offset-4 hover:decoration-solid focus-visible:outline-2 focus-visible:outline-offset-2"
					style={{ ...style, outlineColor: palette.ring }}
				>
					{content}
					{/* Persistent affordance so a linked address is visibly distinct from a static one */}
					<OpenOutsideIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
					<span className="sr-only" lang="en">
						(opens in new tab)
					</span>
				</a>
			</div>
		);
	}

	return (
		<div className="ld-location-block flex min-h-11 items-center justify-center py-1">
			<span className="text-small" style={style}>
				{content}
			</span>
		</div>
	);
}
