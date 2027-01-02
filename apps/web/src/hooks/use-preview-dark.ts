"use client";

import { useEffect, useState } from "react";
import { useMediaQuery } from "./use-media-query";

/**
 * Whether a page's preview is dark. It follows the default color mode
 * ("system" = this browser's preference) until the admin flips it.
 */
export function usePreviewDark(colorMode: string | undefined) {
	const systemDark = useMediaQuery("(prefers-color-scheme: dark)");
	const [previewDark, setPreviewDark] = useState(false);
	useEffect(() => {
		if (colorMode === "dark") setPreviewDark(true);
		else if (colorMode === "light") setPreviewDark(false);
		else if (colorMode === "system") setPreviewDark(systemDark);
	}, [colorMode, systemDark]);
	return [previewDark, setPreviewDark] as const;
}
