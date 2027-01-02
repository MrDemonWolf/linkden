import { useEffect } from "react";

export const LIVE_CHANGE_DELAY_MS = 50;

/**
 * Hands a form's in-progress `value` (memoized; null once saved) to the page's
 * live preview, and clears it on unmount. Debounced because the page and its
 * preview re-render on each change: a burst of keystrokes (a text expander)
 * that outruns them makes React throw "Maximum update depth exceeded" and drop
 * a character.
 */
export function useLiveChange<T>(value: T | null, onChange?: (value: T | null) => void) {
	useEffect(() => {
		const timer = setTimeout(() => onChange?.(value), LIVE_CHANGE_DELAY_MS);
		return () => clearTimeout(timer);
	}, [value, onChange]);
	useEffect(() => () => onChange?.(null), [onChange]);
}
