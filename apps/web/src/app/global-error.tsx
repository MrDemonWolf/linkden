"use client";

import { useEffect, useLayoutEffect } from "react";
import { lateErrorPage } from "@/components/page-load-error";
import {
	ADMIN_DEFAULT_THEME,
	ADMIN_PATH,
	PublicRouteModeScript,
	readPageColorMode,
} from "@/components/public/color-mode-script";
import "../index.css";

const Message = lateErrorPage(async () => {
	const part = await import("@/components/branded-error");
	return part.GlobalErrorMessage;
});

/** What PublicRouteModeScript paints. An inline script does not run when React adds it later. */
function paintColorMode() {
	let mode: string = readPageColorMode();
	if (ADMIN_PATH.test(location.pathname)) {
		const saved = localStorage.getItem("theme") ?? ADMIN_DEFAULT_THEME;
		if (saved !== "system") mode = saved;
	}
	const root = document.documentElement;
	root.classList.toggle("dark", mode === "dark");
	root.style.colorScheme = mode;
}

/**
 * Last resort: the root layout or its providers crashed, so this replaces the
 * whole document and may use none of them. Reloading is the only way back.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
	useLayoutEffect(() => {
		try {
			paintColorMode();
		} catch {
			// Storage is blocked: the light palette is complete on its own.
		}
	}, []);
	useEffect(() => {
		console.error("[global error boundary]", error);
	}, [error]);

	return (
		<html lang="en" suppressHydrationWarning>
			<body
				className="antialiased"
				style={{ "--font-mono": "ui-monospace, monospace" } as React.CSSProperties}
			>
				<title>Something went wrong</title>
				<PublicRouteModeScript />
				<Message error={error} />
			</body>
		</html>
	);
}
