"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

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
				<Button
					size="lg"
					// With enlarged text the label wraps instead of running out of the card.
					className="mt-6 h-auto min-h-11 max-w-full shrink py-2 whitespace-normal md:text-sm"
					loading={reloading}
					loadingText="Trying again…"
					onClick={() => {
						setReloading(true);
						window.location.reload();
					}}
				>
					Try again
				</Button>
			</div>
		</main>
	);
}
