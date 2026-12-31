"use client";

import { buttonVariants } from "fumadocs-ui/components/ui/button";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { Search } from "lucide-react";
import {
	Component,
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
} from "react";

/** What the loading dialog's field held when it closed: the words, and the caret or the selection. */
export type Typed = {
	text: string;
	start: number;
	end: number;
	/** Which end of a selection Shift and an arrow move next. */
	direction?: HTMLInputElement["selectionDirection"];
};

/**
 * Shown while the search code downloads, with the look and place of the real dialog. Its field takes
 * the first letters, and `typed` hands them over. It closes before the real dialog takes the focus,
 * which puts the focus back on the opener first.
 */
export function SearchLoading({
	open,
	onOpenChange,
	typed,
}: SharedProps & { typed: RefObject<Typed> }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const field = useRef<HTMLInputElement>(null);
	useLayoutEffect(() => {
		const element = dialog.current;
		const input = field.current;
		if (!open || !element || !input) return;
		element.showModal();
		// The words of an earlier opening are selected, as in the real dialog.
		input.select();
		return () => {
			// Read at the end, and not on events: a key still held down, or the selection above, sends none in time.
			typed.current = {
				text: input.value,
				start: input.selectionStart ?? input.value.length,
				end: input.selectionEnd ?? input.value.length,
				direction: input.selectionDirection,
			};
			element.close();
		};
	}, [open, typed]);
	return (
		<dialog
			ref={dialog}
			className="ld-search fixed top-4 left-1/2 w-[calc(100%-1rem)] max-w-screen-sm -translate-x-1/2 rounded-xl border bg-fd-popover text-fd-popover-foreground open:animate-fd-dialog-in backdrop:bg-fd-overlay backdrop:backdrop-blur-xs open:backdrop:animate-fd-fade-in"
			aria-labelledby="ld-search-loading"
			onClose={(event) => {
				// Not when the real dialog has just taken its place.
				if (event.currentTarget.isConnected && !event.currentTarget.open) onOpenChange(false);
			}}
		>
			<div className="ld-search-row flex items-center border-b">
				<Search aria-hidden="true" className="size-5 text-fd-muted-foreground" />
				<input
					ref={field}
					aria-label="Search the docs"
					placeholder="Search the docs"
					autoComplete="off"
					enterKeyHint="search"
					className="w-0 flex-1 bg-transparent placeholder:text-fd-muted-foreground"
				/>
				<button
					type="button"
					className={buttonVariants({ color: "outline", size: "sm" })}
					onClick={() => dialog.current?.close()}
				>
					Close
				</button>
			</div>
			<p id="ld-search-loading" className="ld-search-message">
				Loading search…
			</p>
		</dialog>
	);
}

/** A plain dialog, because the one search uses could not be downloaded either. */
function Unavailable({ open, onOpenChange }: SharedProps) {
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		const element = dialog.current;
		if (open) {
			element?.showModal();
			// Not on "Reload page": a reader who is still typing would press it with Space.
			element?.focus();
		}
		return () => element?.close();
	}, [open]);
	return (
		<dialog
			ref={dialog}
			tabIndex={-1}
			className="ld-search-message ld-search-unavailable"
			aria-labelledby="ld-search-unavailable"
			onKeyDown={(event) => {
				// On the box itself Space would scroll the page behind it.
				if (event.key === " " && event.target === event.currentTarget) event.preventDefault();
			}}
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
