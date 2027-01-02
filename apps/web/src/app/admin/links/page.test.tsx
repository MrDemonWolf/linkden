import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	address,
	api,
	askToDelete,
	behind,
	block,
	blockStatus,
	button,
	discardQuestion,
	edit,
	editorGone,
	FULL_PAGE,
	failed,
	has,
	hasFocus,
	hold,
	isOn,
	isStatic,
	MAX_BLOCKS,
	media,
	menu,
	order,
	pause,
	press,
	readAgain,
	remove,
	resize,
	row,
	type Shown,
	save,
	saveAndAdd,
	server,
	show,
	shown,
	statusTexts,
	title,
	toast,
	toastAction,
	toasts,
	toggle,
	type,
} from "./page-harness";

// Late answers and filters are in page-answers.test.tsx: one file for both holds up the whole run.

describe("Page → Blocks", { timeout: 60_000 }, () => {
	describe("moving", () => {
		it("moves a row from its menu, keeps the focus there and says where it is", async () => {
			await show();
			for (const [item, text, now] of [
				["Move down", "Block A moved to position 2 of 3.", "BAC"],
				["Move to bottom", "Block A moved to position 3 of 3.", "BCA"],
				["Move up", "Block A moved to position 2 of 3.", "BAC"],
				["Move to top", "Block A moved to position 1 of 3.", "ABC"],
			] as const) {
				await menu("A", item);
				await waitFor(() => expect(order()).toBe(now));
				await waitFor(() => expect(statusTexts()).toContain(text));
				await hasFocus(() => button("More actions for Block A"));
				expect(shown()).toBe(now);
			}
		});

		it("sends the moves made during a request together after it", async () => {
			await show();
			const finish = hold(api.reorder);
			for (const [id, item] of [
				["A", "Move down"],
				["A", "Move down"],
				["C", "Move to top"],
			] as const) {
				await menu(id, item);
				await hasFocus(() => button(`More actions for Block ${id}`));
			}
			expect(api.reorder).toHaveBeenCalledTimes(1);
			await finish();
			await waitFor(() => expect(api.reorder).toHaveBeenCalledTimes(2));
			await waitFor(() => expect(order()).toBe("CBA"));
		});

		it("puts the row back when the order can't be saved", async () => {
			await show();
			const finish = hold(api.reorder);
			await menu("A", "Move to bottom");
			await waitFor(() => expect(shown()).toBe("BCA"));
			const said = () => statusTexts().filter((text) => text?.includes("moved to position"));
			expect(said()).toEqual([]);
			await finish(new Error("D1 says no"));
			await waitFor(() => expect(shown()).toBe("ABC"));
			expect(toasts("error")).toHaveLength(1);
			expect(said()).toEqual([]);
		});

		it("says to publish once when a draft moved first", async () => {
			isStatic();
			has(block("A", { status: "draft" }), block("B"), block("C"));
			await show();
			const finish = hold(api.reorder);
			await menu("A", "Move down");
			await menu("C", "Move to top");
			await finish();
			await waitFor(() => expect(order()).toBe("CBA"));
			await waitFor(() =>
				expect(toasts()).toEqual(["Changes saved. Publish to update your page."]),
			);
		});

		it("repeats the server's reason when the order changed somewhere else", async () => {
			await show();
			const reason = "The order of your blocks changed somewhere else. Check it, then try again.";
			api.reorder.mockRejectedValueOnce(
				Object.assign(new Error(reason), { data: { code: "CONFLICT", httpStatus: 409 } }),
			);
			const reads = api.list.mock.calls.length;
			await menu("A", "Move down");
			await waitFor(() => expect(toasts("error")).toEqual([reason]));
			await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(reads));
		});

		it.each(["Move to bottom", "Move to top"])(
			"brings the row back into view when %s fails",
			async (item) => {
				await show();
				const id = item === "Move to bottom" ? "A" : "C";
				const more = () => button(`More actions for Block ${id}`);
				const finish = hold(api.reorder);
				await menu(id, item);
				await hasFocus(more);
				const scroll = vi.mocked(Element.prototype.scrollIntoView);
				let at: { order: string; element: unknown } | null = null;
				scroll.mockClear();
				scroll.mockImplementation(function (this: Element) {
					at = { order: shown(), element: this };
				});
				await finish(new Error("offline"));
				await failed();
				await waitFor(() => expect(at).toEqual({ order: "ABC", element: more() }));
				await hasFocus(more);
			},
		);

		it("does not move the window for a person who scrolled or tabbed away", async () => {
			await show();
			const more = () => button("More actions for Block A");
			const scroll = vi.mocked(Element.prototype.scrollIntoView);
			let finish = hold(api.reorder);
			await menu("A", "Move to bottom");
			await hasFocus(more);
			button("Add block").focus();
			scroll.mockClear();
			await finish(new Error("offline"));
			await failed();
			await pause(300);
			expect(document.activeElement).toBe(button("Add block"));
			expect(scroll).not.toHaveBeenCalled();
			finish = hold(api.reorder);
			await menu("A", "Move to bottom");
			await hasFocus(more);
			vi.spyOn(more(), "getBoundingClientRect").mockReturnValue({
				top: -900,
				bottom: -860,
			} as DOMRect);
			scroll.mockClear();
			await finish(new Error("offline"));
			await pause(300);
			expect(document.activeElement).toBe(more());
			expect(scroll).not.toHaveBeenCalled();
		});
	});

	describe("hiding", () => {
		it("keeps the switch where it was pressed and announces it", async () => {
			await show();
			fireEvent.click(screen.getByRole("switch", { name: "Show Block A on page" }));
			await waitFor(() => expect(row("A")?.isEnabled).toBe(false));
			await waitFor(() => expect(statusTexts()).toContain("Block A is now hidden from your page."));
			expect(toast.success).not.toHaveBeenCalled();
		});

		it("says why a block that is turned on still doesn't show", async () => {
			has(block("A", { status: "draft", isEnabled: false }), block("B"));
			await show();
			fireEvent.click(toggle("A"));
			await waitFor(() =>
				expect(statusTexts()).toContain("Block A is turned on. It's still a draft."),
			);
		});

		it("switches back and loads the list again when that fails", async () => {
			await show();
			api.toggle.mockRejectedValueOnce(new Error("Failed to fetch"));
			const reads = api.list.mock.calls.length;
			const toggle = screen.getByRole("switch", { name: "Show Block A on page" });
			fireEvent.click(toggle);
			await waitFor(() => expect(toasts("error")).toHaveLength(1));
			expect(toggle.getAttribute("aria-checked")).toBe("true");
			await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(reads));
		});

		it("lets the last of two quick presses win", async () => {
			await show();
			const finish = hold(api.toggle);
			const toggle = screen.getByRole("switch", { name: "Show Block A on page" });
			fireEvent.click(toggle);
			await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
			fireEvent.click(toggle);
			await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
			await finish();
			await waitFor(() => expect(api.toggle).toHaveBeenCalledTimes(2));
			expect(row("A")?.isEnabled).toBe(true);
			expect(toggle.getAttribute("aria-checked")).toBe("true");
		});

		it("says nothing about a press that a later one replaced", async () => {
			await show();
			const first = hold(api.toggle);
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(api.toggle).toHaveBeenCalledTimes(1));
			const second = hold(api.toggle);
			fireEvent.click(toggle("A"));
			await first();
			await waitFor(() => expect(api.toggle).toHaveBeenCalledTimes(2));
			await pause();
			expect(isOn("A")).toBe(true);
			expect(statusTexts().join(" ")).not.toMatch(/hidden/);
			await second();
			await waitFor(() => expect(statusTexts()).toContain("Block A is turned on."));
		});

		it("does not call a block a draft that went to the page before it was turned on", async () => {
			has(block("A", { status: "draft", isEnabled: false }), block("B"));
			await show();
			const finish = hold(api.publishAll);
			await menu("A", "Add to page");
			fireEvent.click(toggle("A"));
			await finish();
			await waitFor(() => expect(statusTexts()).toContain("Block A is turned on."));
		});

		it("goes back to the switch when the last hidden block can't be shown", async () => {
			has(block("A", { isEnabled: false }), block("B"));
			await show();
			fireEvent.click(button(/^Hidden/));
			const finish = hold(api.toggle);
			press(toggle("A"));
			await hasFocus(() => button("Show all"));
			await finish(new Error("offline"));
			await failed();
			await hasFocus(() => toggle("A"));
		});

		it("goes back from the next row too, and leaves a person who went on alone", async () => {
			has(block("A", { isEnabled: false }), block("B", { isEnabled: false }), block("C"));
			await show();
			fireEvent.click(button(/^Hidden/));
			let finish = hold(api.toggle);
			press(toggle("A"));
			await hasFocus(() => button("Edit Block B"));
			await finish(new Error("offline"));
			await failed();
			await hasFocus(() => toggle("A"));
			finish = hold(api.toggle);
			press(toggle("A"));
			await hasFocus(() => button("Edit Block B"));
			button("Add block").focus();
			await finish(new Error("offline"));
			await pause(300);
			expect(document.activeElement).toBe(button("Add block"));
		});
	});

	it("leaves the focus of a later press alone when an earlier one fails", async () => {
		await show();
		const finish = hold(api.toggle);
		press(toggle("A"));
		await menu("B", "Move down");
		const more = () => button("More actions for Block B");
		await hasFocus(more);
		await finish(new Error("offline"));
		await failed();
		await pause(300);
		expect(document.activeElement).toBe(more());
		expect(isOn("A")).toBe(true);
	});

	it("gives the focus back to the row whose own press sent it away, not to an earlier one", async () => {
		has(...["A", "B", "C"].map((id) => block(id, { isEnabled: false })));
		await show();
		fireEvent.click(button(/^Hidden/));
		const finishA = hold(api.toggle);
		press(toggle("A"));
		await hasFocus(() => button("Edit Block B"));
		press(toggle("B"));
		await hasFocus(() => button("Edit Block C"));
		const finishB = hold(api.toggle);
		await finishA(new Error("offline"));
		await failed();
		await pause(300);
		expect(document.activeElement).toBe(button("Edit Block C"));
		await finishB(new Error("offline"));
		await hasFocus(() => toggle("B"));
	});

	it("leaves the focus on Edit after See drafts when the switch fails", async () => {
		has(block("A", { status: "draft" }), block("B"));
		await show();
		press(button("See drafts"));
		await hasFocus(() => button("Edit Block A"));
		const finish = hold(api.toggle);
		press(toggle("A"));
		button("Edit Block A").focus();
		await finish(new Error("offline"));
		await failed();
		await pause(300);
		expect(document.activeElement).toBe(button("Edit Block A"));
	});

	it.each(["hide", "move"])("says once that a static page needs a publish: %s", async (first) => {
		isStatic();
		await show();
		const hide = () =>
			fireEvent.click(screen.getByRole("switch", { name: "Show Block A on page" }));
		const move = () => menu("B", "Move down");
		await (first === "hide" ? hide() : move());
		await waitFor(() => expect(toasts()).toEqual(["Changes saved. Publish to update your page."]));
		api.status.mockResolvedValue({ mode: "static", available: true, hasUnpublishedChanges: true });
		await (first === "hide" ? move() : hide());
		await waitFor(() => expect(api.toggle).toHaveBeenCalled());
		await waitFor(() => expect(api.reorder).toHaveBeenCalled());
		expect(toasts()).toHaveLength(1);
	});

	describe("an empty page", () => {
		beforeEach(() => has());

		it("starts with the picker in the page, without a toolbar or a way out", async () => {
			const { container } = await show("Add link");
			expect(screen.getByRole("heading", { level: 2, name: "Add your first link" })).toBeTruthy();
			expect(container.contains(screen.getByLabelText("Paste a link"))).toBe(true);
			for (const name of ["Add block", "Close"]) {
				expect(screen.queryByRole("button", { name })).toBeNull();
			}
			expect(screen.queryByRole("toolbar", { name: "Filter blocks" })).toBeNull();
			expect(document.activeElement).toBe(document.body);
			fireEvent.keyDown(screen.getByLabelText("Paste a link"), { key: "Escape" });
			expect(screen.getByLabelText("Paste a link")).toBeTruthy();
		});

		it("has it in the page on a phone too", async () => {
			media.lg = false;
			const { container } = await show("Add link");
			expect(container.contains(screen.getByLabelText("Paste a link"))).toBe(true);
			expect(screen.queryByRole("dialog")).toBeNull();
		});

		it("makes a draft of a pasted address and opens it", async () => {
			await show("Add link");
			fireEvent.change(screen.getByLabelText("Paste a link"), {
				target: { value: "example.com" },
			});
			fireEvent.click(button("Add link"));
			await waitFor(() => expect(title().value).toBe("example.com"));
			expect(api.create).toHaveBeenCalledTimes(1);
			expect(api.create.mock.lastCall?.[0]).toMatchObject({
				type: "link",
				title: "example.com",
				url: "https://example.com",
				position: 0,
			});
			expect(row(server.rows[0]!.id)?.status).toBe("draft");
			expect(toasts()).toEqual(["Link added as a draft"]);
			// The guessed title is selected, so typing replaces it.
			await hasFocus(title);
			expect([title().selectionStart, title().selectionEnd]).toEqual([0, "example.com".length]);
		});

		describe.each([true, false])("when another tab adds the first block, lg %s", (lg) => {
			beforeEach(() => {
				media.lg = lg;
			});
			const addWhileTheListIsRead = async () => {
				const { client } = await show("Add link");
				const finish = hold(api.create);
				const field = screen.getByLabelText("Paste a link");
				field.focus();
				fireEvent.change(field, { target: { value: "example.com" } });
				fireEvent.submit(field.closest("form") as HTMLFormElement);
				await waitFor(() => expect(api.create).toHaveBeenCalled());
				has(block("A"));
				await readAgain(client);
				expect(button("Edit Block A")).toBeTruthy();
				return finish;
			};

			it("focuses Add block", async () => {
				const { client } = await show("Add link");
				screen.getByLabelText("Paste a link").focus();
				has(block("A"));
				await readAgain(client);
				await hasFocus(() => button("Add block"));
			});

			it("leaves the focus alone when it was somewhere else", async () => {
				const { client } = await show("Add link");
				has(block("A"));
				await readAgain(client);
				expect(button("Edit Block A")).toBeTruthy();
				expect(document.activeElement).toBe(document.body);
			});

			it("still opens the block of an add on its way", async () => {
				const finish = await addWhileTheListIsRead();
				await finish();
				await waitFor(() => expect(title().value).toBe("example.com"));
				await hasFocus(title);
			});

			it("focuses Add block when an add on its way fails", async () => {
				const finish = await addWhileTheListIsRead();
				await finish(new Error("Failed to fetch"));
				await waitFor(() => expect(toasts("error")).toHaveLength(1));
				await hasFocus(() => button("Add block"));
			});
		});
	});

	describe("adding", () => {
		it("keeps www. out of the title and in the address", async () => {
			await show();
			press(button("Add block"));
			const field = screen.getByLabelText("Paste a link");
			await hasFocus(() => field);
			fireEvent.change(field, { target: { value: "www.example.com/talks" } });
			fireEvent.submit(field.closest("form") as HTMLFormElement);
			await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
			expect(api.create.mock.lastCall?.[0]).toMatchObject({
				type: "link",
				title: "example.com",
				url: "https://www.example.com/talks",
				position: 3,
			});
			await waitFor(() => expect(title().value).toBe("example.com"));
		});

		it("creates nothing for text that is no address", async () => {
			await show();
			press(button("Add block"));
			const field = screen.getByLabelText("Paste a link");
			fireEvent.change(field, { target: { value: "not a link" } });
			fireEvent.submit(field.closest("form") as HTMLFormElement);
			expect(field.getAttribute("aria-invalid")).toBe("true");
			expect(api.create).not.toHaveBeenCalled();
		});

		it("opens and closes the picker, and gives the focus back", async () => {
			await show();
			press(button("Add block"));
			expect(button("Add block").getAttribute("aria-expanded")).toBe("true");
			const group = screen.getByRole("group", { name: "Add a block" });
			fireEvent.keyDown(within(group).getByLabelText("Paste a link"), { key: "Escape" });
			expect(screen.queryByRole("group", { name: "Add a block" })).toBeNull();
			expect(document.activeElement).toBe(button("Add block"));
			press(button("Add block"));
			fireEvent.click(button("Close"));
			expect(document.activeElement).toBe(button("Add block"));
		});

		it("focuses headings, not text fields, on touch", async () => {
			media.coarse = true;
			await show();
			press(button("Add block"));
			await hasFocus(() => screen.getByRole("heading", { name: "Add a block" }));
			fireEvent.click(within(screen.getByRole("group", { name: "Add a block" })).getByText("Text"));
			await hasFocus(() => screen.getByRole("heading", { name: "Edit text" }));
		});

		it("focuses the sheet's title on a phone", async () => {
			Object.assign(media, { lg: false, coarse: true });
			await show();
			press(button("Add block"));
			await hasFocus(() => screen.getByRole("heading", { name: "Add a block" }));
		});

		it("keeps the picker open and the focus in it when adding fails", async () => {
			await show();
			press(button("Add block"));
			api.create.mockRejectedValueOnce(new Error("Failed to fetch"));
			const tile = button("Divider");
			press(tile);
			await waitFor(() => expect(toasts("error")).toHaveLength(1));
			expect(document.activeElement).toBe(tile);
		});

		it("closes the sheet with browser Back on a phone", async () => {
			media.lg = false;
			await show();
			press(button("Add block"));
			await screen.findByRole("dialog", { name: "Add a block" });
			act(() => window.history.back());
			await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
			await hasFocus(() => button("Add block"));
		});

		it("opens the picker for ?add=connect and creates nothing", async () => {
			address.search = "add=connect";
			window.history.replaceState(null, "", "/admin/links?add=connect");
			await show();
			expect(screen.getByRole("group", { name: "Add a block" })).toBeTruthy();
			await hasFocus(() => button("Contact form"));
			expect(api.create).not.toHaveBeenCalled();
			expect(window.location.search).toBe("");
		});

		it("follows the same link pressed again while the page is open", async () => {
			const { again } = await show();
			address.search = "add=connect";
			again();
			await hasFocus(() => button("Contact form"));
		});

		it("offers no way past a full page", async () => {
			has(...Array.from({ length: MAX_BLOCKS }, (_, index) => block(`n${index}`)));
			await show();
			const add = button("Add block");
			expect(add.getAttribute("aria-disabled")).toBe("true");
			expect(document.getElementById(add.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
				FULL_PAGE,
			);
			fireEvent.click(add);
			expect(screen.queryByRole("group", { name: "Add a block" })).toBeNull();
			press(button("More actions for Block n0"));
			const item = await screen.findByRole("menuitem", { name: /^Duplicate/ });
			expect(item.getAttribute("aria-disabled")).toBe("true");
			expect(item.textContent).toContain(FULL_PAGE);
		});

		it("turns the paste field off when a full page opens the picker from the address", async () => {
			has(...Array.from({ length: MAX_BLOCKS }, (_, index) => block(`n${index}`)));
			address.search = "add=connect";
			await show();
			expect((screen.getByLabelText("Paste a link") as HTMLInputElement).disabled).toBe(true);
		});
	});

	describe("taking a new block back", () => {
		/** Adds a Text block, which opens in the editor, and gives its id. */
		const addText = async () => {
			press(button("Add block"));
			const role = media.lg ? "group" : "dialog";
			const picker = await screen.findByRole(role, { name: "Add a block" });
			// With the focus on it: the answer opens the block only for a person who waited there.
			press(within(picker).getByText("Text").closest("button")!);
			await screen.findByLabelText(/^Title/);
			expect(toasts()).toEqual(["Text added as a draft"]);
			return server.rows.at(-1)!.id;
		};
		const gone = () => waitFor(() => expect(shown()).toBe("ABC"));

		it.each(["closed", "open"])(
			"takes back a block that was only looked at: %s",
			async (editor) => {
				await show();
				const id = await addText();
				if (editor === "closed") {
					fireEvent.click(button("Back to blocks"));
					await waitFor(() => expect(screen.queryByLabelText(/^Title/)).toBeNull());
				}
				const undo = toastAction();
				expect(undo?.label).toBe("Undo");
				act(() => {
					undo?.onClick();
					undo?.onClick();
				});
				await gone();
				expect(screen.queryByLabelText(/^Title/)).toBeNull();
				expect(screen.queryByRole("alertdialog")).toBeNull();
				expect(api.remove.mock.calls.map(([input]) => input)).toEqual([{ id }]);
				await hasFocus(() => button("Edit Block C"));
				expect(toasts("info")).toEqual([]);
			},
		);

		describe.each([
			["on a computer", true],
			["on a phone", false],
		])("from its open editor, %s", (_, lg) => {
			const undoWhileOpen = async () => {
				media.lg = lg;
				await show();
				const id = await addText();
				const finish = hold(api.remove);
				act(() => toastAction()?.onClick());
				// Nothing can be typed that the answer would throw away.
				await editorGone();
				await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1));
				await hasFocus(() => button("Edit Text"));
				return { id, finish };
			};

			it("closes the editor before the answer", async () => {
				const { finish } = await undoWhileOpen();
				// Nor can it be opened again to type in.
				fireEvent.click(button("Edit Text"));
				await pause();
				expect(screen.queryByLabelText(/^Title/)).toBeNull();
				await finish();
				await gone();
				await hasFocus(() => button("Edit Block C"));
			});

			it("leaves a person alone who went on before the answer", async () => {
				const { finish } = await undoWhileOpen();
				button("Edit Block A").focus();
				await finish();
				await gone();
				await pause();
				expect(document.activeElement).toBe(button("Edit Block A"));
			});

			it("keeps the block, which opens again, when the delete fails", async () => {
				const { id, finish } = await undoWhileOpen();
				await finish(new Error("Failed to fetch"));
				await failed();
				expect(shown()).toBe(`ABC${id}`);
				await hasFocus(() => button("Edit Text"));
				fireEvent.click(button("Edit Text"));
				await screen.findByLabelText(/^Title/);
			});
		});

		it("takes the offer away when the block is deleted from its menu", async () => {
			await show();
			const id = await addText();
			fireEvent.click(button("Back to blocks"));
			await hasFocus(() => button("Edit Text"));
			press(button("More actions for Text"));
			fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
			const question = within(await screen.findByRole("alertdialog"));
			expect(toast.dismiss).not.toHaveBeenCalledWith(`added:${id}`);
			press(question.getByText("Delete block"));
			await gone();
			expect(toast.dismiss).toHaveBeenCalledWith(`added:${id}`);
		});

		it("stops offering Undo once something is typed", async () => {
			await show();
			const id = await addText();
			expect(toast.dismiss).not.toHaveBeenCalledWith(`added:${id}`);
			fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "About" } });
			await waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith(`added:${id}`));
		});

		it("says so when the draft can't be taken back", async () => {
			await show();
			const id = await addText();
			fireEvent.click(button("Back to blocks"));
			await waitFor(() => expect(screen.queryByLabelText(/^Title/)).toBeNull());
			api.remove.mockRejectedValueOnce(new Error("Failed to fetch"));
			await act(async () => toastAction()?.onClick());
			await waitFor(() =>
				expect(toasts("error")).toEqual(["Couldn't delete the block. Try again."]),
			);
			expect(shown()).toBe(`ABC${id}`);
		});
	});

	it("duplicates as a draft under the original, with its schedule and switch", async () => {
		const start = "2031-03-04T10:00:00.000Z" as unknown as Date;
		has(block("A", { isEnabled: false, scheduledStart: start }), block("B"));
		await show();
		await menu("A", "Duplicate");
		await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
		expect(api.create.mock.lastCall?.[0]).toMatchObject({
			title: "Block A copy",
			status: "draft",
			position: 1,
			isEnabled: false,
			scheduledStart: start,
		});
		await hasFocus(() => button("Edit Block A copy"));
		expect(server.rows.map((r) => r.title)).toEqual(["Block A", "Block A copy", "Block B"]);
	});

	describe("drafts", () => {
		const ready = (id: string) => block(id, { status: "draft" });
		const unfinished = (id: string) => block(id, { status: "draft", url: null });

		it("adds only the ready drafts and says how many are left", async () => {
			has(ready("A"), unfinished("B"), ready("C"), block("D"));
			await show();
			expect(
				screen.getByText("3 drafts aren't on your page yet. 1 still needs details."),
			).toBeTruthy();
			press(button("Add 2 drafts to page"));
			await waitFor(() =>
				expect(api.publishAll).toHaveBeenCalledWith({ ids: ["A", "C"] }, expect.anything()),
			);
			await waitFor(() => expect(toasts()).toEqual(["2 blocks added to your page"]));
			await screen.findByText("1 draft still needs details.");
			expect(screen.queryByRole("button", { name: /^Add \d/ })).toBeNull();
			await hasFocus(() => button("See drafts"));
		});

		it("keeps the focus after adding from the Drafts filter", async () => {
			has(ready("A"), unfinished("B"));
			await show();
			press(button(/^Drafts/));
			press(button("Add 1 draft to page"));
			await hasFocus(() => button("Edit Block B"));
		});

		it("offers to add drafts only while the list shows all of them", async () => {
			has(ready("A"), block("B", { isEnabled: false }), ready("C"));
			await show();
			expect(button("Add 2 drafts to page")).toBeTruthy();
			press(button(/^Hidden/));
			expect(screen.queryByRole("button", { name: /^Add \d/ })).toBeNull();
			expect(screen.getByText("2 drafts aren't on your page yet.")).toBeTruthy();
			press(button("See drafts"));
			expect(button("Add 2 drafts to page")).toBeTruthy();
		});

		it("goes away without losing the focus", async () => {
			has(ready("A"), block("B"));
			await show();
			press(button("Add 1 draft to page"));
			await waitFor(() => expect(screen.queryByText(/isn't on your page yet/)).toBeNull());
			await hasFocus(() => button("Add block"));
		});

		it("shows the drafts, starting at the first that needs something", async () => {
			has(ready("A"), unfinished("B"), block("C"));
			await show();
			press(button("See drafts"));
			await hasFocus(() => button("Edit Block B"));
			expect(screen.queryByRole("button", { name: "Edit Block C" })).toBeNull();
			expect(screen.queryByRole("button", { name: "See drafts" })).toBeNull();
		});

		it("follows ?filter=drafts, also when the page is open already", async () => {
			has(ready("A"), block("B"));
			const { again } = await show();
			expect(button("Edit Block B")).toBeTruthy();
			address.search = "filter=drafts";
			again();
			await waitFor(() =>
				expect(screen.queryByRole("button", { name: "Edit Block B" })).toBeNull(),
			);
			expect(button(/^Drafts/).getAttribute("aria-pressed")).toBe("true");
		});

		it("adds a saved draft from its toast", async () => {
			has(ready("A"), ready("B"));
			await show();
			await edit("A");
			type("Shop");
			save();
			await editorGone();
			expect(toasts()).toEqual(["Draft saved. Visitors can't see it yet."]);
			expect(toastAction()?.label).toBe("Add to page");
			act(() => toastAction()?.onClick());
			await waitFor(() => expect(toasts().at(-1)).toBe("1 block added to your page"));
			expect(api.publishAll.mock.calls.map(([input]) => input)).toEqual([{ ids: ["A"] }]);
		});

		it("saves and adds a draft with one press", async () => {
			has(ready("A"), block("B"));
			await show();
			await edit("A");
			type("Shop");
			saveAndAdd();
			await editorGone();
			await waitFor(() => expect(toasts()).toEqual(["1 block added to your page"]));
			expect(api.update).toHaveBeenCalledTimes(1);
			expect(api.publishAll.mock.calls.map(([input]) => input)).toEqual([{ ids: ["A"] }]);
			expect(row("A")).toMatchObject({ title: "Shop", status: "published" });
			await waitFor(() => expect(screen.queryByText("Draft")).toBeNull());
		});

		it("adds an unchanged draft without a save", async () => {
			has(ready("A"), block("B"));
			await show();
			await edit("A");
			saveAndAdd();
			await editorGone();
			await waitFor(() => expect(toasts()).toEqual(["1 block added to your page"]));
			expect(api.update).not.toHaveBeenCalled();
			expect(api.publishAll).toHaveBeenCalledTimes(1);
		});

		it("keeps the saved draft when adding fails", async () => {
			has(ready("A"), block("B"));
			await show();
			api.publishAll.mockRejectedValueOnce(new Error("Failed to fetch"));
			await edit("A");
			type("Shop");
			saveAndAdd();
			await editorGone();
			await waitFor(() => expect(toasts("error")).toEqual(["Couldn't add the draft. Try again."]));
			expect(toasts()).toEqual([]);
			expect(row("A")).toMatchObject({ title: "Shop", status: "draft" });
			expect(button("Add 1 draft to page")).toBeTruthy();
		});

		it("takes the draft toasts away when the strip adds the draft", async () => {
			has(ready("A"), block("B"));
			await show();
			await edit("A");
			type("Shop");
			save();
			await editorGone();
			toast.dismiss.mockClear();
			api.publishAll.mockRejectedValueOnce(new Error("Failed to fetch"));
			press(button("Add 1 draft to page"));
			await failed();
			// It is still a draft, so they are still true.
			expect(toast.dismiss).not.toHaveBeenCalledWith("saved");
			press(await screen.findByRole("button", { name: "Add 1 draft to page" }));
			await waitFor(() => expect(toasts().at(-1)).toBe("1 block added to your page"));
			expect(toast.dismiss).toHaveBeenCalledWith("added:A");
			expect(toast.dismiss).toHaveBeenCalledWith("saved");
		});

		it("leads to the page once the block is on it, and not before a publish", async () => {
			const open = vi.fn();
			vi.stubGlobal("open", open);
			has(ready("A"), block("B"));
			const { unmount } = await show();
			await menu("A", "Add to page");
			await waitFor(() => expect(toasts()).toEqual(["1 block added to your page"]));
			expect(toastAction()?.label).toBe("View page");
			toastAction()?.onClick();
			expect(open.mock.calls).toEqual([["https://public.example", "_blank", "noopener"]]);
			unmount();
			isStatic();
			has(ready("A"), block("B"));
			await show();
			await menu("A", "Add to page");
			await waitFor(() =>
				expect(toasts().at(-1)).toBe("1 block added. Publish to update your page."),
			);
			expect(toastAction()).toBeUndefined();
		});

		it("closes an unchanged draft without a request and still offers the next step", async () => {
			has(ready("A"));
			await show();
			await edit("A");
			save();
			await editorGone();
			expect(api.update).not.toHaveBeenCalled();
			expect(toasts()).toEqual(["Draft saved. Visitors can't see it yet."]);
			expect(toastAction()?.label).toBe("Add to page");
		});

		it("does not offer a draft that still needs something", async () => {
			has(block("A", { type: "header", title: "Block A", status: "draft" }), unfinished("B"));
			await show();
			await edit("B");
			type("Shop");
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalled());
			await editorGone();
			expect(toasts()).toEqual(["Draft saved. It still needs an address."]);
			expect(toastAction()).toBeUndefined();
		});

		it.each([
			["static", { published: 1, skipped: 0 }, {}, "1 block added. Publish to update your page."],
			["direct", { published: 1, skipped: 0 }, { isEnabled: false }, "1 block added. It's hidden."],
			[
				"direct",
				{ published: 0, skipped: 0 },
				{},
				"Nothing was added. The draft was already added or deleted.",
			],
			[
				"direct",
				{ published: 0, skipped: 1 },
				{},
				"Nothing was added. 1 draft still needs details.",
			],
		])("says what adding did (%s, %o, %o)", async (mode, answer, patch, text) => {
			if (mode === "static") isStatic();
			has({ ...ready("A"), ...patch }, block("B"));
			await show();
			api.publishAll.mockImplementationOnce(async () => {
				if (answer.published) server.rows = server.rows.map((r) => ({ ...r, status: "published" }));
				return answer;
			});
			await menu("A", /^Add to page/);
			await waitFor(() => expect(toasts(answer.published ? "success" : "info")).toEqual([text]));
		});
	});

	describe("the editor", () => {
		it("sends only what changed, with the values it replaces", async () => {
			await show();
			await edit("A");
			type("Shop");
			// Meanwhile another tab changes a different field.
			server.rows = server.rows.map((r) =>
				r.id === "A" ? { ...r, config: '{"description":"Other tab"}' } : r,
			);
			save();
			await editorGone();
			expect(api.update.mock.lastCall?.[0]).toEqual({
				id: "A",
				title: "Shop",
				base: { title: "Block A" },
			});
			expect(row("A")).toMatchObject({ title: "Shop", config: '{"description":"Other tab"}' });
			expect(toasts()).toEqual(["Changes saved. Your page is updated."]);
		});

		it("asks when another tab changed the same field, and writes nothing", async () => {
			await show();
			await edit("A");
			type("Mine");
			server.rows = server.rows.map((r) => (r.id === "A" ? { ...r, title: "Theirs" } : r));
			save();
			await screen.findByRole("alertdialog");
			expect(row("A")?.title).toBe("Theirs");
			expect(toast.success).not.toHaveBeenCalled();
			fireEvent.click(button("Save my version"));
			await editorGone();
			expect(row("A")?.title).toBe("Mine");
			expect(api.update.mock.lastCall?.[0].base).toEqual({ title: "Theirs" });
		});

		it("says so when the block was deleted elsewhere", async () => {
			await show();
			await edit("A");
			type("Mine");
			server.rows = server.rows.filter((r) => r.id !== "A");
			save();
			await screen.findAllByText(/deleted/);
			expect(title().value).toBe("Mine");
			expect(toast.error).not.toHaveBeenCalled();
		});

		it.each([true, false])("closes after a save and focuses the row (page: %s)", async (lg) => {
			media.lg = lg;
			await show();
			await edit("B");
			type("Shop");
			save();
			await editorGone();
			await hasFocus(() => button("Edit Shop"));
		});

		it("comes back to where the list was", async () => {
			await show();
			vi.stubGlobal("scrollY", 640);
			await edit("C");
			expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: "instant" });
			fireEvent.click(button("Back to blocks"));
			await editorGone();
			expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 640, behavior: "instant" });
			await hasFocus(() => button("Edit Block C"));
		});

		it("keeps text typed during a save, then closes once that is saved too", async () => {
			await show();
			const finish = hold(api.update);
			await edit("A");
			type("first");
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalled());
			type("first and more");
			await finish();
			expect(title().value).toBe("first and more");
			save();
			await editorGone();
			expect(api.update.mock.lastCall?.[0]).toEqual({
				id: "A",
				title: "first and more",
				base: { title: "first" },
			});
		});

		it("goes on from the title the server stored", async () => {
			await show();
			const answer = api.update.getMockImplementation() as (input: unknown) => Promise<object>;
			api.update.mockImplementation(async (input: unknown) => ({
				...(await answer(input)),
				title: "Shop",
			}));
			const finish = hold(api.update);
			await edit("A");
			type("<b>Shop</b>");
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalled());
			fireEvent.change(screen.getByLabelText("Address"), {
				target: { value: "https://later.example" },
			});
			await finish();
			await waitFor(() => expect(title().value).toBe("Shop"));
			expect(screen.getByLabelText<HTMLInputElement>("Address").value).toBe(
				"https://later.example",
			);
		});

		it.each([true, false])(
			"gives a save's answer to the editor across 1024px (page: %s)",
			async (lg) => {
				media.lg = lg;
				await show();
				const finish = hold(api.update);
				await edit("A");
				type("Shop");
				save();
				await waitFor(() => expect(api.update).toHaveBeenCalled());
				resize(!lg);
				await finish(new Error("Failed to fetch"));
				await screen.findByRole("button", { name: "Try again" });
				expect(title().value).toBe("Shop");
				fireEvent.click(button("Try again"));
				resize(lg);
				await editorGone();
				expect(row("A")?.title).toBe("Shop");
				await hasFocus(() => button("Edit Shop"));
			},
		);

		it("leaves the list alone while a block is edited", async () => {
			await show();
			await edit("A");
			await pause();
			vi.mocked(blockStatus).mockClear();
			for (const text of ["O", "On", "One"]) type(text);
			expect(blockStatus).not.toHaveBeenCalled();
		});

		it("keeps a failed save to its own footer", async () => {
			await show();
			await edit("A");
			type("Shop");
			api.update.mockRejectedValueOnce(new Error("Failed to fetch"));
			save();
			await screen.findByRole("button", { name: "Try again" });
			expect(toast.error).not.toHaveBeenCalled();
			expect(title().value).toBe("Shop");
			fireEvent.click(button("Try again"));
			await editorGone();
			expect(row("A")?.title).toBe("Shop");
		});

		it.each([
			["Back to blocks", () => fireEvent.click(button("Back to blocks"))],
			["Discard", () => fireEvent.click(button("Discard"))],
			["Escape", () => fireEvent.keyDown(title(), { key: "Escape" })],
			["browser Back", () => act(() => window.history.back())],
		])("asks in its own dialog before edits are lost: %s", async (_, leave) => {
			await show();
			await edit("A");
			type("Unsaved");
			leave();
			await discardQuestion();
			fireEvent.click(button("Keep editing"));
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			expect(title().value).toBe("Unsaved");
			leave();
			await discardQuestion();
			fireEvent.click(button("Discard changes"));
			await editorGone();
			expect(row("A")?.title).toBe("Block A");
			await hasFocus(() => button("Edit Block A"));
		});

		it.each([true, false])("closes with browser Back (page: %s)", async (lg) => {
			media.lg = lg;
			await show();
			await edit("A");
			act(() => window.history.back());
			await editorGone();
			await hasFocus(() => button("Edit Block A"));
		});

		it("asks before another block takes its place", async () => {
			media.lg = false;
			await show();
			await edit("A");
			type("Unsaved");
			fireEvent.click(behind("Edit Block B"));
			await discardQuestion();
			fireEvent.click(button("Discard changes"));
			await waitFor(() => expect(title().value).toBe("Block B"));
		});

		it("opens a block again during its save on the text being saved", async () => {
			media.lg = false;
			await show();
			const finish = hold(api.update);
			await edit("A");
			type("A saved");
			// For 20 seconds every way out waits for the answer.
			vi.useFakeTimers({ shouldAdvanceTime: true });
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalled());
			fireEvent.click(button("Close"));
			expect(screen.queryByRole("alertdialog")).toBeNull();
			await act(async () => vi.advanceTimersByTime(20_000));
			vi.useRealTimers();
			fireEvent.click(button("Close"));
			await screen.findByRole("alertdialog", { name: "Close this block now?" });
			fireEvent.click(button("Close block"));
			await hasFocus(() => button("Edit Block A"));
			fireEvent.click(button("Edit Block A"));
			await waitFor(() => expect(title().value).toBe("A saved"));
			await finish(new Error("Failed to fetch"));
			// It was not stored after all, so closing has something to lose again.
			fireEvent.click(button("Close"));
			await discardQuestion();
		});

		it("previews the unsaved edit from the sheet without losing it", async () => {
			media.lg = false;
			await show();
			await edit("A");
			type("A draft");
			fireEvent.click(button("Preview"));
			await screen.findByText("previewing A draft, Block B, Block C");
			fireEvent.click(button("Edit"));
			expect(title().value).toBe("A draft");
		});
	});

	describe("deleting", () => {
		it("focuses the next row, then the one before, then the empty page", async () => {
			await show();
			await remove("A");
			await hasFocus(() => button("Edit Block B"));
			await remove("C");
			await hasFocus(() => button("Edit Block B"));
			await remove("B");
			await hasFocus(() => screen.getByRole("heading", { name: "Add your first link" }));
			expect(server.rows).toEqual([]);
		});

		it("gives the focus back to the menu button after Cancel and after a failure", async () => {
			await show();
			fireEvent.click((await askToDelete("A")).getByText("Cancel"));
			await hasFocus(() => button("More actions for Block A"));
			api.remove.mockRejectedValueOnce(new Error("Failed to fetch"));
			await remove("A");
			await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
			fireEvent.click(button("Cancel"));
			await hasFocus(() => button("More actions for Block A"));
			expect(row("A")).toBeTruthy();
		});

		it("says what visitors see, by mode", async () => {
			const { unmount } = await show();
			(await askToDelete("A")).getByText(/^It comes off your page right away\./);
			unmount();
			isStatic();
			await show();
			(await askToDelete("A")).getByText(/^Visitors may still see it until you publish again\./);
			expect(screen.queryByText(/right away/)).toBeNull();
		});

		it("has one Undo for each block, which stays until it is used or the page goes", async () => {
			const { unmount } = await show();
			await remove("A");
			await waitFor(() => expect(toasts()).toEqual(['Deleted "Block A"']));
			await hasFocus(() => button("Edit Block B"));
			await remove("B");
			await waitFor(() => expect(toasts()).toHaveLength(2));
			const shown = toast.success.mock.calls as unknown as Array<
				[string, { id?: string; duration: number; action: { label: string; onClick(): void } }]
			>;
			expect(shown.map(([, options]) => [options.id, options.duration])).toEqual([
				[undefined, Number.POSITIVE_INFINITY],
				[undefined, Number.POSITIVE_INFINITY],
			]);
			act(() => shown[0]![1].action.onClick());
			await screen.findByRole("button", { name: "Edit Block A" });
			expect(row("A")).toMatchObject({ status: "published", position: 0, url: block("A").url });
			unmount();
			// Only the one that was not used is left to close.
			const [used, left] = toast.success.mock.results.map((result) => result.value);
			expect(toast.dismiss.mock.calls.filter(([id]) => id === left)).toHaveLength(1);
			expect(toast.dismiss).not.toHaveBeenCalledWith(used);
		});

		it("brings a hidden block back with its schedule, once", async () => {
			const hidden = {
				isEnabled: false,
				status: "draft",
				scheduledStart: "2031-03-04T10:00:00.000Z" as unknown as Date,
				scheduledEnd: "2031-04-04T10:00:00.000Z" as unknown as Date,
				config: '{"description":"x"}',
			} as const;
			has(block("A"), block("B", hidden), block("C"));
			await show();
			await remove("B");
			await waitFor(() => expect(toasts()).toEqual(['Deleted "Block B"']));
			const undo = toastAction();
			act(() => {
				undo?.onClick();
				undo?.onClick();
			});
			await screen.findByRole("button", { name: "Edit Block B" });
			expect(api.create).toHaveBeenCalledTimes(1);
			expect(api.create.mock.lastCall?.[0]).toMatchObject({ ...hidden, id: "B", position: 1 });
			expect(order()).toBe("ABC");
		});

		it("names the block that Undo could not bring back", async () => {
			await show();
			await remove("B");
			await waitFor(() => expect(toasts()).toHaveLength(1));
			api.create.mockRejectedValueOnce(
				Object.assign(
					new Error(`Page is limited to ${MAX_BLOCKS} blocks. Delete some, then try again.`),
					{ data: { code: "BAD_REQUEST", httpStatus: 400 } },
				),
			);
			act(() => toastAction()?.onClick());
			await waitFor(() =>
				expect(toasts("error")).toEqual([
					`Couldn't bring back "Block B". Your page has ${MAX_BLOCKS} blocks, which is the most it can hold. Delete one, then try again.`,
				]),
			);
			act(() => toastAction("error")?.onClick());
			await screen.findByRole("button", { name: "Edit Block B" });
		});

		it("says it again when a block comes back twice", async () => {
			await show();
			const line = () => screen.getByText("Block A is back in the list.");
			const bringBack = async () => {
				await remove("A");
				await waitFor(() => expect(row("A")).toBeUndefined());
				await pause();
				act(() => toastAction()?.onClick());
				await screen.findByRole("button", { name: "Edit Block A" });
				await waitFor(line);
				await pause();
				return line();
			};
			const first = await bringBack();
			expect(await bringBack()).not.toBe(first);
		});

		it("gives the focus back to a block that was deleted and brought back", async () => {
			await show();
			await remove("B");
			await hasFocus(() => button("Edit Block C"));
			act(() => toastAction()?.onClick());
			await screen.findByRole("button", { name: "Edit Block B" });
			fireEvent.click((await askToDelete("B")).getByText("Cancel"));
			await hasFocus(() => button("More actions for Block B"));
		});

		it.each([true, false])("deletes the open block from its editor (page: %s)", async (lg) => {
			media.lg = lg;
			await show();
			await edit("A");
			fireEvent.click(button("Delete block"));
			const dialog = await screen.findByRole("alertdialog");
			press(within(dialog).getByRole("button", { name: "Delete block" }));
			await editorGone();
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			await hasFocus(() => button("Edit Block B"));
			// The text of the deleted block is kept for 100 ms too.
			await pause(100);
		});

		it("keeps two blocks with the same title apart while one is being deleted", async () => {
			has(block("A", { title: "Same" }), block("B", { title: "Same" }), block("C"));
			await show();
			const ask = async (index: number) => {
				press(screen.getAllByRole("button", { name: "More actions for Same" })[index]!);
				fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
				return within(await screen.findByRole("alertdialog"));
			};
			const finish = hold(api.remove);
			const first = await ask(0);
			// A question with a request running can be closed after 20 seconds.
			vi.useFakeTimers({ shouldAdvanceTime: true });
			press(first.getByText("Delete block"));
			await waitFor(() => expect(api.remove).toHaveBeenCalled());
			act(() => vi.advanceTimersByTime(20_000));
			vi.useRealTimers();
			fireEvent.click(await first.findByText("Close"));
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			const second = await ask(1);
			expect(
				second.getByRole("button", { name: "Delete block" }).getAttribute("aria-busy"),
			).not.toBe("true");
			await finish();
			await waitFor(() => expect(row("A")).toBeUndefined());
			// The first answer leaves the second question alone.
			expect(screen.getByRole("alertdialog")).toBeTruthy();
			fireEvent.click(second.getByText("Cancel"));
			await hasFocus(() => button("More actions for Same"));
		});

		it("offers no Undo when the page was left before the delete was done", async () => {
			const { unmount } = await show();
			const finish = hold(api.remove);
			await remove("A");
			await waitFor(() => expect(api.remove).toHaveBeenCalled());
			unmount();
			await finish();
			await waitFor(() => expect(toasts()).toEqual(['Deleted "Block A"']));
			expect(toastAction()).toBeUndefined();
		});

		it("takes a failed Undo's Try again away with the page", async () => {
			const { unmount } = await show();
			await remove("A");
			await waitFor(() => expect(toasts()).toHaveLength(1));
			api.create.mockRejectedValueOnce(new Error("Failed to fetch"));
			act(() => toastAction()?.onClick());
			await failed();
			const again = toastAction("error");
			const { id } = (toast.error.mock.lastCall as unknown as Shown)[1];
			unmount();
			expect(id).toBeTruthy();
			expect(toast.dismiss).toHaveBeenCalledWith(id);
			await act(async () => again?.onClick());
			await pause();
			expect(api.create).toHaveBeenCalledTimes(1);
		});

		it("offers no Try again when an Undo fails after the page was left", async () => {
			const { unmount } = await show();
			await remove("A");
			await waitFor(() => expect(toasts()).toHaveLength(1));
			const finish = hold(api.create);
			act(() => toastAction()?.onClick());
			await waitFor(() => expect(api.create).toHaveBeenCalled());
			unmount();
			await finish(new Error("Failed to fetch"));
			await waitFor(() => expect(toasts("error")).toEqual([`Couldn't bring back "Block A".`]));
			expect(toastAction("error")).toBeUndefined();
		});

		it("tries a failed Undo again once for each press", async () => {
			await show();
			await remove("A");
			await waitFor(() => expect(toasts()).toHaveLength(1));
			api.create
				.mockRejectedValueOnce(new Error("Failed to fetch"))
				.mockRejectedValueOnce(new Error("Failed to fetch"));
			act(() => toastAction()?.onClick());
			await failed();
			const again = toastAction("error");
			act(() => {
				again?.onClick();
				again?.onClick();
			});
			await waitFor(() => expect(toasts("error")).toHaveLength(2));
			await pause();
			expect(api.create).toHaveBeenCalledTimes(2);
			act(() => toastAction("error")?.onClick());
			await screen.findByRole("button", { name: "Edit Block A" });
		});

		it("tells the Undos of untitled blocks apart", async () => {
			has(block("A", { title: null }), block("B", { title: null }), block("C"));
			await show();
			for (const [site, count] of [
				["a", 1],
				["b", 2],
			] as const) {
				press(screen.getAllByRole("button", { name: "More actions for Link" })[0]!);
				fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
				const dialog = await screen.findByRole("alertdialog", {
					name: `Delete the link to ${site}.example.com?`,
				});
				press(within(dialog).getByText("Delete block"));
				await waitFor(() => expect(toasts()).toHaveLength(count));
				await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			}
			expect(toasts()).toEqual([
				"Deleted the link to a.example.com",
				"Deleted the link to b.example.com",
			]);
			api.create
				.mockRejectedValueOnce(new Error("offline"))
				.mockRejectedValueOnce(new Error("offline"));
			const undos = toast.success.mock.calls as unknown as Shown[];
			act(() => {
				undos[0]![1].action!.onClick();
				undos[1]![1].action!.onClick();
			});
			await waitFor(() =>
				expect(toasts("error")).toEqual([
					"Couldn't bring back the link to a.example.com. Try again.",
					"Couldn't bring back the link to b.example.com. Try again.",
				]),
			);
			act(() => toastAction("error")?.onClick());
			await waitFor(() =>
				expect(statusTexts()).toContain("The link to b.example.com is back in the list."),
			);
		});

		it("says what visitors see now when the block changed under the editor", async () => {
			has(block("A", { status: "draft" }), block("B"));
			await show();
			await edit("A");
			save();
			await editorGone();
			const addToPage = toastAction();
			await edit("A");
			await act(async () => addToPage?.onClick());
			await waitFor(() => expect(row("A")?.status).toBe("published"));
			await screen.findByText("Saving updates your page.");
			fireEvent.click(button("Delete block"));
			await screen.findByText(/^It comes off your page right away\./);
		});
	});

	it("follows the clock", async () => {
		const start = Date.now() + 60_000;
		has(
			block("A", { scheduledStart: new Date(start), scheduledEnd: new Date(start + 60_000) }),
			block("B"),
		);
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await show();
		const at = async (time: number, text: RegExp) => {
			await act(async () => vi.advanceTimersByTime(time - Date.now()));
			expect(screen.getByText(text)).toBeTruthy();
		};
		await at(start - 2_000, /^Starts /);
		await at(start + 1_000, /^Until /);
		await at(start + 58_000, /^Until /);
		await at(start + 61_000, /^Ended /);
	});

	it("offers another try when the blocks don't load, and claims nothing", async () => {
		api.list.mockRejectedValueOnce(new Error("D1 unavailable"));
		await show("Try again");
		expect(screen.getByText("Couldn't load your blocks")).toBeTruthy();
		// The server may have failed: the words fit every cause.
		expect(screen.queryByText(/Check your connection/)).toBeNull();
		expect(screen.queryByRole("button", { name: "Add block" })).toBeNull();
		fireEvent.click(button("Try again"));
		await screen.findByRole("button", { name: "Edit Block A" });
	});
});
