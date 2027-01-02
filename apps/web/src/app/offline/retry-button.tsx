"use client";

import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";

/** Long enough to read why the page is about to change. */
const RELOAD_DELAY_MS = 800;

/**
 * The service worker answers at the address the reader asked for, so an empty
 * link reloads that address, and it does so without JavaScript. With
 * JavaScript, the page also loads itself once when the network returns.
 */
export function RetryButton() {
	const [backOnline, setBackOnline] = useState(false);

	useEffect(() => {
		// The event only: `navigator.onLine` is often wrong when the page opens.
		const onOnline = () => setBackOnline(true);
		window.addEventListener("online", onOnline, { once: true });
		return () => window.removeEventListener("online", onOnline);
	}, []);

	useEffect(() => {
		if (!backOnline) return;
		const timer = setTimeout(() => window.location.reload(), RELOAD_DELAY_MS);
		return () => clearTimeout(timer);
	}, [backOnline]);

	return (
		<>
			{/* biome-ignore lint/a11y/useValidAnchor: an empty address reloads the current one */}
			<a href="" className={buttonVariants({ size: "lg" })}>
				Try again
			</a>
			<p role="status" className="min-h-6 basis-full text-base text-foreground">
				{backOnline ? "Back online. Loading the page…" : null}
			</p>
		</>
	);
}
