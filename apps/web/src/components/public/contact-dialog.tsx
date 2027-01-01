import { Dialog } from "@base-ui/react/dialog";
import { DirectionProvider } from "@base-ui/react/direction-provider";
import { type RefObject, useRef } from "react";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { ContactFormFields, useContactForm } from "./contact-form";
import type { ContactFormProps } from "./contact-form-layout";
import { palette } from "./page-colors";
import { ownerWords } from "./page-direction";
import { pageLocale, pagePortal } from "./use-lazy-part";

export interface ContactDialogProps extends ContactFormProps {
	title: string;
	open: boolean;
	onClose: () => void;
	openerRef: RefObject<HTMLElement | null>;
}

/**
 * The contact form in a dialog. It stays mounted, closed, after its first use:
 * the text lives in useContactForm, outside the popup that goes away.
 */
export default function ContactDialog({
	title,
	open,
	onClose,
	openerRef,
	...formProps
}: ContactDialogProps) {
	const form = useContactForm(formProps);
	const popupRef = useRef<HTMLDivElement>(null);
	useBackToClose(open, onClose);

	// Don't open the keyboard for someone. The thank-you text takes focus itself.
	const initialFocus = () => {
		if (form.sent) return false;
		return window.matchMedia?.("(pointer: coarse)").matches ? popupRef.current : true;
	};

	return (
		<DirectionProvider direction={pageLocale().dir}>
			<Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
				<Dialog.Portal container={pagePortal()}>
					<Dialog.Backdrop
						data-ld-print="hide"
						className="fixed inset-0 z-50 bg-scrim duration-200 data-[open]:animate-in data-[open]:fade-in-0"
					/>
					{/* transition-none: `duration` alone would slide the box after the keyboard, and the
					    field in use is scrolled into view before that ends. */}
					<Dialog.Popup
						ref={popupRef}
						initialFocus={initialFocus}
						finalFocus={openerRef}
						data-ld-print="hide"
						className={`ld-connect-dialog fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl p-[min(1rem,5vw)] [--ld-form-side:min(1rem,5vw)] shadow-2xl forced-colors:border focus-ring-inset transition-none duration-200 data-[open]:animate-in data-[open]:fade-in-0 data-[open]:zoom-in-95 [html[data-keyboard]_&]:top-[calc((100dvh-var(--keyboard-inset,0px))/2)] [html[data-keyboard]_&]:max-h-[calc(100dvh-var(--keyboard-inset,0px)-2rem)] ${form.captcha.required ? "w-[max(calc(100%-min(2rem,10vw)),min(100%,300px))]" : "w-[calc(100%-min(2rem,10vw))]"}`}
						style={{
							backgroundColor: palette.card,
							color: palette.cardFg,
							outlineColor: palette.fieldFocus,
						}}
					>
						<div className="mb-4 flex items-start justify-between gap-3">
							<Dialog.Title className="min-w-0 pt-2 text-lg font-semibold">
								<span {...ownerWords(formProps.blockTitle, title)} />
							</Dialog.Title>
							<Dialog.Close
								lang="en"
								className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md transition-colors hover:opacity-70 focus-ring-inset"
								style={{
									outlineColor: palette.fieldFocus,
									// The cross ends on the edge the fields end on, as in the page's other dialogs.
									// Never nearer than 0.25rem to the dialog's edge: the round corner grows with the text and would cut the ring.
									marginInlineEnd: "calc(-1 * min(0.75rem, var(--ld-form-side) - 0.25rem))",
								}}
								aria-label="Close"
							>
								<svg
									className="h-5 w-5"
									fill="none"
									viewBox="0 0 24 24"
									stroke="currentColor"
									strokeWidth={2}
									aria-hidden="true"
								>
									<path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
								</svg>
							</Dialog.Close>
						</div>
						<ContactFormFields form={form} />
					</Dialog.Popup>
				</Dialog.Portal>
			</Dialog.Root>
		</DirectionProvider>
	);
}
