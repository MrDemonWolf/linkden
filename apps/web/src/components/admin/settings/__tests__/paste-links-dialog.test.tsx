import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ send: vi.fn(), status: vi.fn(), blocks: vi.fn() }));
const toast = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	info: vi.fn(),
	dismiss: vi.fn(),
}));
vi.mock("@/utils/trpc", () => ({
	trpc: {
		backup: {
			importLinks: {
				mutationOptions: () => ({ mutationFn: (input: unknown) => api.send(input) }),
			},
			importLinkStack: { mutationOptions: () => ({ mutationFn: vi.fn() }) },
		},
		publication: {
			status: { queryOptions: () => ({ queryKey: ["publication"], queryFn: api.status }) },
		},
		blocks: { list: { queryOptions: () => ({ queryKey: ["blocks"], queryFn: api.blocks }) } },
	},
}));
vi.mock("sonner", () => ({ toast }));
/** Lowered where a full page would have to be drawn. */
const page = vi.hoisted(() => ({ max: 500 }));
vi.mock("@linkden/validators/blocks", async (original) => ({
	...(await original<object>()),
	get MAX_BLOCKS() {
		return page.max;
	},
}));

import { linksAsText } from "../link-list";
import { MigrationSection } from "../migration-section";
import { readRows } from "../paste-links-dialog";

const complete = vi.fn();
function Page() {
	const [client] = useState(
		() =>
			new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
			}),
	);
	return (
		<QueryClientProvider client={client}>
			<MigrationSection onImportComplete={complete} />
		</QueryClientProvider>
	);
}

const PASTED = "My shop\nhttps://example.com/shop\nBlog https://example.com/blog\nMusic";
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (name: string | RegExp) => {
	await act(async () => {
		fireEvent.click(button(name));
	});
};
const field = () => screen.getByRole("textbox", { name: "Your links" });
const row = (n: number) => within(screen.getByRole("group", { name: `Link ${n}` }));
const address = (n: number) => row(n).getByRole("textbox", { name: "Address" });
const titleField = (n: number) => row(n).getByRole("textbox", { name: "Title (optional)" });
const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const start = async (text = PASTED) => {
	render(<Page />);
	await press("Paste your links…");
	await screen.findByRole("dialog", { name: "Paste your links" });
	type(field(), text);
	await press("Check links");
};

afterEach(cleanup);
beforeEach(() => {
	vi.clearAllMocks();
	page.max = 500;
	api.send.mockReset().mockImplementation(async ({ links }: { links: unknown[] }) => ({
		linksImported: links.length,
	}));
	api.status.mockReset().mockResolvedValue({ mode: "static", available: true });
	api.blocks.mockReset().mockResolvedValue([]);
});

describe("paste import", () => {
	const many = (n: number) =>
		Array.from({ length: n }, (_, i) => `Site ${i} https://example.com/${i}`).join("\n");
	it.each([
		["nothing", "  ", "Paste your links first."],
		[
			"titles only",
			"Shop\nBlog",
			"There is no address here that LinkDen can use. Each one starts with http:// or https://.",
		],
		[
			"only a script address",
			"Shop\njavascript:alert(1)",
			"There is no address here that LinkDen can use. Each one starts with http:// or https://.",
		],
		[
			"501 links",
			many(501),
			"There are 501 links here, and a page can hold 500 blocks. Remove at least 1 link.",
		],
		[
			"501 lines that aren't links",
			`${many(1)}\n${"Edit\n".repeat(501)}`,
			"This text has 501 lines that LinkDen can't use as links. Remove them and try again.",
		],
		...[
			"Shop (https://example.com)",
			"[Shop](https://example.com)",
			"Shop https://example.com 120",
		].map((text) => [
			text,
			text,
			"LinkDen couldn't read the addresses. Put each one at the end of its line, or alone on the line under its title.",
		]),
		[
			"over-long text",
			`Shop https://example.com ${"a".repeat(1_200_000)}`,
			"This text is too long. Paste only your links.",
		],
	])("says at the field why it can't use %s", async (_name, text, words) => {
		await start(text);
		expect(field()).toHaveAccessibleDescription(expect.stringContaining(words));
		expect(field()).toHaveAttribute("aria-invalid", "true");
		expect(field()).toHaveFocus();
		type(field(), "x");
		expect(field()).not.toHaveAttribute("aria-invalid");
		expect(api.send).not.toHaveBeenCalled();
	});

	it("lists the rows, says which can't be used, and sends the others once", async () => {
		await start(`${PASTED}\nBad\njavascript:alert(1)`);
		await screen.findByRole("dialog", { name: "Check your links" });
		expect(screen.getByRole("heading")).toHaveFocus();
		expect(address(1).closest("form"), "Enter in a field must not import").toBeNull();
		expect(address(3)).toHaveAccessibleDescription(/^No address, so this is left out/);
		expect(address(4)).toHaveAccessibleDescription("Enter a web address, like https://example.com");
		expect(screen.getByText(/2 links can't be used and are left out/)).toBeInTheDocument();

		let answer = (_: unknown) => {};
		api.send.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		// Both presses in one turn: nothing has been drawn again in between.
		await act(async () => {
			const import2 = button("Import 2 links");
			import2.click();
			import2.click();
		});
		expect(api.send).toHaveBeenCalledOnce();
		expect(api.send).toHaveBeenCalledWith({
			links: [
				{ title: "My shop", url: "https://example.com/shop" },
				{ title: "Blog", url: "https://example.com/blog" },
			],
		});
		await act(async () => answer({ linksImported: 2 }));
		const done = await screen.findByRole("dialog", { name: "Import complete" });
		expect(done).toHaveAccessibleDescription(
			"2 links added below the blocks you had. Publish to update your page. 2 were left out. Fix them now, or open Paste your links again before you leave this page.",
		);
		expect(complete).toHaveBeenCalledOnce();
		expect(toast.success).not.toHaveBeenCalled();
	});

	it("lets a row be edited or removed, and keeps the focus in the list", async () => {
		await start();
		type(address(3), "example.com/music");
		expect(address(3)).not.toHaveAttribute("aria-invalid");
		type(titleField(1), "Store");
		await press("Remove Blog");
		expect(button("Remove Music")).toHaveFocus();
		await press("Import 2 links");
		expect(api.send).toHaveBeenCalledWith({
			links: [
				{ title: "Store", url: "https://example.com/shop" },
				{ title: "Music", url: "https://example.com/music" },
			],
		});
	});

	it("goes back to the text when the last row is removed", async () => {
		await start("https://example.com");
		type(titleField(1), "https://example.org");
		type(address(1), "");
		await press("Remove https://example.org");
		await screen.findByRole("dialog", { name: "Paste your links" });
		expect(field()).toHaveValue("https://example.org");
		const words =
			"No links left to add. What you removed last is still here. To bring it back, select Check links.";
		expect(screen.getByRole("status")).toHaveTextContent(words);
		await press("Check links");
		expect(titleField(1)).toHaveValue("https://example.org");
		expect(address(1)).toHaveValue("");
		// Gone after Check, and after an edit.
		await press("Back to the text");
		expect(screen.getByRole("status")).toBeEmptyDOMElement();
		await press("Check links");
		await press("Remove https://example.org");
		expect(screen.getByRole("status")).toHaveTextContent(words);
		type(field(), "https://example.net");
		expect(screen.getByRole("status")).toBeEmptyDOMElement();
	});

	it("keeps only the link removed last when they are removed one by one", async () => {
		await start("Shop https://example.com/shop\nBlog https://example.com/blog");
		await press("Remove Shop");
		await press("Remove Blog");
		expect(field()).toHaveValue("Blog\nhttps://example.com/blog");
		expect(screen.getByRole("status")).toHaveTextContent(/What you removed last is still here\./);
		await press("Check links");
		expect(screen.getAllByRole("group")).toHaveLength(1);
		expect(address(1)).toHaveValue("https://example.com/blog");
	});

	it("doesn't speak of text that is gone when the last row was blank", async () => {
		await start("https://example.com");
		type(address(1), "");
		await press("Remove link 1");
		expect(field()).toHaveValue("");
		expect(screen.getByRole("status")).toBeEmptyDOMElement();
		// The removed row does not come back over an empty field.
		await press("Check links");
		expect(field()).toHaveAccessibleDescription(expect.stringContaining("Paste your links first."));
		expect(screen.queryByRole("group", { name: "Link 1" })).toBeNull();
	});

	it("puts the words into a status that is already there, so a screen reader says them", async () => {
		await start("https://example.com");
		const records: MutationRecord[] = [];
		const observer = new MutationObserver((seen) => records.push(...seen));
		observer.observe(document.body, { childList: true, subtree: true });
		await press("Remove https://example.com");
		records.push(...observer.takeRecords());
		observer.disconnect();
		const status = screen.getByRole("status");
		expect(status).toHaveTextContent(/^No links left to add/);
		expect(records.filter(({ target }) => target === status)).toHaveLength(1);
	});

	it("says when an address is also higher in the list, and adds each", async () => {
		api.blocks.mockResolvedValue([{ type: "link", url: "https://example.com/had" }]);
		await start(
			"Shop https://example.com\nStore https://EXAMPLE.com/\nThird https://example.com\nOld https://example.com/had\nOld https://example.com/had",
		);
		await waitFor(() =>
			expect(address(5)).toHaveAccessibleDescription(/^You already have a block/),
		);
		expect(address(5)).not.toHaveAccessibleDescription(/higher in the list/);
		expect(address(1)).not.toHaveAccessibleDescription();
		for (const n of [2, 3]) {
			expect(address(n)).toHaveAccessibleDescription(
				"This address is also higher in the list. Importing adds another.",
			);
			expect(address(n)).not.toHaveAttribute("aria-invalid");
		}
		await press("Import 5 links");
		expect(api.send).toHaveBeenCalledWith({
			links: [
				{ title: "Shop", url: "https://example.com" },
				{ title: "Store", url: "https://EXAMPLE.com/" },
				{ title: "Third", url: "https://example.com" },
				{ title: "Old", url: "https://example.com/had" },
				{ title: "Old", url: "https://example.com/had" },
			],
		});
	});

	it.each([
		["each address above its title", "https://a.example\nShop\nhttps://b.example\nBlog", 1],
		["one address above its title", "https://a.example\nShop", 1],
		["a first link without a title", "https://a.example\nShop https://b.example", 0],
		["one link without a title", "https://a.example", 0],
		["a title left over", "News https://a.example\nShop", 0],
		["two links without a title", "https://a.example\nhttps://b.example\nShop", 0],
	])(
		"warns only when the titles may belong to the address above: %s",
		async (_name, text, shown) => {
			await start(text);
			expect(screen.queryAllByText(/^The titles may stand one row too low\./)).toHaveLength(shown);
		},
	);

	const SHIFTED = "https://a.example\nShop\nhttps://b.example\nBlog";
	const warnings = () => screen.queryAllByText(/^The titles may stand one row too low\./);

	it("keeps the warning about the titles until the text is read anew without that fault", async () => {
		await start(SHIFTED);
		await press("Remove Blog");
		expect(warnings()).toHaveLength(1);
		await press("Back to the text");
		await press("Check links");
		expect(warnings()).toHaveLength(1);
		await press("Remove https://a.example");
		// The text in the field has each title first by now, so the words speak of what was copied.
		expect(warnings()[0]).toHaveTextContent(
			/If you copied each address above its title, go back and paste the list again with each title first\.$/,
		);
		await press("Back to the text");
		type(field(), "Shop\nhttps://a.example\nBlog\nhttps://b.example");
		await press("Check links");
		expect(warnings()).toHaveLength(0);
	});

	it("ends the warning once the title of every row left was typed by hand", async () => {
		await start(SHIFTED);
		await press("Remove Blog");
		type(address(2), "https://c.example");
		type(titleField(1), "Shop");
		expect(warnings()).toHaveLength(1);
		type(titleField(2), "Blog");
		expect(warnings()).toHaveLength(0);
	});

	it("ends the warning once every address has its title, though the last title still has none", async () => {
		await start(SHIFTED);
		type(titleField(1), "Shop");
		expect(warnings()).toHaveLength(1);
		type(titleField(2), "Blog");
		expect(titleField(3)).toHaveValue("Blog");
		expect(address(3)).toHaveValue("");
		expect(warnings()).toHaveLength(0);
		expect(button("Import 2 links")).toHaveAccessibleDescription(
			"2 links to add. 1 link can't be used and is left out.",
		);
		// The owner pairs this title and its address by hand.
		type(address(3), "https://c.example");
		expect(warnings()).toHaveLength(0);
		await press("Back to the text");
		await press("Check links");
		expect(address(3)).toHaveValue("https://c.example");
		expect(warnings()).toHaveLength(0);
	});

	it("keeps the warning when an address that was read is cleared and typed again", async () => {
		await start(SHIFTED);
		type(titleField(1), "Shop");
		type(address(2), "");
		expect(warnings()).toHaveLength(0);
		type(address(2), "https://c.example");
		expect(warnings()).toHaveLength(1);
	});

	it("shows what the page will say for a link without a title, when the address can be used", async () => {
		await start("https://www.example.com/shop");
		expect(titleField(1)).toHaveAttribute("placeholder", "Visit www.example.com");
		// A long site name ends in "…", not in the middle of a letter.
		expect(titleField(1)).toHaveClass("truncate");
		type(address(1), "example.org");
		expect(titleField(1)).toHaveAttribute("placeholder", "Visit example.org");
		for (const unusable of ["", "https://", "https://my store.example", "javascript:alert(1)"]) {
			type(address(1), unusable);
			expect(titleField(1)).not.toHaveAttribute("placeholder");
		}
	});

	it("ends the warning for what an import left out", async () => {
		await start(SHIFTED);
		expect(warnings()).toHaveLength(1);
		await press("Import 2 links");
		await press("Fix what was left out");
		expect(titleField(1)).toHaveValue("Blog");
		expect(warnings()).toHaveLength(0);
	});

	it("describes Import with the counts, and with the warning while there is one", async () => {
		await start(SHIFTED);
		expect(button("Import 2 links")).toHaveAccessibleDescription(
			/^2 links to add\. 1 link can't be used and is left out\. The titles may stand one row too low\./,
		);
		await press("Back to the text");
		type(field(), "Shop https://a.example");
		await press("Check links");
		expect(button("Import 1 link")).toHaveAccessibleDescription("1 link to add.");
	});

	it("doesn't warn about the titles over one blank row", async () => {
		await start("https://example.com/shop");
		type(address(1), "");
		expect(address(1)).toHaveAccessibleDescription(/^No address/);
		expect(screen.queryByText(/^The titles may stand one row too low\./)).toBeNull();
	});

	it("flags an address that is already in the blocks, and can leave it out", async () => {
		api.blocks.mockResolvedValue([
			{ type: "link", url: "https://EXAMPLE.com/shop" },
			{ type: "image", url: "https://example.com/blog" },
		]);
		await start();
		await waitFor(() =>
			expect(address(1)).toHaveAccessibleDescription(
				"You already have a block with this address. Importing adds another.",
			),
		);
		expect(address(2)).not.toHaveAccessibleDescription();
		// With nothing left out, only the other button stays.
		await press("Show the first one left out");
		await press("Remove Music");
		expect(screen.queryByRole("button", { name: "Show the first one left out" })).toBeNull();
		await press("Remove the one you have");
		expect(screen.queryByDisplayValue("My shop")).toBeNull();
		expect(address(1)).toHaveValue("https://example.com/blog");
		expect(screen.queryByRole("group", { name: "Link 2" })).toBeNull();
		expect(button("Import 1 link")).toBeEnabled();
		expect(screen.getByText("1 link to add.").parentElement).toHaveFocus();
	});

	it("sends nothing when no row can be used, and goes to the first fault", async () => {
		await start("Shop https://example.com");
		type(address(1), "");
		await press("Import");
		expect(address(1)).toHaveFocus();
		expect(
			screen.getByText(
				"None of these links can be imported. Fix one, or go back and paste others.",
			),
		).toBeInTheDocument();
		expect(api.send).not.toHaveBeenCalled();
		type(address(1), "https://example.com");
		expect(screen.getByRole("alert")).toBeEmptyDOMElement();
	});

	it.each([
		[
			"a refusal",
			Object.assign(new Error("These links would put 501 blocks on your page."), {
				data: { httpStatus: 400, code: "BAD_REQUEST" },
			}),
			"These links would put 501 blocks on your page.",
			0,
		],
		[
			"no answer",
			new Error("Failed to fetch"),
			"Couldn't confirm the import. Check your page for the new links before you try again.",
			1,
		],
	])("keeps the list after %s, and can send it again", async (_name, cause, words, reads) => {
		api.send.mockRejectedValueOnce(cause);
		await start();
		await press("Import 2 links");
		expect(await screen.findByText(words)).toBeInTheDocument();
		expect(complete).toHaveBeenCalledTimes(reads);
		// Only the doubt about an earlier import outlives the way back to the text, and an edit.
		await press("Back to the text");
		await press("Check links");
		expect(screen.queryAllByText(words)).toHaveLength(reads);
		type(address(1), "https://example.com/store");
		expect(screen.queryAllByText(words)).toHaveLength(reads);
		await press("Import 2 links");
		expect(api.send).toHaveBeenCalledTimes(2);
	});

	it("takes a full page of links, whatever lines stand around them", () => {
		expect(readRows(`${many(500)}\nEdit`)).toHaveLength(501);
		expect(readRows(`${many(1)}\n${"Edit\n".repeat(500)}`)).toHaveLength(501);
	});

	it("takes back the longest list that Copy links can write", () => {
		const url = `https://example.com/${"a".repeat(2028)}`;
		// A title that starts with an address needs the longest mark.
		const title = `https://example.com ${"b".repeat(180)}`;
		const list = Array.from({ length: 500 }, () => ({ title, url }));
		expect([title.length, url.length]).toEqual([200, 2048]);
		expect(readRows(linksAsText(list))).toEqual(
			list.map((link, id) => ({ ...link, id, isShifted: false })),
		);
	});

	it("sends nothing after an edit that goes over what a page can hold", async () => {
		page.max = 2;
		await start(`${many(2)}\nEdit`);
		expect(button("Import 2 links")).toBeEnabled();
		type(address(3), "https://example.com/edit");
		await press("Import 3 links");
		expect(screen.getByRole("alert")).toHaveTextContent("Remove at least 1 link.");
		expect(api.send).not.toHaveBeenCalled();
	});

	it("goes to the first fault in the list on request", async () => {
		await start();
		await press("Show the first one left out");
		expect(address(3)).toHaveFocus();
		type(address(3), "https://example.com/music");
		expect(screen.queryByRole("button", { name: "Show the first one left out" })).toBeNull();
	});

	it("says at the row when the address is in the title, or is refused", async () => {
		await start(
			"https://me:secret@example.com\nShop https://example.com/2 now open\nexample.com/shop\nNode.js\nShop",
		);
		expect(address(1)).toHaveAccessibleDescription("Take out the part before the @ in this link.");
		expect(address(2)).toHaveAccessibleDescription(
			"The address is in the title, so this is left out. Move it to this field.",
		);
		// Both look like an address, and only the owner knows which one is.
		for (const n of [3, 4]) {
			expect(address(n)).toHaveAccessibleDescription(
				"No address, so this is left out. If the title is the address, move it to this field.",
			);
		}
		expect(address(5)).toHaveAccessibleDescription(
			"No address, so this is left out. Add one or remove the link.",
		);
	});

	it("opens on the field, also after an import, and on the title for a touch screen", async () => {
		await start("Shop https://example.com/shop");
		await press("Import 1 link");
		expect(
			await screen.findByRole("dialog", { name: "Import complete" }),
		).toHaveAccessibleDescription(
			"1 link added below the blocks you had. Publish to update your page.",
		);
		expect(screen.queryByRole("button", { name: "Fix what was left out" })).toBeNull();
		await press("Done");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await press("Paste your links…");
		await waitFor(() => expect(field()).toHaveFocus());
		expect(field()).toHaveValue("");
		await press("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
		await press("Paste your links…");
		await waitFor(() =>
			expect(screen.getByRole("heading", { name: "Paste your links" })).toHaveFocus(),
		);
		vi.unstubAllGlobals();
	});

	it("reads a text again after an import, and names no Publish where nothing is published", async () => {
		api.status.mockResolvedValue({ mode: "direct", available: false });
		await start("https://example.com\nShop https://example.com/shop");
		type(titleField(1), "https://example.org");
		type(address(1), "");
		await press("Back to the text");
		const text = "Shop\nhttps://example.com/shop\nhttps://example.org";
		expect(field()).toHaveValue(text);
		await press("Check links");
		expect(address(1)).toHaveValue("");
		await press("Remove https://example.org");
		await press("Import 1 link");
		expect(
			await screen.findByRole("dialog", { name: "Import complete" }),
		).toHaveAccessibleDescription("1 link added below the blocks you had.");
		await press("Done");
		await press("Paste your links…");
		type(field(), text);
		await press("Check links");
		expect(address(1)).toHaveValue("https://example.com/shop");
		expect(address(2)).toHaveValue("https://example.org");
	});

	it("brings the changes along on the way back to the text", async () => {
		await start();
		type(titleField(1), "Store");
		await press("Remove Blog");
		await press("Back to the text");
		expect(field()).toHaveValue("Store\nhttps://example.com/shop\nMusic");
	});

	it.each(["Visit https://example.com", "https://example.org"])(
		"keeps a row without an address out after going back, also when its title is %s",
		async (title) => {
			await start("Shop https://example.com/shop\nBlog https://example.com/blog");
			type(titleField(1), title);
			type(address(1), "");
			await press("Back to the text");
			await press("Check links");
			expect(titleField(1)).toHaveValue(title);
			expect(address(1)).toHaveValue("");
			expect(button("Import 1 link")).toBeEnabled();
		},
	);

	it("keeps a mistyped address at its title after going back, and reads a changed text", async () => {
		await start("Typo https://example.com/typo\nBlog https://example.com/blog");
		type(address(1), "https:/example.com/typo");
		type(titleField(2), "News");
		await press("Back to the text");
		await press("Check links");
		expect(titleField(1)).toHaveValue("Typo");
		expect(address(1)).toHaveValue("https:/example.com/typo");
		expect(address(2)).toHaveValue("https://example.com/blog");
		expect(screen.queryByRole("group", { name: "Link 3" })).toBeNull();

		await press("Back to the text");
		type(field(), "Shop https://example.com/shop");
		await press("Check links");
		expect(address(1)).toHaveValue("https://example.com/shop");
		expect(screen.queryByRole("group", { name: "Link 2" })).toBeNull();
	});

	it.each([
		[
			"Music",
			"1 was left out. Fix it now, or open Paste your links again before you leave this page.",
		],
		[
			"Music\nArt",
			"2 were left out. Fix them now, or open Paste your links again before you leave this page.",
		],
	])("keeps what an import left out: %j", async (others, words) => {
		await start(`Shop https://example.com/shop\n${others}`);
		await press("Import 1 link");
		expect(
			await screen.findByRole("dialog", { name: "Import complete" }),
		).toHaveAccessibleDescription(
			`1 link added below the blocks you had. Publish to update your page. ${words}`,
		);
		await press("Fix what was left out");
		expect(screen.getByRole("heading", { name: "Check your links" })).toHaveFocus();
		expect(titleField(1)).toHaveValue("Music");
		await press("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await press("Paste your links…");
		await screen.findByRole("dialog", { name: "Check your links" });
		expect(screen.getAllByRole("group")).toHaveLength(others.split("\n").length);
		expect(titleField(1)).toHaveValue("Music");
		await press("Back to the text");
		expect(field()).toHaveValue(others);
	});

	it("says when it couldn't check which links are there already", async () => {
		api.blocks.mockRejectedValue(new Error("down"));
		await start();
		expect(
			await screen.findByText(/LinkDen couldn't check which links you already have/),
		).toBeInTheDocument();
	});

	it.each([
		["success", "Close", "", "2 links imported. Publish to update your page."],
		[
			"success",
			"Close",
			"\nMusic",
			"2 links imported. Publish to update your page. 1 was left out. To fix it, open Paste your links again before you leave this page.",
		],
		// The rows left out went with the page, so nothing sends the person back to them.
		[
			"success",
			"leave",
			"\nMusic",
			"2 links imported. Publish to update your page. 1 was left out.",
		],
		[
			"success",
			"leave",
			"\nMusic\nArt",
			"2 links imported. Publish to update your page. 2 were left out.",
		],
		["error", "Close", "\nMusic", "Couldn't import the links. Try again."],
	] as const)(
		"tells %s in a toast when the dialog was closed or the page left meanwhile: %s%j",
		async (kind, way, others, words) => {
			vi.useFakeTimers({ shouldAdvanceTime: true });
			try {
				await start(`${many(2)}${others}`);
				let settle = () => {};
				api.send.mockReturnValueOnce(
					new Promise((resolve, reject) => {
						settle = () =>
							kind === "success"
								? resolve({ linksImported: 2 })
								: reject(Object.assign(new Error("x"), { data: { httpStatus: 500 } }));
					}),
				);
				await press("Import 2 links");
				// The dialog stays shut for 20 seconds, then lets go.
				await act(async () => vi.advanceTimersByTimeAsync(20_001));
				if (way === "leave") cleanup();
				else await press("Close");
				await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
				await act(async () => settle());
				await waitFor(() => expect(toast[kind]).toHaveBeenCalledOnce());
				expect(toast[kind]).toHaveBeenCalledWith(words, expect.anything());
			} finally {
				vi.useRealTimers();
			}
		},
	);

	it("keeps the checked list when it is closed by mistake", async () => {
		await start();
		await press("Remove Music");
		await press("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await press("Paste your links…");
		await screen.findByRole("dialog", { name: "Check your links" });
		expect(screen.queryByRole("group", { name: "Link 3" })).toBeNull();
		expect(titleField(2)).toHaveValue("Blog");
	});
});
