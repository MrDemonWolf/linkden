import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RetryButton } from "../retry-button";

const reload = vi.fn();

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("location", { ...window.location, reload });
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	reload.mockClear();
});

describe("offline retry", () => {
	it("is a link to the current address, so it works without JavaScript", () => {
		expect(renderToStaticMarkup(<RetryButton />)).toMatch(/<a href=""[^>]*>Try again<\/a>/);
	});

	it("says that the network is back, then reloads once", () => {
		render(<RetryButton />);
		const status = screen.getByRole("status");
		expect(status.textContent).toBe("");
		fireEvent(window, new Event("online"));
		fireEvent(window, new Event("online"));
		expect(status.textContent).toBe("Back online. Loading the page…");
		expect(reload).not.toHaveBeenCalled();
		act(() => vi.advanceTimersByTime(5_000));
		expect(reload).toHaveBeenCalledOnce();
	});

	it("does not reload after the reader has left", () => {
		const { unmount } = render(<RetryButton />);
		fireEvent(window, new Event("online"));
		unmount();
		vi.advanceTimersByTime(5_000);
		expect(reload).not.toHaveBeenCalled();
	});
});
