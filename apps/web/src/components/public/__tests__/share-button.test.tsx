import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShareButton } from "../share-button";
import { allowSlowImports } from "./page-fixture";

vi.mock("qrcode", () => ({ toDataURL: async () => "data:image/png;base64,AA==" }));

allowSlowImports();
const button = () => screen.getByRole("button", { name: "Share this page", hidden: true });
const portal = () => document.getElementById("ld-portal");
const items = () => screen.getAllByRole("menuitem");
const press = (init?: MouseEventInit) => {
	button().focus();
	fireEvent.click(button(), init);
};

beforeEach(() => {
	render(
		<>
			<ShareButton title="Ada" />
			<div id="ld-portal" />
		</>,
	);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	window.history.replaceState(null, "", "/");
});

describe("ShareButton", () => {
	it.each([
		["a key press", () => press({ detail: 0 }), "Copy link", "QR code"],
		["Arrow Down", () => fireEvent.keyDown(button(), { key: "ArrowDown" }), "Copy link", "QR code"],
		["Arrow Up", () => fireEvent.keyDown(button(), { key: "ArrowUp" }), "QR code", "Copy link"],
		["the pointer", () => press({ detail: 1 }), null, "Copy link"],
	])("opened with %s, focus and Arrow Down go on from there", async (_, open, first, then) => {
		open();
		const menu = await screen.findByRole("menu", { name: "Share this page" });
		expect(portal()).toContainElement(menu);
		await waitFor(() =>
			expect(document.activeElement).toBe(
				first ? screen.getByRole("menuitem", { name: first }) : menu,
			),
		);
		fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
		await waitFor(() => expect(screen.getByRole("menuitem", { name: then })).toHaveFocus());
	});

	it.each([
		["Enter", () => press({ detail: 0 })],
		["the pointer", () => press({ detail: 1 })],
		["Arrow Down", () => fireEvent.keyDown(button(), { key: "ArrowDown" })],
	])("after Arrow Up, %s changes nothing while the menu loads", async (_, second) => {
		cleanup();
		vi.resetModules();
		let arrive = () => {};
		const held = new Promise<void>((resolve) => {
			arrive = resolve;
		});
		vi.doMock("../share-menu", async (original) => {
			await held;
			return original();
		});
		const { ShareButton: Fresh } = await import("../share-button");
		render(
			<>
				<Fresh title="Ada" />
				<div id="ld-portal" />
			</>,
		);
		fireEvent.keyDown(button(), { key: "ArrowUp" });
		expect(button()).toHaveAttribute("aria-busy", "true");
		second();
		arrive();
		const last = await screen.findByRole("menuitem", { name: "QR code" });
		await waitFor(() => expect(last).toHaveFocus());
		vi.doUnmock("../share-menu");
	});

	it("Escape and a second press close it, with focus on the button", async () => {
		press();
		await screen.findByRole("menu", {});
		await waitFor(() => expect(items()[0]).toHaveFocus());
		fireEvent.keyDown(document.activeElement!, { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
		await waitFor(() => expect(button()).toHaveFocus());
		press();
		await screen.findByRole("menu");
		expect(button()).toHaveAttribute("aria-expanded", "true");
		fireEvent.click(button());
		await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
		await waitFor(() => expect(button()).toHaveFocus());
	});

	it("shows the QR code, and says in the page's own box that the link was copied", async () => {
		const writeText = vi.fn(async () => {});
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		window.history.replaceState(null, "", "/?fbclid=x");
		press();
		// Large text: never wider than the window.
		const menu = await screen.findByRole("menu");
		expect(menu).toHaveClass(
			"min-w-[min(11rem,var(--available-width))]",
			"max-w-(--available-width)",
		);
		expect(menu).not.toHaveClass("min-w-44");
		fireEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }));
		expect(portal()).toContainElement(await screen.findByText("Link copied"));
		// The page's own address, without what the app the visitor came from added.
		expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/`);
		// In the page's own colors, and above the privacy banner.
		const toast = screen.getByText("Link copied").closest<HTMLElement>("[data-sonner-toast]")!;
		expect(toast).not.toHaveAttribute("data-rich-colors", "true");
		expect(toast).toHaveStyle({ fontSize: "0.875rem" });
		expect(toast.parentElement!.style.getPropertyValue("--offset-bottom")).toContain(
			"--ld-consent-h",
		);

		press();
		fireEvent.click(await screen.findByRole("menuitem", { name: "QR code" }));
		const dialog = await screen.findByRole("dialog", {
			name: "Scan with a phone camera to open this page",
		});
		expect(portal()).toContainElement(dialog);
		expect(dialog.style.borderRadius).toBe("28px");
		const code = await within(dialog).findByRole("img");
		expect(code).toHaveAttribute("alt", "QR code linking to this page");
		// Square, and its size doesn't follow the text's.
		expect(code.parentElement).toHaveClass(
			"aspect-square",
			"w-[min(240px,100%,calc(100dvh-32px))]",
		);
		expect(code.parentElement).not.toHaveClass("h-60");
		expect(within(dialog).getByText(window.location.origin)).toBeTruthy();
	});

	it("shows the address where nothing can copy it", async () => {
		vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
		window.history.replaceState(null, "", "/?fbclid=x");
		press();
		fireEvent.click(await screen.findByRole("menuitem", { name: "Copy link" }));
		const link = await screen.findByRole<HTMLInputElement>("textbox", { name: "Link" });
		expect(link.value).toBe(`${window.location.origin}/`);
		await act(async () => {});
	});
});
