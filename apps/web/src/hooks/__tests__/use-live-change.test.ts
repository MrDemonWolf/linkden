import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LIVE_CHANGE_DELAY_MS, useLiveChange } from "../use-live-change";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

it("reports only the last value of a burst, then clears on unmount", () => {
	const onChange = vi.fn();
	const { rerender, unmount } = renderHook(
		({ value }: { value: string | null }) => useLiveChange(value, onChange),
		{ initialProps: { value: null as string | null } },
	);
	for (const value of ["a", "ab", "abc"]) rerender({ value });
	expect(onChange).not.toHaveBeenCalled();
	act(() => vi.advanceTimersByTime(LIVE_CHANGE_DELAY_MS));
	expect(onChange.mock.calls).toEqual([["abc"]]);

	rerender({ value: "abcd" });
	unmount();
	vi.runAllTimers();
	expect(onChange.mock.calls).toEqual([["abc"], [null]]);
});
