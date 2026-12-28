import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
	useSearchParams: () => new URLSearchParams(window.location.search),
}));

import { isOnePane, useInboxAddress, useInboxSelection } from "../use-inbox-selection";

const setPanes = (count: 1 | 2) =>
	vi.stubGlobal("matchMedia", () => ({
		matches: count === 2,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("useInboxAddress", () => {
	beforeEach(() => window.history.replaceState(null, "", "/admin/inbox?filter=unread"));

	it("adds a step with one pane, so Back is the list, and keeps the filter", () => {
		setPanes(1);
		const push = vi.spyOn(window.history, "pushState");
		const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
		const { result, rerender } = renderHook(() => useInboxAddress());
		result.current.open("a");
		expect(push).toHaveBeenCalledOnce();
		expect(window.location.search).toBe("?filter=unread&message=a");
		rerender();
		result.current.close();
		expect(back).toHaveBeenCalledOnce();
	});

	it("replaces the address of a message that was opened first", () => {
		setPanes(1);
		window.history.replaceState(null, "", "/admin/inbox?message=a");
		const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
		const { result } = renderHook(() => useInboxAddress());
		result.current.close();
		expect(back).not.toHaveBeenCalled();
		expect(window.location.search).toBe("");
	});

	it("adds no step beside the list", () => {
		setPanes(2);
		const steps = window.history.length;
		const { result, rerender } = renderHook(() => useInboxAddress());
		result.current.open("a");
		rerender();
		result.current.open("b");
		expect(window.history.length).toBe(steps);
		expect(window.location.search).toBe("?filter=unread&message=b");
	});

	it("counts panes in rem, as the layout does, so larger text in the browser changes both", () => {
		vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1024px)" }));
		expect(isOnePane()).toBe(true);
		const steps = window.history.length;
		const { result } = renderHook(() => useInboxAddress());
		result.current.open("a");
		expect(window.history.length).toBe(steps + 1);
	});

	it("closes the message when a filter changes", () => {
		setPanes(2);
		window.history.replaceState(null, "", "/admin/inbox?message=a&form=x");
		const { result } = renderHook(() => useInboxAddress());
		result.current.setFilters({ filter: "read" });
		expect(window.location.search).toBe("?form=x&filter=read");
	});
});

describe("useInboxSelection", () => {
	it("counts only loaded rows, in the order of the list", () => {
		const { result, rerender } = renderHook(({ ids }) => useInboxSelection(ids), {
			initialProps: { ids: ["a", "b", "c"] },
		});
		act(() => result.current.start());
		act(() => result.current.toggle("c", true));
		act(() => result.current.toggle("a", true));
		expect(result.current.checkedIds).toEqual(["a", "c"]);
		expect(result.current).toMatchObject({ isAll: false, isSome: true });
		rerender({ ids: ["a", "b"] });
		expect(result.current.checkedIds).toEqual(["a"]);
		// It left the list, so it left the selection for good.
		rerender({ ids: ["a", "b", "c"] });
		expect(result.current.checkedIds).toEqual(["a"]);
		expect(result.current.isChecked("c")).toBe(false);
	});

	it("leaves the next selection alone when an answer from before Done arrives", () => {
		const ids = ["a", "b"];
		const { result } = renderHook(() => useInboxSelection(ids));
		const session = result.current.session();
		act(() => result.current.stop());
		act(() => result.current.toggle("a", true));
		act(() => result.current.drop(["a"], session));
		expect(result.current.checkedIds).toEqual(["a"]);
	});

	it("selects all, then none, drops what is done, and forgets on Done", () => {
		const ids = ["a", "b"];
		const { result } = renderHook(() => useInboxSelection(ids));
		act(() => result.current.start());
		act(() => result.current.toggleAll());
		expect(result.current).toMatchObject({ isAll: true, isSome: false });
		act(() => result.current.drop(["a"], result.current.session()));
		expect(result.current.checkedIds).toEqual(["b"]);
		act(() => result.current.toggleAll());
		act(() => result.current.toggleAll());
		expect(result.current.checkedIds).toEqual([]);
		act(() => result.current.toggle("a", true));
		act(() => result.current.stop());
		expect(result.current).toMatchObject({ isSelecting: false, checkedIds: [] });
	});
});
