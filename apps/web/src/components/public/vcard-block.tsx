import { ActionButtonLabel, actionButtonProps } from "./action-button";
import { ownerWords, ownWords } from "./page-direction";
import type { InkFor } from "./page-palette";

interface VCardBlockProps {
	block: {
		id: string;
		title: string | null;
	};
	config: Record<string, unknown>;
	/** The card's address; none in the preview, where the button does nothing. */
	href?: string;
	inkFor?: InkFor;
}

export function VCardBlock({ block, config, href, inkFor }: VCardBlockProps) {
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
				<span {...ownerWords(ownWords(config.buttonText) || block.title, "Save contact")} />
			</ActionButtonLabel>
		</a>
	);
}
