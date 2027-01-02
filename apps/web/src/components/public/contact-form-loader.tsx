"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { ContactDialogProps } from "./contact-dialog";
import type { ContactFormProps } from "./contact-form-layout";
import { palette } from "./page-colors";
import { PartFailed, useLazyPart } from "./use-lazy-part";

const loadForm = () => import("./contact-form");
const loadDialog = () => import("./contact-dialog");

/** Slower than this, the arrival is worth saying. */
const SLOW_MS = 1000;

interface LoaderProps extends ContactFormProps {
	/** "dialog": a button that opens the form. "inline": the form on the page. */
	mode: "dialog" | "inline";
	/** The card's or the dialog's heading. */
	title: string;
	buttonClassName?: string;
	buttonStyle?: React.CSSProperties;
	/** The button's label, or the empty boxes that hold the form's place. */
	children: ReactNode;
}

/** The contact form, downloaded only by a page that has one. */
export function ContactFormLoader({ mode, ...props }: LoaderProps) {
	return mode === "dialog" ? <DialogButton {...props} /> : <InlineForm {...props} />;
}

type ModeProps = Omit<LoaderProps, "mode">;

function DialogButton({ title, buttonClassName, buttonStyle, children, ...form }: ModeProps) {
	const buttonRef = useRef<HTMLButtonElement>(null);
	const { Part, open, status, failures, preload, press, close } = useLazyPart<ContactDialogProps>(
		loadDialog,
		buttonRef,
	);
	const live = !form.isPreview;

	return (
		<div data-ld-form-ready={Part ? "" : undefined}>
			<button
				ref={buttonRef}
				type="button"
				aria-haspopup="dialog"
				aria-expanded={!!Part && open}
				aria-busy={(open && !Part) || undefined}
				data-ld-needs-js=""
				data-ld-print="hide"
				className={buttonClassName}
				style={buttonStyle}
				onPointerEnter={live ? preload : undefined}
				onFocus={live ? preload : undefined}
				onClick={live ? press : undefined}
			>
				{children}
			</button>
			{live && (
				<span role="status" className="mt-2 block text-center text-small empty:mt-0">
					{status === "failed" && <PartFailed what="the form" failures={failures} />}
				</span>
			)}
			{Part && <Part {...form} title={title} open={open} onClose={close} openerRef={buttonRef} />}
		</div>
	);
}

/**
 * The boxes and the message about them share one grid cell, so a failure takes
 * no more room than the form would have.
 */
function InlineForm({
	title,
	buttonClassName: _class,
	buttonStyle: _style,
	children,
	...form
}: ModeProps) {
	const boxRef = useRef<HTMLDivElement>(null);
	const againRef = useRef<HTMLButtonElement>(null);
	const started = useRef(0);
	const [slow, setSlow] = useState(false);
	const refocus = useRef(false);
	const { Part, status, failures, press } = useLazyPart<ContactFormProps>(loadForm, boxRef, {
		always: true,
		onArrive: () => {
			setSlow(performance.now() - started.current > SLOW_MS);
			// "Try again" goes away with the arrival: note now whether it has focus.
			refocus.current = !!againRef.current && document.activeElement === againRef.current;
		},
	});
	useEffect(() => {
		started.current = performance.now();
	}, []);
	useEffect(() => {
		// To the box, not a field: that would open the keyboard for someone.
		if (Part && refocus.current) boxRef.current?.focus();
	}, [Part]);

	const failed = !Part && failures > 0;
	const waiting = !Part && !failed;
	return (
		<div className="relative grid" data-ld-form-ready={Part ? "" : undefined}>
			{/* biome-ignore lint/a11y/useSemanticElements: a named box for focus, not a form fieldset */}
			<div
				ref={boxRef}
				role="group"
				aria-label={title}
				lang={form.blockTitle ? undefined : "en"}
				tabIndex={-1}
				aria-busy={!Part || undefined}
				// transition-none: the reduced-motion rule gives everything a tiny transition, and
				// a box still changing from invisible refuses focus.
				className={`col-start-1 row-start-1 min-w-0 rounded-md transition-none focus-visible:outline-2 focus-visible:outline-offset-2 ${failed ? "invisible" : waiting ? "opacity-40" : ""}`}
				style={{ outlineColor: palette.fieldFocus }}
			>
				{Part ? <Part {...form} /> : children}
			</div>
			<div
				lang="en"
				data-ld-needs-js=""
				data-ld-print="hide"
				className={
					failed
						? "col-start-1 row-start-1 flex min-w-0 flex-col items-center justify-center gap-3 text-center text-small"
						: waiting
							? // `relative`: the faded boxes are a layer of their own and would paint over the words.
								"relative col-start-1 row-start-1 self-center justify-self-center rounded-md px-4 py-2 text-center text-small"
							: "sr-only"
				}
				style={waiting ? { backgroundColor: palette.card, color: palette.cardFg } : undefined}
			>
				<p role="status" lang="en" dir="ltr">
					{Part ? (
						slow && "The form is ready."
					) : status === "failed" ? (
						<PartFailed what="the form" failures={failures} />
					) : (
						"Loading the form…"
					)}
				</p>
				{failed && (
					<button
						ref={againRef}
						type="button"
						onClick={press}
						aria-busy={status === "loading" || undefined}
						className="min-h-11 rounded-md border px-4 font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
						style={{ borderColor: palette.fieldEdge, outlineColor: palette.fieldFocus }}
					>
						Try again
					</button>
				)}
			</div>
		</div>
	);
}
