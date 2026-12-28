import { useSyncExternalStore } from "react";
import { type ColorMode, readPageColorMode, watchPageColorMode } from "./color-mode-script";

/**
 * The page's mode as a value, for the few things drawn outside our CSS: the
 * shader banner, the spam check and the toasts. Everything else takes a name
 * from page-colors.ts. In its own file because server files import
 * color-mode-script.tsx, and Next allows no hook there.
 */
export function usePageColorMode(initial: ColorMode = "light"): ColorMode {
	return useSyncExternalStore(watchPageColorMode, readPageColorMode, () => initial);
}
