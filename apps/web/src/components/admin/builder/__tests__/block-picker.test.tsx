import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FULL_PAGE, SLOW } from "../block-messages";
import { type AddSource, BlockPicker, type NewBlock } from "../block-picker";

afterEach(cleanup);

function Harness({
	onAdd,
	isFull,
}: {
	onAdd: (block: NewBlock) => Promise<unknown>;
	isFull?: boolean;
}) {
	const [address, setAddress] = useState("");
	const [adding, setAdding] = useState<AddSource | null>(null);
	return (
		<>
			<BlockPicker
				address={address}
				onAddressChange={setAddress}
				onAdd={(source, block) => {
					setAdding(source);
					void onAdd(block).then(() => setAdding(null));
				}}
				adding={adding}
				isFull={isFull}
			/>
			<button type="button">Outside</button>
		</>
	);
}
const show = (onAdd = vi.fn(async (_: NewBlock) => {}), isFull = false) => {
	render(<Harness onAdd={onAdd} isFull={isFull} />);
	return onAdd;
};
const field = () => screen.getByLabelText("Paste a link") as HTMLInputElement;
const paste = (value: string) => {
	fireEvent.change(field(), { target: { value } });
	fireEvent.submit(field().closest("form") as HTMLFormElement);
};

describe("BlockPicker", { timeout: 30_000 }, () => {
	it.each([
		["example.com", "https://example.com", "example.com"],
		["www.example.com/talks", "https://www.example.com/talks", "example.com"],
		[
			" http://Shop.Example.com:8080/a?b=1 ",
			"http://Shop.Example.com:8080/a?b=1",
			"shop.example.com",
		],
		["https://[::1]/", "https://[::1]/", "[::1]"],
		[
			"https://web.archive.org/web/2020/https://example.com/",
			"https://web.archive.org/web/2020/https://example.com/",
			"web.archive.org",
		],
		["https://пример.рф/о-нас", "https://пример.рф/о-нас", "пример.рф"],
	])("turns %s into a link", async (typed, url, title) => {
		const onAdd = show();
		paste(typed);
		await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
		expect(onAdd).toHaveBeenCalledWith({ type: "link", title, url });
	});

	it.each([
		"",
		"not a link",
		"javascript:alert(1)",
		"data:text/html,x",
		"https://user:secret@example.com",
		"https://@example.com",
		"https://example.com/a b",
		"https://https://example.com",
		"https://example.com\\x",
		`https://example.com/${"a".repeat(2048)}`,
	])("adds nothing for %o", async (typed) => {
		const onAdd = show();
		paste(typed);
		expect(onAdd).not.toHaveBeenCalled();
		expect(field().getAttribute("aria-invalid")).toBe("true");
		await waitFor(() => expect(document.activeElement).toBe(field()));
		expect(screen.getByRole("status").textContent).toBe("1 field needs fixing");
	});

	it("waits until focus leaves the picker before it calls an address wrong", () => {
		show();
		fireEvent.change(field(), { target: { value: "not a link" } });
		fireEvent.blur(field(), { relatedTarget: screen.getByRole("button", { name: "Add link" }) });
		expect(field().getAttribute("aria-invalid")).not.toBe("true");
		fireEvent.blur(field(), { relatedTarget: screen.getByRole("button", { name: "Outside" }) });
		expect(field().getAttribute("aria-invalid")).toBe("true");
	});

	it("says what an address looks like", () => {
		const onAdd = show();
		paste("not a link");
		expect(screen.getByText("Enter a web address, like https://example.com")).toBeTruthy();
		paste("https://example.com/a b");
		expect(screen.getByText("Enter a web address, like https://example.com")).toBeTruthy();
		paste("https://user:secret@example.com");
		expect(screen.getByText("Take out the part before the @ in this link.")).toBeTruthy();
		// Refused as before. The words name a block that can do it.
		paste("ada@example.com");
		expect(
			screen.getByText(
				"A link can't open an email address. Add a Contact form or a Contact card instead.",
			),
		).toBeTruthy();
		paste("+1 555 123 4567");
		expect(
			screen.getByText("A link can't call a number. Add a Contact card instead."),
		).toBeTruthy();
		expect(onAdd).not.toHaveBeenCalled();
	});

	it("names its three lists, in one or three columns", () => {
		show();
		const groups = [
			["Links and media", ["Link", "Image", "Embed"]],
			["Text and layout", ["Heading", "Text", "Divider"]],
			["Contact", ["Contact form", "Contact card", "Location"]],
		] as const;
		for (const [name, types] of groups) {
			const list = screen.getByRole("list", { name });
			const tiles = within(list).getAllByRole("button");
			expect(tiles.map((tile) => tile.getAttribute("data-block-type"))).toHaveLength(3);
			for (const type of types) within(list).getByRole("button", { name: type });
			expect(list.className).toContain("@min-[40rem]/picker:grid-cols-3");
			expect(list.className).not.toMatch(/grid-cols-2/);
			expect(list.innerHTML).not.toMatch(/truncate|line-clamp/);
		}
	});

	it("puts Add link under the field in a narrow picker", () => {
		show();
		const row = field().parentElement as HTMLElement;
		expect(row.classList.contains("flex-col")).toBe(true);
		expect(row.classList.contains("@min-[20rem]/picker:flex-row")).toBe(true);
		// With large text there is no room for the whole example, and it is never cut.
		expect(field().className).toContain("@max-[11rem]/picker:placeholder:text-transparent");
		expect(field().placeholder).toBe("https://example.com");
	});

	it("stands its messages as far under the field as FormField does", async () => {
		show(undefined, true);
		expect(screen.getByText(FULL_PAGE).classList.contains("mt-2")).toBe(true);
		cleanup();
		vi.useFakeTimers();
		try {
			show(vi.fn(() => new Promise<void>(() => {})));
			paste("example.com");
			await act(() => vi.advanceTimersByTimeAsync(20_000));
			expect(screen.getByText(SLOW).classList.contains("mt-2")).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});

	it("stands its groups further apart than their choices", () => {
		show();
		const picker = field().closest("[data-block-picker]");
		expect(picker?.classList.contains("space-y-6")).toBe(true);
	});

	it("forgets a wrong address when a type is chosen", () => {
		show(vi.fn(() => new Promise<void>(() => {})));
		paste("nonsense");
		expect(screen.getByRole("status").textContent).toBe("1 field needs fixing");
		fireEvent.click(screen.getByRole("button", { name: "Image" }));
		expect(screen.getByRole("status").textContent).toBe("Adding…");
		expect(field().getAttribute("aria-invalid")).not.toBe("true");
		expect(field().value).toBe("nonsense");
	});

	it("adds once, stays focusable meanwhile, and works again after a failure", async () => {
		let settle = () => {};
		const onAdd = show(vi.fn(() => new Promise<void>((done) => (settle = done))));
		const tile = screen.getByRole("button", { name: "Contact form" });
		tile.focus();
		fireEvent.click(tile);
		fireEvent.click(tile);
		fireEvent.click(screen.getByRole("button", { name: "Text" }));
		expect(onAdd).toHaveBeenCalledTimes(1);
		expect(onAdd).toHaveBeenCalledWith({ type: "connect" });
		expect(tile.getAttribute("aria-busy")).toBe("true");
		expect((tile as HTMLButtonElement).disabled).toBe(false);
		expect(document.activeElement).toBe(tile);
		settle();
		await waitFor(() => expect(tile.getAttribute("aria-busy")).toBeNull());
		fireEvent.click(tile);
		expect(onAdd).toHaveBeenCalledTimes(2);
		settle();
	});

	it("gives the words the whole tile in the narrowest picker", () => {
		show();
		const tile = screen.getByRole("button", { name: "Contact card" });
		const icon = tile.firstElementChild;
		expect(tile.className).toContain("@max-[12rem]/picker:px-[12px]");
		expect(icon?.className).toContain("@max-[12rem]/picker:hidden");
		expect(icon?.className).not.toContain("bg-");
		// At normal text size a 320px phone is under 20rem too, and keeps the icon.
		expect(tile.className + icon?.className).not.toContain("20rem");
	});

	it("says why nothing can be added to a full page", () => {
		const onAdd = show(undefined, true);
		expect(screen.getByText(FULL_PAGE)).toBeTruthy();
		expect(field().disabled).toBe(true);
		fireEvent.submit(field().closest("form") as HTMLFormElement);
		const tile = screen.getByRole("button", { name: "Link" });
		fireEvent.click(tile);
		expect(tile.getAttribute("aria-disabled")).toBe("true");
		expect(onAdd).not.toHaveBeenCalled();
	});
});
