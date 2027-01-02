"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { SegmentedControl } from "@/components/ui/segmented-control";

const THEME_OPTIONS = [
	{ value: "light", icon: Sun, label: "Light" },
	{ value: "dark", icon: Moon, label: "Dark" },
	{ value: "system", icon: Monitor, label: "Match device" },
] as const;

/**
 * The editor's own light and dark, not the page's: that is why it is named
 * "Editor theme". An icon-only segmented control, where each item's label is its
 * name and its tooltip.
 *
 * `mounted` gates only the *value*, not the markup: the first client render
 * has to match the server's (no theme known yet), or next-themes' localStorage
 * read would trip a hydration mismatch.
 */
export function ThemeToggle() {
	const { setTheme, theme } = useTheme();
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);

	return (
		<SegmentedControl<string>
			aria-label="Editor theme"
			value={mounted ? theme : null}
			onValueChange={setTheme}
			options={THEME_OPTIONS}
			iconOnly
		/>
	);
}
