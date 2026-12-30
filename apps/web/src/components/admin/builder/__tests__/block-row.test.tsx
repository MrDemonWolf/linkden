import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FULL_PAGE } from "../block-messages";
import { BlockRow, BlockRowCopy } from "../block-row";
import type { Block } from "../builder-constants";

afterEach(cleanup);

const block = (patch: Partial<Block> = {}): Block => ({
	id: "a",
	type: "link",
	title: "Portfolio",
	url: "https://example.com",
	icon: null,
	embedType: null,
	embedUrl: null,
	socialIcons: null,
	isEnabled: true,
	position: 0,
	status: "published",
	scheduledStart: null,
	scheduledEnd: null,
	config: "{}",
	createdAt: new Date(),
	updatedAt: new Date(),
	...patch,
});
const show = (
	patch: Partial<Block> = {},
	props: Partial<Omit<ComponentProps<typeof BlockRow>, "block" | "onAction">> = {},
) => {
	const onAction = vi.fn();
	const { container } = render(
		<BlockRow block={block(patch)} settings={{}} onAction={onAction} {...props} />,
	);
	const row = container.querySelector("[class*='@container/block-row']") as HTMLElement;
	return { onAction, row };
};
const editButton = (name = "Edit Portfolio") => screen.getByRole("button", { name });
/** What a screen reader reads after the name. */
const description = (element: HTMLElement) =>
	(element.getAttribute("aria-describedby") ?? "")
		.split(" ")
		.map((id) => {
			const part = document.getElementById(id)?.cloneNode(true) as HTMLElement;
			for (const hidden of part.querySelectorAll("[aria-hidden]")) hidden.remove();
			return part.textContent;
		})
		.join(" | ");
const openMenu = async () => {
	fireEvent.click(screen.getByRole("button", { name: /^More actions for/ }));
	await screen.findByRole("menu");
};
const item = (name: string | RegExp) => screen.getByRole("menuitem", { name });

describe("BlockRow", { timeout: 30_000 }, () => {
	it("is a stretched button first, so its controls don't tint the row", () => {
		const { onAction, row } = show();
		const first = row.firstElementChild as HTMLElement;
		expect(first).toBe(editButton());
		for (const part of ["absolute", "inset-0", "state-layer", "focus-ring-inset"]) {
			expect(first.classList.contains(part)).toBe(true);
		}
		expect(row.className).not.toMatch(/hover|active|state-layer/);
		fireEvent.click(first);
		fireEvent.click(screen.getByRole("switch", { name: "Show Portfolio on page" }));
		expect(onAction.mock.calls).toEqual([
			["a", { kind: "edit" }],
			["a", { kind: "toggle", isEnabled: false }],
		]);
	});

	it("shows one chip and describes every state", () => {
		const start = new Date(new Date().getFullYear() + 1, 0, 5, 9);
		show({ status: "draft", isEnabled: false, scheduledStart: start });
		const text = description(editButton());
		expect(text).toMatch(/^Link \| Starts Jan 5, \d{4}, 9:00 AM \| Draft · Hidden · example\.com$/);
		cleanup();
		show({ isEnabled: false });
		expect(description(editButton())).toBe("Link | Hidden · example.com");
		expect(screen.getByRole("switch").hasAttribute("aria-describedby")).toBe(false);
	});

	it("tells the switch of a scheduled draft that it is a draft", () => {
		const scheduledStart = new Date(new Date().getFullYear() + 1, 0, 5, 9);
		show({ status: "draft", scheduledStart });
		// "On" alone would say that visitors see it, and the start alone that they will.
		expect(description(screen.getByRole("switch"))).toMatch(
			/^Starts Jan 5, \d{4}, 9:00 AM \| Draft$/,
		);
		cleanup();
		show({ status: "draft" });
		expect(description(screen.getByRole("switch"))).toBe("Draft");
		cleanup();
		show({ scheduledStart });
		expect(description(screen.getByRole("switch"))).toMatch(/^Starts Jan 5, \d{4}, 9:00 AM$/);
	});

	it("draws every type icon the same, with no tile", () => {
		for (const type of ["link", "header"]) {
			const { row } = show({ type });
			const icon = row.querySelector('[class*="@max-[20rem]/block-row:hidden"]') as HTMLElement;
			expect(icon.querySelector("svg")).toBeTruthy();
			expect(icon.className).toContain("text-muted-foreground");
			expect(icon.className).not.toMatch(/bg-|size-8/);
			cleanup();
		}
	});

	it("keeps the dot with the word after it", () => {
		const { row } = show({
			status: "draft",
			isEnabled: false,
			scheduledStart: new Date(new Date().getFullYear() + 1, 0, 5, 9),
		});
		// Each stands without a dot when its line ends there. The dot at the start of a line is cut off.
		expect(screen.getByText("Draft")).toBeTruthy();
		expect(screen.getByText("Hidden")).toBeTruthy();
		expect(row.querySelector('[id$="-line"]')?.className).toContain("overflow-x-clip");
	});

	it("says what kind of block it is when the address hides it", () => {
		show({ type: "image", config: JSON.stringify({ src: "https://example.com/a.png" }) });
		const line = "@max-[20rem]/block-row:block";
		const word = screen
			.getAllByText(/^Image/)
			.find((element) => element.className.includes(line)) as HTMLElement;
		// In the narrowest rows the icon is gone. A screen reader has the description.
		expect(word.getAttribute("aria-hidden")).toBe("true");
		expect(description(editButton())).toBe("Image | example.com");
		cleanup();
		const { row } = show();
		expect(description(editButton())).toBe("Link | example.com");
		expect(row.innerHTML).not.toContain(line);
		cleanup();
		// The second line, or the title, is the type already.
		show({ type: "text", url: null, config: JSON.stringify({ body: "Hi" }) });
		expect(description(editButton())).toBe("Text");
	});

	it("moves the switch and menu under the text in the narrowest rows", () => {
		const { row } = show();
		const line = row.children[1] as HTMLElement;
		expect(line.className).toContain("@max-[16rem]/block-row:flex-wrap");
		const [handle, , text] = Array.from(line.children) as HTMLElement[];
		expect(handle?.className).toContain("@max-[16rem]/block-row:w-[44px]!");
		expect(text?.className).toContain("@max-[16rem]/block-row:basis-[calc(100%-44px-0.5rem)]");
		expect(screen.getByRole("switch").className).toContain("@max-[16rem]/block-row:ms-auto");
		// Breakpoints in rem, so that large text gets the narrow layout too.
		expect(row.innerHTML).not.toMatch(/-\[\d+px\]\/block-row/);
	});

	it("gives the chip its own line until the row is 30rem wide", () => {
		show({ status: "draft" });
		const chip = screen.getByText("Draft").parentElement as HTMLElement;
		expect(chip.className).toContain("@min-[30rem]/block-row:col-start-2");
		expect(chip.className).not.toMatch(/(^| )col-start-2/);
		expect(chip.parentElement?.className).toMatch(/(^| )grid-cols-1( |$)/);
	});

	it.each([
		["connect", "Messages are off. Turn on in Inbox", "/admin/inbox"],
		["vcard", "Contact cards are off. Turn on in Branding", "/admin/design/branding"],
	])("links a %s block to the switch of its feature", (type, name, href) => {
		show(
			{ type, url: null, config: JSON.stringify({ fullName: "Sam Lee" }) },
			{ settings: { contact_form_enabled: "false", vcard_enabled: "false" } },
		);
		const link = screen.getByRole("link", { name });
		expect(link.getAttribute("href")).toBe(href);
		// The row makes room for what the hit area adds, so it covers no text.
		expect(link.className).toContain("pointer-coarse:my-3");
		expect(link.className).toContain("pointer-coarse:after:-inset-y-3");
	});

	it("marks a Heading as the start of a section", () => {
		const heading = { type: "header", url: null, isEnabled: false } as const;
		const { row } = show(heading);
		expect(screen.getByText("Portfolio").className).toContain("font-display text-heading");
		expect(row.className).toContain("border-input-border");
		expect((row.children[1] as HTMLElement).className).toContain("pt-5");
		expect(description(editButton())).toBe("Heading | Hidden");
		cleanup();
		// First in the list, or among a filter's rows, it starts nothing.
		for (const props of [
			{ isFirst: true },
			{ orderNote: "Show all blocks to change the order." },
		]) {
			const { row: plain } = show(heading, props);
			expect(plain.className).not.toContain("border-input-border");
			expect((plain.children[1] as HTMLElement).className).not.toContain("pt-5");
			cleanup();
		}
	});

	it("names the handle, and has none while the list is filtered", () => {
		show();
		expect(screen.getByRole("button", { name: "Reorder Portfolio" })).toBeTruthy();
		expect(screen.getByText("Portfolio").getAttribute("dir")).toBe("auto");
		expect(screen.getByText("example.com").getAttribute("dir")).toBe("auto");
		cleanup();
		show({}, { orderNote: "Show all blocks to change the order." });
		expect(screen.queryByRole("button", { name: /^Reorder/ })).toBeNull();
	});

	it("does each thing its menu says", async () => {
		const { onAction } = show({ status: "draft" });
		for (const [name, action] of [
			["Edit", { kind: "edit" }],
			["Add to page", { kind: "add" }],
			["Duplicate", { kind: "duplicate" }],
			["Move up", { kind: "move", to: "up" }],
			["Move down", { kind: "move", to: "down" }],
			["Move to top", { kind: "move", to: "top" }],
			["Move to bottom", { kind: "move", to: "bottom" }],
			["Delete", { kind: "delete" }],
		] as const) {
			await openMenu();
			fireEvent.click(item(name));
			expect(onAction).toHaveBeenLastCalledWith("a", action);
			await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
		}
	});

	it("says why an item is off", async () => {
		const { onAction } = show(
			{ status: "draft", url: null },
			{ isFull: true, orderNote: "Show all blocks to change the order.", isFirst: true },
		);
		await openMenu();
		expect(screen.getByText("Show all blocks to change the order.")).toBeTruthy();
		for (const [name, text] of [
			[/^Add to page/, "Add to pageNeeds an address"],
			[/^Duplicate/, `Duplicate${FULL_PAGE}`],
			[/^Move up/, "Move up"],
			[/^Move to bottom/, "Move to bottom"],
		] as const) {
			const off = item(name);
			expect(off.textContent).toBe(text);
			expect(off.getAttribute("aria-disabled")).toBe("true");
			fireEvent.click(off);
		}
		expect(onAction).not.toHaveBeenCalled();
	});

	it("says that a request for it is on its way", async () => {
		const { onAction } = show({ status: "draft" }, { isAdding: true, isCopying: true });
		await openMenu();
		for (const [name, text] of [
			[/^Add to page/, "Add to pageAdding…"],
			[/^Duplicate/, "DuplicateAdding…"],
		] as const) {
			expect(item(name).textContent).toBe(text);
			fireEvent.click(item(name));
		}
		expect(onAction).not.toHaveBeenCalled();
	});

	it("can't move past an end", async () => {
		show({}, { isFirst: true });
		await openMenu();
		const off = (name: string) => item(name).getAttribute("aria-disabled") === "true";
		expect(["Move up", "Move to top", "Move down", "Move to bottom"].map(off)).toEqual([
			true,
			true,
			false,
			false,
		]);
		// Only a draft can be added.
		expect(screen.queryByRole("menuitem", { name: /Add to page/ })).toBeNull();
	});

	it("draws a copy that is not read out while dragging", () => {
		const { container } = render(<BlockRowCopy block={block()} settings={{}} />);
		expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
		expect(container.firstElementChild?.hasAttribute("inert")).toBe(true);
	});
});
