import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { usePreviewDark } from "../use-preview-dark";

afterEach(() => vi.unstubAllGlobals());

function systemPrefers(dark: boolean) {
	vi.stubGlobal("matchMedia", () => ({
		matches: dark,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
}

it("follows the default color mode, and the browser for system", () => {
	systemPrefers(true);
	const { result, rerender } = renderHook(({ mode }) => usePreviewDark(mode), {
		initialProps: { mode: undefined as string | undefined },
	});
	expect(result.current[0]).toBe(false); // settings still loading
	rerender({ mode: "system" });
	expect(result.current[0]).toBe(true);
	rerender({ mode: "light" });
	expect(result.current[0]).toBe(false);
	rerender({ mode: "dark" });
	expect(result.current[0]).toBe(true);
});

it("keeps the admin's own choice until the default changes", () => {
	systemPrefers(false);
	const { result, rerender } = renderHook(({ mode }) => usePreviewDark(mode), {
		initialProps: { mode: "dark" },
	});
	act(() => result.current[1](false));
	rerender({ mode: "dark" });
	expect(result.current[0]).toBe(false);
});
