"use client";

import { useEffect } from "react";

/**
 * The browser bar follows the site's theme switch. Each page sends one color for a light device
 * and one for a dark device; this writes the one for the theme in use into both.
 */
export function ThemeColor() {
	useEffect(() => {
		const root = document.documentElement;
		const apply = () => {
			const metas = [
				...document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][media]'),
			];
			// A value that is not ours came from the page, so it is that device's color.
			for (const meta of metas) {
				if (meta.content !== meta.dataset.applied) meta.dataset.page = meta.content;
			}
			const theme = root.classList.contains("dark") ? "dark" : "light";
			const chosen = metas.find((meta) => meta.getAttribute("media")?.includes(`: ${theme})`))
				?.dataset.page;
			if (!chosen) return;
			for (const meta of metas) {
				meta.dataset.applied = chosen;
				// Writing the same value again would call this again, without end.
				if (meta.content !== chosen) meta.content = chosen;
			}
		};
		apply();
		// The switch changes the class; a move to another page changes the colors.
		const observer = new MutationObserver(apply);
		observer.observe(root, { attributes: true, attributeFilter: ["class"] });
		observer.observe(document.head, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["content"],
		});
		return () => observer.disconnect();
	}, []);
	return null;
}
