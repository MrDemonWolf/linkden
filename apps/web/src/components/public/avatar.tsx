import { initials } from "@/lib/format";
import { palette } from "./page-colors";

interface AvatarProps {
	src: string | null;
	name: string;
	hasBanner?: boolean;
}

const bannerRing: React.CSSProperties = {
	boxShadow: `0 0 0 4px ${palette.photoRingOnBanner}`,
	filter: "drop-shadow(0 4px 12px rgba(0,0,0,0.3))",
};

/**
 * The owner's photo, or the first and last initial on a soft disc. The disc is
 * in the HTML behind a photo too: the inline page script marks a photo that
 * didn't load, and CSS shows the disc in its place.
 */
export function Avatar({ src, name, hasBanner }: AvatarProps) {
	return (
		<div className="ld-avatar flex justify-center">
			{src && (
				<img
					key={src}
					src={src}
					alt={name}
					width={96}
					height={96}
					fetchPriority="high"
					data-ld-img=""
					suppressHydrationWarning
					className={`peer h-24 w-24 rounded-full object-cover shadow-xl data-ld-failed:hidden ${hasBanner ? "" : "ring-2 ring-offset-2"}`}
					style={
						hasBanner
							? { ...bannerRing, transition: "box-shadow 0.5s ease" }
							: ({
									"--tw-ring-color": palette.photoRing,
									// The page's background, not the editor's.
									"--tw-ring-offset-color": palette.bg,
								} as React.CSSProperties)
					}
				/>
			)}
			<div
				className={`h-24 w-24 items-center justify-center rounded-full text-3xl font-bold shadow-xl ${src ? "hidden peer-data-ld-failed:flex" : "flex"} ${hasBanner ? "" : "ring-1"}`}
				style={
					{
						backgroundColor: palette.initialsFill,
						backgroundImage: `linear-gradient(0deg, ${palette.initialsWash}, ${palette.initialsWash})`,
						color: palette.initialsInk,
						"--tw-ring-color": palette.initialsRing,
						...(hasBanner && bannerRing),
						transition: "background 0.5s ease, color 0.5s ease, box-shadow 0.5s ease",
					} as React.CSSProperties
				}
				role="img"
				aria-label={name}
			>
				{initials(name)}
			</div>
		</div>
	);
}
