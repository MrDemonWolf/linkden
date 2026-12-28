"use client";

import { type ReactNode, useRef, useState } from "react";
import type { PrivacyDialogProps } from "./privacy-dialog";
import { PartFailed, useLazyPart } from "./use-lazy-part";

const loadDialog = () => import("./privacy-dialog").then((m) => ({ default: m.PrivacyDialog }));

/** Opens the owner's written privacy policy. The dialog loads on the first use. */
export function PrivacyButton({
	children,
	className,
	style,
	isPreview,
}: {
	children: ReactNode;
	className?: string;
	style?: React.CSSProperties;
	isPreview?: boolean;
}) {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const { Part, open, status, failures, preload, press, close } = useLazyPart<PrivacyDialogProps>(
		loadDialog,
		buttonRef,
	);
	// The dialog shows a copy of the text the page already holds.
	const [text, setText] = useState("");

	return (
		<>
			<button
				ref={buttonRef}
				type="button"
				lang="en"
				aria-haspopup="dialog"
				aria-expanded={!!Part && open}
				aria-busy={(open && !Part) || undefined}
				data-ld-needs-js=""
				data-ld-print="hide"
				className={className}
				style={style}
				onPointerEnter={isPreview ? undefined : preload}
				onFocus={isPreview ? undefined : preload}
				onClick={
					isPreview
						? undefined
						: () => {
								setText(document.getElementById("ld-privacy-text")?.textContent ?? "");
								press();
							}
				}
			>
				{children}
			</button>
			{!isPreview && (
				<span role="status" className="block basis-full text-small empty:absolute">
					{status === "failed" && <PartFailed what="the privacy policy" failures={failures} />}
				</span>
			)}
			{Part && <Part open={open} onClose={close} text={text} openerRef={buttonRef} />}
		</>
	);
}
