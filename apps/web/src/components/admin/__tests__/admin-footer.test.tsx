import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { AdminFooter } from "../admin-footer";
import { LoadingRegion } from "../skeleton-rows";
import { StickySaveBar } from "../sticky-save-bar";

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_APP_VERSION", "0.5.0"));
afterEach(() => {
	cleanup();
	vi.unstubAllEnvs();
});

describe("admin footer", () => {
	it("keeps branding accessible and opens the project link safely", () => {
		render(<AdminFooter brandingEnabled />);
		const link = screen.getByRole("link", { name: /Powered by LinkDen/ });
		expect(link.getAttribute("target")).toBe("_blank");
		expect(link.getAttribute("rel")).toBe("noopener noreferrer");
		expect(link.classList).toContain("gap-2");
		// The room a toast takes, so the link can scroll clear of it on a phone.
		expect(screen.getByRole("contentinfo").className).toContain("var(--toast-room,0rem)");
		expect(screen.getByText("Version 0.5.0")).not.toBeNull();
	});

	it("adds no room for a toast while the save bar is pinned, because the toast is above the bar", () => {
		const page = (isDirty: boolean) => (
			<>
				<StickySaveBar isDirty={isDirty} isSaving={false} onSave={vi.fn()} onDiscard={vi.fn()} />
				<AdminFooter brandingEnabled />
			</>
		);
		const { rerender } = render(page(true));
		const footer = screen.getByRole("contentinfo");
		const [, selector = ""] =
			footer.className.match(/(?:^|\s)in-\[(\S+)\]:\[--toast-room:0rem\]/) ?? [];
		expect(selector).not.toBe("");
		expect(footer.closest(selector)).toBe(document.body);
		// In a small window the bar rests in the page and the toast is not above it.
		const bar = document.querySelector("[data-save-surface]");
		bar?.setAttribute("data-in-flow", "true");
		expect(footer.closest(selector)).toBeNull();
		bar?.removeAttribute("data-in-flow");
		rerender(page(false));
		expect(footer.closest(selector)).toBeNull();
	});

	it("is hidden while a page loads, so arriving content never pushes it down in view", () => {
		const page = (isLoading: boolean) => (
			<>
				{isLoading ? (
					<LoadingRegion label="Loading…">rows</LoadingRegion>
				) : (
					<Button loading>Save changes</Button>
				)}
				<AdminFooter brandingEnabled />
			</>
		);
		const { rerender } = render(page(true));
		const footer = screen.getByRole("contentinfo");
		const [, selector = ""] = footer.className.match(/(?:^|\s)in-\[(\S+)\]:invisible/) ?? [];
		expect(selector).not.toBe("");
		expect(footer.closest(selector)).toBe(document.body);
		// A busy button is no loading page.
		rerender(page(false));
		expect(screen.getByRole("button", { busy: true })).not.toBeNull();
		expect(footer.closest(selector)).toBeNull();
	});

	it("shows the version alone when branding is off, and no theme switch", () => {
		render(<AdminFooter brandingEnabled={false} />);
		expect(screen.queryByRole("link")).toBeNull();
		expect(screen.getByText("Version 0.5.0")).not.toBeNull();
		expect(screen.queryByRole("radiogroup")).toBeNull();
	});

	it("labels development builds without putting that label on production", () => {
		vi.stubEnv("NODE_ENV", "development");
		const { rerender } = render(<AdminFooter brandingEnabled />);
		expect(screen.getByText("Development")).not.toBeNull();
		vi.stubEnv("NODE_ENV", "production");
		rerender(<AdminFooter brandingEnabled />);
		expect(screen.queryByText("Development")).toBeNull();
	});
});
