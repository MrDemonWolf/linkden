import { socialBrands } from "@linkden/ui/social-brands";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { dynamicIconImports } from "lucide-react/dynamic";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormField } from "@/components/ui/form-field";

// The drawings load one by one; their names are what is tested here.
vi.mock("lucide-react/dynamic", async (original) => ({
	...(await original<typeof import("lucide-react/dynamic")>()),
	DynamicIcon: () => <svg />,
}));

import { IconPicker } from "../icon-picker";

const NAMES = Object.keys(dynamicIconImports).map((name) => name.replace(/-/g, " "));
const onPick = vi.fn();
const onEditorEscape = vi.fn();

function Field({ start }: { start: string }) {
	const [value, setValue] = useState(start);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: stands in for the block editor
		<div
			onKeyDown={(event) => {
				if (event.key === "Escape" && event.currentTarget.contains(event.target as Node)) {
					onEditorEscape();
				}
			}}
		>
			<FormField id="icon" label="Icon">
				{(control) => (
					<IconPicker
						{...control}
						value={value}
						onChange={(next) => {
							onPick(next);
							setValue(next);
						}}
					/>
				)}
			</FormField>
		</div>
	);
}

function open(value = "", screenSize: { isLg?: boolean; isTouch?: boolean } = {}) {
	const { isLg = true, isTouch = false } = screenSize;
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: query.includes("coarse") ? isTouch : query.includes("1024") ? isLg : false,
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	render(<Field start={value} />);
	const button = screen.getByRole("button", { name: /^Icon / });
	fireEvent.click(button);
	return button;
}
const options = () => screen.getAllByRole("option");
const searchField = () => screen.getByRole("searchbox", { name: "Search icons" });
const type = (text: string) => fireEvent.change(searchField(), { target: { value: text } });
const status = () => screen.getByRole("status").textContent;

beforeEach(() => {
	onPick.mockReset();
	onEditorEscape.mockReset();
	// jsdom has none of these; Base UI's tab list and popup measure themselves.
	Element.prototype.scrollIntoView = vi.fn();
	Element.prototype.getAnimations ??= () => [];
});
afterEach(async () => {
	cleanup();
	// The sheet steps back over its history entry a moment later.
	await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
	vi.unstubAllGlobals();
});

describe("IconPicker", { timeout: 30_000 }, () => {
	it("names its button by the label and the icon", () => {
		const button = open("lucide:arrow-right");
		expect(button.getAttribute("aria-expanded")).toBe("true");
		expect(button.getAttribute("aria-haspopup")).toBe("dialog");
		cleanup();
		render(<Field start="" />);
		const empty = screen.getByRole("button", { name: "Icon Choose an icon" });
		// Grows with large text instead of cutting its words off.
		expect(empty.classList).toContain("min-h-(--control-height)");
		expect(empty.classList).not.toContain("h-(--control-height)");
		expect(empty.querySelector("[id$='-value']")?.classList).not.toContain("truncate");
		cleanup();
		render(<Field start="lucide:arrow-right" />);
		expect(screen.getByRole("button", { name: "Icon arrow right" })).toBeTruthy();
	});

	it("starts with common icons", async () => {
		open();
		await screen.findByRole("listbox", { name: "Icons" });
		expect(options()).toHaveLength(40);
		expect(options()[0]?.getAttribute("aria-label")).toBe("link");
		expect(status()).toBe(
			`Common icons. Search to see all ${NAMES.length.toLocaleString("en-US")}.`,
		);
		// A visible label, not only a name and an example.
		expect(within(screen.getByRole("dialog")).getByText("Search icons").tagName).toBe("LABEL");
		expect(searchField().getAttribute("placeholder")).toBe("arrow or mail");
	});

	it("shows at most 60 icons in one list", async () => {
		open();
		const list = await screen.findByRole("listbox", { name: "Icons" });
		type("a");
		expect(within(list).getAllByRole("option")).toHaveLength(60);
		expect(status()).toBe("Showing the first 60 icons. Keep typing to see fewer.");
	});

	it("puts a chosen icon that is not among them first, and marks it", async () => {
		const name = NAMES[500] ?? "";
		open(`lucide:${name.replaceAll(" ", "-")}`);
		await screen.findByRole("listbox");
		expect(options()).toHaveLength(41);
		const selected = options().filter((o) => o.getAttribute("aria-selected") === "true");
		expect(selected).toEqual([options()[0]]);
		expect(selected[0]?.getAttribute("aria-label")).toBe(name);
		expect(options().filter((o) => o.tabIndex === 0)).toEqual(selected);
	});

	it("keeps one Tab stop, on the icon that has focus, and shows its name", async () => {
		const chosen = "house";
		open("lucide:house");
		const list = await screen.findByRole("listbox");
		const stops = () => options().filter((option) => option.tabIndex === 0);
		const shownName = () =>
			screen.getByRole("button", { name: "No icon" }).nextElementSibling?.textContent;
		const before = status();
		const start = stops()[0];
		expect(shownName()).toBe(chosen);
		act(() => start?.focus());
		for (const [key, name] of [
			["ArrowRight", "mail"],
			["ArrowLeft", chosen],
			["ArrowLeft", "globe"],
		] as const) {
			fireEvent.keyDown(list, { key });
			expect(stops()).toEqual([document.activeElement]);
			expect(document.activeElement?.getAttribute("aria-label")).toBe(name);
			expect(shownName()).toBe(name);
		}
		expect(status()).toBe(before);
		expect(start?.getAttribute("aria-selected")).toBe("true");
		act(() => searchField().focus());
		expect(stops()).toEqual([start]);
		expect(shownName()).toBe(chosen);
		expect(onPick).not.toHaveBeenCalled();
	});

	it("moves focus with the arrow keys, Home and End without choosing", async () => {
		open();
		const list = await screen.findByRole("listbox");
		const [first, second] = options();
		act(() => first?.focus());
		fireEvent.keyDown(list, { key: "ArrowRight" });
		expect(document.activeElement).toBe(second);
		fireEvent.keyDown(list, { key: "End" });
		expect(document.activeElement).toBe(options().at(-1));
		fireEvent.keyDown(list, { key: "Home" });
		expect(document.activeElement).toBe(first);
		expect(onPick).not.toHaveBeenCalled();
	});

	it("chooses, closes and gives the focus back", async () => {
		const button = open();
		await waitFor(() => expect(document.activeElement).toBe(searchField()));
		type("arrow right");
		fireEvent.click(screen.getByRole("option", { name: "arrow right" }));
		expect(onPick).toHaveBeenCalledWith("lucide:arrow-right");
		await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(button));
	});

	it("clears the choice with No icon", async () => {
		open("brand:github");
		expect(await screen.findByRole("listbox", { name: "Brands" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "No icon" }));
		expect(onPick).toHaveBeenCalledWith("");
	});

	it("helps when nothing matches", async () => {
		open();
		await screen.findByRole("listbox");
		const matches = socialBrands.filter((b) => b.name.toLowerCase().includes("bluesky")).length;
		expect(matches).toBe(1);
		type("bluesky");
		expect(status()).toBe('No icons match "bluesky".');
		fireEvent.click(screen.getByRole("button", { name: "See 1 brand" }));
		expect(options().map((o) => o.getAttribute("aria-label"))).toEqual(["Bluesky"]);
		expect(status()).toBe("1 brand");
		type("zzzz");
		fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
		expect((searchField() as HTMLInputElement).value).toBe("");
		expect(document.activeElement).toBe(searchField());
	});

	it("closes on Escape alone, without a change and without closing the editor", async () => {
		const button = open("lucide:star");
		await waitFor(() => expect(document.activeElement).toBe(searchField()));
		fireEvent.keyDown(searchField(), { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(button));
		expect(onPick).not.toHaveBeenCalled();
		expect(onEditorEscape).not.toHaveBeenCalled();
	});

	it("is a sheet below 1024px that Back and Done close", async () => {
		const button = open("lucide:star", { isLg: false });
		const sheet = await screen.findByRole("dialog", { name: "Choose an icon" });
		expect(sheet.getAttribute("data-slot")).toBe("bottom-sheet");
		fireEvent.click(screen.getByRole("button", { name: "Done" }));
		await waitFor(() => expect(document.activeElement).toBe(button));
		await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

		fireEvent.click(button);
		await screen.findByRole("dialog", { name: "Choose an icon" });
		act(() => window.history.back());
		await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(button));
		expect(onPick).not.toHaveBeenCalled();
	});

	it("keeps its footer clear of the icons when text is large", async () => {
		open("lucide:star", { isLg: false });
		const list = (await screen.findByRole("listbox")).parentElement;
		const tabs = list?.parentElement;
		const root = tabs?.parentElement;
		expect(list?.classList).toContain("max-lg:basis-0");
		expect(tabs?.classList).toContain("max-lg:min-h-min");
		expect(root?.classList).toContain("max-lg:min-h-min");
		expect(root?.parentElement?.classList).toContain("overflow-y-auto");
	});

	it("does not open the keyboard on touch", async () => {
		open("", { isLg: false, isTouch: true });
		const sheet = await screen.findByRole("dialog", { name: "Choose an icon" });
		await waitFor(() => expect(document.activeElement).toBe(sheet));
	});
});
