import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LG_QUERY, useMediaQuery } from "../use-media-query";

afterEach(() => vi.unstubAllGlobals());

/** A window as wide as these, with the text size the person set in the browser. */
function open(width: number, textSize: number) {
	const sizes = { px: 1, rem: textSize };
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: [...query.matchAll(/min-width: ([\d.]+)(px|rem)/g)].every(
			([, size, unit]) => width >= Number(size) * sizes[unit as "px" | "rem"],
		),
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	return renderHook(() => useMediaQuery(LG_QUERY)).result.current;
}

// Tailwind's `lg:` is 64rem. When the two disagree, the preview stands under the form and the
// header has no button for it.
it.each([
	[1023, 16, false],
	[1024, 16, true],
	[1279, 20, false],
	[1280, 20, true],
	[1440, 24, false],
	[1536, 24, true],
])(
	"says at %ipx wide with %ipx text whether the preview is beside the work: %s",
	(width, text, is) => {
		expect(open(width, text)).toBe(is);
	},
);
