"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

/**
 * Browser and PWA status bar color. It follows the console's own light/dark
 * choice rather than the OS setting, because the console defaults to dark and
 * has its own toggle. The values match `--card` (the top bar) in `src/index.css`.
 */
export function AdminThemeColor() {
	const { resolvedTheme } = useTheme();
	// The first client render has to match the server, which can't know the theme.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	const light = mounted && resolvedTheme === "light";
	return <meta name="theme-color" content={light ? "#FFFFFF" : "#161A23"} />;
}
