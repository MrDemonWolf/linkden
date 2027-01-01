import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	button,
	type Message,
	renderInbox,
	row,
	server,
} from "@/app/admin/inbox/__tests__/inbox-harness";
import { Button } from "@/components/ui/button";
import { AdminFooter } from "../admin-footer";
import { LoadingRegion } from "../skeleton-rows";
import { StickySaveBar } from "../sticky-save-bar";

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_APP_VERSION", "0.5.0"));
afterEach(() => {
	cleanup();
	vi.unstubAllEnvs();
});

/** Whether the footer's own rule hides it, which jsdom has no stylesheet for. */
const isFooterHidden = () => {
	const footer = screen.getByRole("contentinfo");
	const [, selector = ""] = footer.className.match(/(?:^|\s)in-\[(\S+)\]:invisible/) ?? [];
	expect(selector).not.toBe("");
	return footer.closest(selector) !== null;
};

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

	it.each([
		[
			"hidden while a whole page loads",
			true,
			<LoadingRegion key="page" page label="Loading…">
				rows
			</LoadingRegion>,
		],
		[
			"visible while a part of a page loads",
			false,
			<LoadingRegion key="part" label="Loading…">
				rows
			</LoadingRegion>,
		],
		[
			"visible beside a busy button",
			false,
			<Button key="button" loading>
				Save
			</Button>,
		],
	])("is %s", (_, isHidden, busy) => {
		render(
			<>
				{busy}
				<AdminFooter brandingEnabled />
			</>,
		);
		expect(document.querySelector("[aria-busy=true]")).not.toBeNull();
		expect(isFooterHidden()).toBe(isHidden);
	});

	it("is hidden on the Inbox's first load only, not when a filter loads the list", async () => {
		const list = () => document.querySelector("[aria-busy=true][aria-hidden=true]");
		let answer = (_rows: Message[]) => {};
		server.list.mockImplementation(() => new Promise<Message[]>((done) => (answer = done)));
		render(<AdminFooter brandingEnabled />);
		renderInbox();
		await waitFor(() => expect(server.list).toHaveBeenCalledOnce());
		expect(list()).not.toBeNull();
		expect(isFooterHidden()).toBe(true);

		await act(async () => answer(server.messages));
		await row("Sam");
		expect(isFooterHidden()).toBe(false);

		fireEvent.click(button(/^Read$/));
		await waitFor(() => expect(list()).not.toBeNull());
		expect(isFooterHidden()).toBe(false);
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
