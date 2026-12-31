import { safeHttpUrl } from "@/lib/safe-url";
import { palette } from "./page-colors";
import type { PageData } from "./page-data";

interface ProfileSocialIconsProps {
	networks: NonNullable<PageData["socialNetworks"]>;
	/** Finished `fill` for each network's slug (socialIconFill). */
	fills: Record<string, string>;
	shape?: "circle" | "rounded-square";
}

/**
 * Social icons row rendered in the profile header section (below bio, above blocks).
 * Pulls data from the socialNetwork table rather than from blocks.
 */
export function ProfileSocialIcons({ networks, fills, shape = "circle" }: ProfileSocialIconsProps) {
	// Validated on write, re-checked here like every public link renderer.
	const links = networks.flatMap((network) => {
		const href = safeHttpUrl(network.url);
		return href ? [{ ...network, href }] : [];
	});
	if (links.length === 0) return null;
	const radiusClass = shape === "rounded-square" ? "rounded-lg" : "rounded-full";

	return (
		<nav
			// Under 21rem five icons fit in one row only with the smaller gap.
			className="ld-social-icons ld-social-block mt-4 flex flex-wrap items-center justify-center gap-2 @max-[21rem]:gap-1"
			lang="en"
			aria-label="Social links"
		>
			{links.map((network, index) => (
				// Each <a> is an `.ld-social-icons > a` entrance target; `--ld-i` staggers it.
				<a
					key={network.slug}
					href={network.href}
					target="_blank"
					rel="noopener noreferrer"
					className={`group inline-flex h-11 w-11 items-center justify-center ${radiusClass} hover:scale-110 hover:-translate-y-0.5 hover:bg-[var(--ld-primary)]/10 focus-visible:outline-2 focus-visible:outline-offset-2 [&_svg_path]:transition-[fill] [&_svg_path]:duration-200 hover:[&_svg_path]:!fill-[var(--pt-iconHover)]`}
					style={
						{
							"--ld-i": Math.min(index, 12),
							color: palette.cardFg,
							outlineColor: palette.ring,
							backgroundColor: palette.socialDisc,
							border: `1px solid ${palette.socialDiscEdge}`,
							backdropFilter: "blur(12px)",
							transition:
								"background-color 0.5s ease, color 0.5s ease, border-color 0.5s ease, translate 0.3s ease, scale 0.3s ease",
						} as React.CSSProperties
					}
					aria-label={`${network.name} (opens in new tab)`}
					title={network.name}
				>
					{network.svgPath ? (
						<svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
							<path d={network.svgPath} fill={fills[network.slug] ?? "currentColor"} />
						</svg>
					) : (
						<span className="text-xs font-semibold uppercase tracking-wide">
							{network.name.slice(0, 2)}
						</span>
					)}
				</a>
			))}
		</nav>
	);
}
