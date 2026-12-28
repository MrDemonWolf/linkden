import { DEFAULT_BRANDING_TEXT } from "@linkden/validators/public-settings";
import { replaceTemplateVars } from "@/lib/format";
import { safeHttpUrl } from "@/lib/safe-url";
import { palette } from "./page-colors";
import { ownerWords } from "./page-direction";

interface WhitelabelFooterProps {
	text: string;
	/** Optional http(s) URL the footer text links to; anything else renders plain text. */
	link?: string | null;
	profileName?: string;
	/** The Privacy / Cookie settings row sits directly above: keep the two together. */
	compact?: boolean;
}

// The server's fallback branding copy reads as a run-on sentence — normalize it
// here; admin-customized branding_text passes through untouched.
const LEGACY_DEFAULT_TEXT = "Powered by LinkDen made by MrDemonWolf, Inc.";

export function WhitelabelFooter({ text, link, profileName, compact }: WhitelabelFooterProps) {
	const own = text === LEGACY_DEFAULT_TEXT || text === DEFAULT_BRANDING_TEXT ? null : text;
	// The year is the one it was drawn in: a published page opened after New Year must not
	// be drawn again.
	const line = (
		<span
			suppressHydrationWarning
			{...ownerWords(
				own && replaceTemplateVars(own, profileName),
				replaceTemplateVars(DEFAULT_BRANDING_TEXT, profileName),
			)}
		/>
	);
	const href = safeHttpUrl(link);

	return (
		<footer className={`ld-footer mt-auto pb-6 text-center ${compact ? "pt-2" : "pt-12"}`}>
			<p className="text-xs" style={{ color: palette.mutedFg, transition: "color 0.5s ease" }}>
				{href ? (
					<a
						href={href}
						target="_blank"
						rel="noopener noreferrer"
						// The line stays small; on touch screens the area around it is 44px high.
						className="relative underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3.5"
					>
						{line}{" "}
						<span className="sr-only" lang="en">
							(opens in new tab)
						</span>
					</a>
				) : (
					line
				)}
			</p>
		</footer>
	);
}
