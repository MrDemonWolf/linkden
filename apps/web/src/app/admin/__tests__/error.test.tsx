import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
	usePathname: () => "/admin/design",
	useRouter: () => router,
}));

import AdminError from "../error";
import AdminNotFound from "../not-found";

const error = Object.assign(new Error("secret detail"), { digest: "1234567890" });
const button = () => screen.getByRole("button", { name: /Try/ });

beforeEach(() => {
	vi.useFakeTimers();
	vi.clearAllMocks();
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
	cleanup();
	vi.advanceTimersByTime(1_000);
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("says what happened in one alert, with the reference and no raw error", () => {
	render(<AdminError error={error} reset={vi.fn()} />);
	const alert = screen.getByRole("alert");
	expect(alert.querySelector("h1")?.textContent).toBe("This page didn't load");
	expect(alert.textContent).toContain(
		"Try again. If it keeps failing, go to another part of the editor.",
	);
	expect(document.body.textContent).toContain("Error reference: 1234567890");
	expect(document.body.textContent).not.toContain("secret detail");
	expect(document.title).toBe("This page didn't load · LinkDen");
	// The editor's own <main> is around it.
	expect(screen.queryByRole("main")).toBeNull();
});

it("is busy while it tries again and keeps focus when that fails", () => {
	const reset = vi.fn();
	const first = render(<AdminError error={error} reset={reset} />);
	button().focus();
	fireEvent.click(button());
	fireEvent.click(button());
	expect(reset).toHaveBeenCalledTimes(1);
	expect(router.refresh).toHaveBeenCalledTimes(1);
	expect(button().getAttribute("aria-busy")).toBe("true");
	expect(document.activeElement).toBe(button());

	// The failed retry mounts a new boundary.
	first.unmount();
	render(<AdminError error={error} reset={reset} />);
	expect(button().getAttribute("aria-busy")).toBe("true");
	expect(document.activeElement).toBe(button());
	act(() => vi.advanceTimersByTime(400));
	expect(button().getAttribute("aria-busy")).not.toBe("true");
	expect(screen.getByRole("alert").textContent).toContain(
		"That didn't work. Try again in a few minutes, or go to another part of the editor.",
	);
	expect(document.activeElement).toBe(button());
});

it("sends an unknown address back to the blocks, without an alert", () => {
	render(<AdminNotFound />);
	expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy();
	expect(
		screen.getByText(
			"This editor page doesn't exist. Go to your blocks, or open Design, Inbox or Settings.",
		),
	).toBeTruthy();
	const link = screen.getByRole("link", { name: "Go to your blocks" });
	expect(link.getAttribute("href")).toBe("/admin/links");
	expect(screen.queryByRole("alert")).toBeNull();
	expect(screen.queryByRole("status")).toBeNull();
});
