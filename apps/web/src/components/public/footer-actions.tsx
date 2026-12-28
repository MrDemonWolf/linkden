import { palette } from "./page-colors";
import { DownloadIcon } from "./page-icons";

/** "Save contact" under the blocks, when no contact card block draws its own button. */
export function FooterActions({ vcardHref }: { vcardHref: string | undefined }) {
	return (
		<div className="mt-6 flex justify-center gap-3 pb-4" data-ld-print="hide">
			<a
				href={vcardHref}
				download="contact.vcf"
				lang="en"
				className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border bg-clip-padding px-4 text-sm font-medium whitespace-nowrap no-underline backdrop-blur-2xl transition-all duration-300 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 active:translate-y-px md:px-3 md:text-xs md:pointer-fine:h-9"
				style={{
					backgroundColor: palette.pillFill,
					borderColor: palette.pillEdge,
					color: palette.pillInk,
					outlineColor: palette.ring,
				}}
			>
				<DownloadIcon className="h-4 w-4" />
				<span>Save contact</span>
			</a>
		</div>
	);
}
