"use client";

import type { SharedProps } from "fumadocs-ui/contexts/search";
import { Component, type ReactNode, useEffect, useLayoutEffect, useRef } from "react";

/**
 * Shown while the search code downloads, after 150ms so a fast connection never sees it. It closes
 * before the real dialog takes the focus, which puts the focus back on the opener first.
 */
export function SearchLoading({ open, onOpenChange }: SharedProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	useLayoutEffect(() => {
		const element = dialog.current;
		if (!open || !element) return;
		const timer = setTimeout(() => element.showModal(), 150);
		return () => {
			clearTimeout(timer);
			if (element.open) element.close();
		};
	}, [open]);
	return (
		<dialog
			ref={dialog}
			className="ld-search-message ld-search-unavailable"
			aria-labelledby="ld-search-loading"
			aria-busy="true"
			onClose={(event) => {
				// Not when the real dialog has just taken its place.
				if (event.currentTarget.isConnected && !event.currentTarget.open) onOpenChange(false);
			}}
		>
			<p id="ld-search-loading">Loading search…</p>
			<button type="button" onClick={() => dialog.current?.close()}>
				Close
			</button>
		</dialog>
	);
}

/** A plain dialog, because the one search uses could not be downloaded either. */
function Unavailable({ open, onOpenChange }: SharedProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const element = dialog.current;
		if (open) element?.showModal();
		return () => element?.close();
	}, [open]);
	return (
		<dialog
			ref={dialog}
			className="ld-search-message ld-search-unavailable"
			aria-labelledby="ld-search-unavailable"
			onClose={(event) => {
				// In development React opens this twice, and the first close arrives after the second opening.
				if (event.currentTarget.isConnected && !event.currentTarget.open) onOpenChange(false);
			}}
		>
			<p id="ld-search-unavailable">
				Couldn't load search. Check your connection, then reload this page.
			</p>
			<div>
				{/* Browsers remember a script that failed, so only a new page load asks for it again. */}
				<button type="button" onClick={() => window.location.reload()}>
					Reload page
				</button>
				<button type="button" onClick={() => dialog.current?.close()}>
					Close
				</button>
			</div>
		</dialog>
	);
}

/** Search code arrives on first use. Without this, a lost connection would replace the page. */
export class SearchBoundary extends Component<
	SharedProps & { children: ReactNode },
	{ failed: boolean }
> {
	state = { failed: false };

	static getDerivedStateFromError() {
		return { failed: true };
	}

	render() {
		const { children, open, onOpenChange } = this.props;
		return this.state.failed ? <Unavailable open={open} onOpenChange={onOpenChange} /> : children;
	}
}
