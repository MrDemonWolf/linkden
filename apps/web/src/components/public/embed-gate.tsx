"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { hasConsent, onConsentChange } from "./consent-store";
import { palette } from "./page-colors";

/**
 * Holds an embed back until the visitor allows it: loading the frame sends
 * their IP address to the service. Whatever opened it, a later "no" closes it.
 */
export function EmbedGate({
	frame,
	title,
	titleLang,
	ratioClass,
	stored,
	loadLabel,
	children,
}: {
	/** The player, drawn by embed-block.tsx. It loads nothing until it is on the page. */
	frame: ReactNode;
	/** Names the frame and the box around it. */
	title: string;
	/** "en" when the title is LinkDen's own. */
	titleLang?: "en";
	ratioClass: string;
	/** The privacy banner offers this choice, so an answer saved there counts. */
	stored: boolean;
	loadLabel: string;
	/** The notice a visitor agrees to with Load. */
	children: ReactNode;
}) {
	const [open, setOpen] = useState(false);
	const boxRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!stored) return;
		const stop = onConsentChange((consent) => setOpen(consent.functional));
		if (hasConsent()) setOpen(true);
		return stop;
	}, [stored]);

	return (
		// biome-ignore lint/a11y/useSemanticElements: a named box for focus, not a form fieldset
		<div
			ref={boxRef}
			role="group"
			tabIndex={-1}
			aria-label={title}
			lang={titleLang}
			className="grid min-w-0 grid-cols-1 overflow-hidden rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid"
			style={{ outlineColor: palette.fg, backgroundColor: open ? palette.muted : undefined }}
			data-ld-print="hide"
			data-ld-needs-js=""
		>
			{/* Preserve the selected ratio as a minimum; the notice can make a narrow tile taller. */}
			<div aria-hidden="true" className={`col-start-1 row-start-1 min-w-0 w-full ${ratioClass}`} />
			{/* Behind an open player it stays, unseen, so the box keeps its height and nothing
			    below moves. */}
			<div
				className="col-start-1 row-start-1 flex min-h-40 min-w-0 w-full max-w-full flex-col items-center justify-center gap-3 p-4 text-center"
				style={{
					visibility: open ? "hidden" : undefined,
					backgroundColor: palette.muted,
					color: palette.mutedFg,
					transition: "background-color 0.5s ease, color 0.5s ease",
				}}
			>
				{children}
				<button
					type="button"
					lang="en"
					onClick={() => {
						setOpen(true);
						// The button goes away: the box stays while the player loads.
						boxRef.current?.focus({ preventScroll: true });
					}}
					className="min-h-11 min-w-0 max-w-full whitespace-normal rounded-md px-3 py-2 text-small font-medium forced-colors:border underline-offset-4 [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
					style={{
						border: `1px solid ${palette.primaryEdge}`,
						backgroundColor: palette.primary,
						color: palette.onPrimary,
						outlineColor: palette.ring,
					}}
				>
					{loadLabel}
				</button>
			</div>
			{open && (
				<div className={`col-start-1 row-start-1 min-w-0 self-center ${ratioClass}`}>{frame}</div>
			)}
		</div>
	);
}
