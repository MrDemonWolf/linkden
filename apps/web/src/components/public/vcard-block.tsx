import { ActionButtonLabel, actionButtonProps, classFor, RADIUS_CLASSES } from "./action-button";
import { palette } from "./page-colors";
import { english, ownerWords, ownWords } from "./page-direction";
import type { InkFor } from "./page-palette";

interface VCardBlockProps {
	block: {
		id: string;
		title: string | null;
		/** Only the editor preview sets it. */
		missing?: string | null;
	};
	config: Record<string, unknown>;
	/** The card's address; none in the preview, where the button does nothing. */
	href?: string;
	inkFor?: InkFor;
}

export function VCardBlock({ block, config, href, inkFor }: VCardBlockProps) {
	const words = ownerWords(ownWords(config.buttonText) || block.title, "Save contact");

	// Editor preview only: visitors never get a card without details.
	if (block.missing === "contact")
		return (
			<div
				className={`ld-vcard-block flex min-h-[60px] flex-col items-center justify-center border border-dashed px-3 py-2 text-center ${classFor(RADIUS_CLASSES, config.borderRadius) ?? "rounded-md"}`}
				style={{ borderColor: palette.fieldEdge, color: palette.fg }}
			>
				<span className="text-body font-semibold" {...words} />
				<span className="text-small" style={{ color: palette.mutedFg }} {...english}>
					Add contact details to show this card
				</span>
			</div>
		);

	const button = actionButtonProps(config, inkFor);

	return (
		<a
			href={href}
			download={href && "contact.vcf"}
			data-ld-print="hide"
			className={`ld-vcard-block no-underline ${button.className}`}
			style={button.style}
		>
			<ActionButtonLabel config={config}>
				<span {...words} />
			</ActionButtonLabel>
		</a>
	);
}
