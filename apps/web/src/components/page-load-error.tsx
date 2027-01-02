"use client";

import { createElement, lazy, Suspense, useEffect, useState } from "react";

/**
 * Names the browser tab. An error page cannot export metadata, and Next can add
 * the failed page's title after the error has rendered, so the title is held.
 */
export function useErrorTitle(title: string) {
	useEffect(() => {
		let previous = document.title;
		const hold = () => {
			if (document.title === title) return;
			previous = document.title;
			document.title = title;
		};
		hold();
		const observer = new MutationObserver(hold);
		observer.observe(document.head, { childList: true, subtree: true, characterData: true });
		return () => {
			observer.disconnect();
			document.title = previous;
		};
	}, [title]);
}

/**
 * Shown when the API is unreachable while server-rendering the public page. It
 * stands in for the owner's page, so it carries no LinkDen name, mark or scene.
 */
export function PageLoadError() {
	const [reloading, setReloading] = useState(false);

	useErrorTitle("This page didn't load");

	return (
		<main className="flex min-h-dvh items-center justify-center bg-background px-[min(1.5rem,6vw)] py-10 text-foreground">
			<div className="w-full max-w-sm rounded-2xl border border-border bg-card p-[min(2rem,8vw)] text-center">
				<div role="alert">
					<h1 className="text-xl font-semibold text-balance">This page didn't load</h1>
					<p className="mt-2 text-base text-pretty text-muted-foreground">
						The site isn't responding right now. Try again in a minute.
					</p>
				</div>
				{/* A plain button on purpose: this page is in every visitor's first download, and the
				    shared Button would bring 25 KB along (scripts/public-page-js.ts). With enlarged
				    text the label wraps instead of running out of the card. */}
				<button
					type="button"
					aria-busy={reloading || undefined}
					aria-disabled={reloading || undefined}
					className="mt-6 inline-flex min-h-11 max-w-full min-w-38 cursor-pointer touch-manipulation items-center justify-center rounded-md border border-transparent bg-primary px-5 py-2 text-ui font-medium whitespace-normal text-primary-foreground select-none focus-ring hover:bg-primary-hover active:bg-primary-pressed aria-busy:cursor-progress md:text-sm"
					onClick={() => {
						if (reloading) return;
						setReloading(true);
						window.location.reload();
					}}
				>
					{reloading ? "Trying again…" : "Try again"}
				</button>
			</div>
		</main>
	);
}

/** A stalled download gets the plain page, which has a button, instead of waiting for ever. */
const LATE_PAGE_MS = 3_000;

/**
 * An error page that is not in every visitor's first download (scripts/public-page-js.ts).
 * The plain page stands in for good when it can't be loaded or takes too long, so nothing
 * changes under a reader who is already on the button.
 */
export function lateErrorPage<P extends object>(load: () => Promise<React.ComponentType<P>>) {
	const Page = lazy<React.ComponentType<P>>(async () => ({
		default: await Promise.race([
			load().catch(() => PageLoadError),
			new Promise<typeof PageLoadError>((resolve) => {
				setTimeout(resolve, LATE_PAGE_MS, PageLoadError);
			}),
		]),
	}));
	return function LateErrorPage(props: P) {
		return (
			<Suspense
				fallback={
					<p className="grid min-h-dvh place-items-center bg-background p-6 text-foreground">
						Something went wrong
					</p>
				}
			>
				{createElement(Page, props)}
			</Suspense>
		);
	};
}
