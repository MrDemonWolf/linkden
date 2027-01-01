import { DirectionProvider } from "@base-ui/react/direction-provider";
import type { RefObject } from "react";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { LegalTextDialog } from "./legal-text-dialog";
import { palette } from "./page-colors";
import { pageLocale, pagePortal } from "./use-lazy-part";

export interface PrivacyDialogProps {
	open: boolean;
	onClose: () => void;
	text: string;
	openerRef: RefObject<HTMLElement | null>;
}

/** The written privacy policy in the page's colors. */
export function PrivacyDialog({ open, onClose, text, openerRef }: PrivacyDialogProps) {
	useBackToClose(open, onClose);
	const { lang, dir } = pageLocale();
	return (
		<DirectionProvider direction={dir}>
			<LegalTextDialog
				open={open}
				onOpenChange={(next) => !next && onClose()}
				title="Privacy Policy"
				text={text}
				textLang={lang}
				container={pagePortal()}
				finalFocus={openerRef}
				// Close takes the page's own color, and its ring stays inside the wide public corner,
				// which is in px: one that grows with the text cuts the ring.
				className="[&_[data-slot=dialog-close]]:outline-current [&_[data-slot=dialog-close]]:focus-visible:-outline-offset-2"
				style={{
					backgroundColor: palette.card,
					color: palette.cardFg,
					borderColor: palette.border,
					borderRadius: 28,
					outlineColor: palette.fieldFocus,
				}}
				titleStyle={{ color: palette.cardFg }}
				textStyle={{ color: palette.mutedFg }}
			/>
		</DirectionProvider>
	);
}
