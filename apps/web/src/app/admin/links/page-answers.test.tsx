import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Block } from "@/components/admin/builder/builder-constants";
import {
	api,
	askToDelete,
	behind,
	block,
	button,
	codeError,
	discardQuestion,
	drag,
	edit,
	editorGone,
	failed,
	has,
	hasFocus,
	hold,
	isOn,
	media,
	menu,
	order,
	pause,
	press,
	readAgain,
	remove,
	resize,
	row,
	save,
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

// The other half of page.test.tsx: one file for both holds up the whole run.

describe("Page → Blocks", { timeout: 60_000 }, () => {
	describe("answers that come late", () => {
		const ready = (id: string) => block(id, { status: "draft" });

		it("keeps a hide on screen when the list is read during it", async () => {
			const { client } = await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(isOn("A")).toBe(false));
			await readAgain(client);
			expect(isOn("A")).toBe(false);
			await finish();
			await pause();
			expect(isOn("A")).toBe(false);
			expect(row("A")?.isEnabled).toBe(false);
		});

		it("sends the order the person sees after a read during a move", async () => {
			const { client } = await show();
			const finish = hold(api.reorder);
			await menu("A", "Move down");
			await readAgain(client);
			expect(shown()).toBe("BAC");
			await menu("C", "Move to top");
			expect(shown()).toBe("CBA");
			await finish();
			await waitFor(() => expect(order()).toBe("CBA"));
			await pause();
			expect(shown()).toBe("CBA");
		});

		it("puts a block from another tab where the server has it during a move", async () => {
			const { client } = await show();
			const finish = hold(api.reorder);
			await menu("A", "Move to bottom");
			server.rows = [...server.rows, block("D", { position: 3 })];
			await readAgain(client);
			expect(shown()).toBe("BCDA");
			await finish();
			await pause();
			expect(shown()).toBe(order());
		});

		it("keeps another tab's move when a read comes while a move waits", async () => {
			has(block("A"), block("B"), block("C"), block("D"));
			const { client } = await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("D"));
			await menu("A", "Move down");
			const [a, b, c, d] = server.rows;
			has(a!, b!, d!, c!);
			await readAgain(client);
			expect(shown()).toBe("BADC");
			await finish();
			await waitFor(() => expect(order()).toBe("BADC"));
			expect(api.reorder.mock.lastCall?.[0]).toEqual([
				{ id: "B", position: 0, from: 1 },
				{ id: "A", position: 1, from: 0 },
			]);
		});

		it("keeps another tab's move that this tab never read, after a delete left a gap", async () => {
			server.rows = ["B", "C", "D", "E"].map((id, index) => block(id, { position: index + 1 }));
			await show();
			const [b, c, d, e] = server.rows;
			server.rows = [b!, c!, { ...e!, position: 3 }, { ...d!, position: 4 }];
			await menu("B", "Move down");
			await waitFor(() => expect(order()).toBe("CBED"));
			expect(api.reorder.mock.lastCall?.[0]).toEqual([
				{ id: "C", position: 1, from: 2 },
				{ id: "B", position: 2, from: 1 },
			]);
			await waitFor(() => expect(shown()).toBe("CBED"));
		});

		it("takes a move back when another tab moved a block that it passes", async () => {
			has(block("A"), block("B"), block("C"), block("D"));
			await show();
			const [a, b, c, d] = server.rows;
			has(a!, b!, d!, c!);
			await menu("A", "Move to bottom");
			await failed();
			await waitFor(() => expect(shown()).toBe("ABDC"));
			expect(order()).toBe("ABDC");
		});

		it("gives blocks that share a place their own when one is moved", async () => {
			server.rows = [block("A"), block("B"), block("C", { position: 1 })];
			await show();
			await menu("A", "Move down");
			await waitFor(() => expect(order()).toBe("BAC"));
			expect(server.rows.map((r) => r.position)).toEqual([0, 1, 2]);
		});

		it("keeps the last row last when the others changed places", async () => {
			const { client } = await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("C"));
			await menu("A", "Move to bottom");
			const [a, b, c] = server.rows;
			has(a!, c!, b!);
			await readAgain(client);
			await finish();
			await waitFor(() => expect(order()).toBe("CBA"));
			expect(shown()).toBe("CBA");
		});

		it("sends both moves again when the first of two fails", async () => {
			await show();
			const finish = hold(api.reorder);
			await menu("A", "Move down");
			await menu("C", "Move to top");
			await finish(new Error("Failed to fetch"));
			await waitFor(() => expect(order()).toBe("CBA"));
			await waitFor(() => expect(statusTexts()).toContain("Block C moved to position 1 of 3."));
			expect(shown()).toBe("CBA");
			expect(toasts("error")).toEqual([]);
		});

		it("starts the second move from the new list when the first is refused", async () => {
			has(block("A"), block("B"), block("C"), block("D"));
			await show();
			const finish = hold(api.reorder);
			await menu("A", "Move down");
			await menu("A", "Move down");
			const [a, b, c, d] = server.rows;
			has(a!, b!, d!, c!);
			await finish(codeError("CONFLICT"));
			await waitFor(() => expect(order()).toBe("BDCA"));
			await pause();
			expect(shown()).toBe("BDCA");
			expect(toasts("error")).toEqual([]);
		});

		it("takes both moves back, with one message, when both fail", async () => {
			await show();
			const finish = hold(api.reorder);
			await menu("A", "Move down");
			await menu("C", "Move to top");
			api.reorder.mockRejectedValueOnce(new Error("Failed to fetch"));
			await finish(new Error("Failed to fetch"));
			await failed();
			await waitFor(() => expect(shown()).toBe("ABC"));
			await pause();
			expect(toasts("error")).toHaveLength(1);
		});

		it("says that a moved block is gone, and sends nothing", async () => {
			const { client } = await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("C"));
			await menu("A", "Move down");
			server.rows = server.rows.filter((r) => r.id !== "A");
			await readAgain(client);
			await finish();
			await waitFor(() => expect(statusTexts()).toContain("Block A is no longer in the list."));
			expect(api.reorder).not.toHaveBeenCalled();
			expect(statusTexts().join()).not.toMatch(/position/);
		});

		it("does not undo another tab's move of a row whose own move is stored", async () => {
			has(block("A"), block("B"), block("C"), block("D"));
			const { client } = await show();
			const finishMove = hold(api.reorder);
			await menu("A", "Move down");
			await waitFor(() => expect(api.reorder).toHaveBeenCalled());
			const finishHide = hold(api.toggle);
			fireEvent.click(toggle("D"));
			await menu("C", "Move to bottom");
			await finishMove();
			await waitFor(() => expect(api.toggle).toHaveBeenCalled());
			expect(order()).toBe("BACD");
			expect(shown()).toBe("BADC");
			has(row("A")!, row("B")!, row("C")!, row("D")!);
			await readAgain(client);
			expect(shown()).toBe("ABDC");
			await finishHide();
			await waitFor(() => expect(statusTexts()).toContain("Block C moved to position 4 of 4."));
			expect(order()).toBe("ABDC");
		});

		it("still says where a block moved when another one is dragged meanwhile", async () => {
			await show();
			const finish = hold(api.reorder);
			await menu("A", "Move down");
			await waitFor(() => expect(api.reorder).toHaveBeenCalled());
			act(() => drag.end({ active: { id: "C" }, over: { id: "B" } }));
			expect(shown()).toBe("CBA");
			await finish();
			await waitFor(() => expect(order()).toBe("CBA"));
			await waitFor(() => expect(statusTexts()).toContain("Block A moved to position 3 of 3."));
		});

		it("waits with a place that a later drag still changes", async () => {
			await show();
			const first = hold(api.reorder);
			await menu("A", "Move down");
			await waitFor(() => expect(api.reorder).toHaveBeenCalled());
			act(() => drag.end({ active: { id: "C" }, over: { id: "B" } }));
			const second = hold(api.reorder);
			await first();
			await waitFor(() => expect(api.reorder).toHaveBeenCalledTimes(2));
			await pause();
			expect(statusTexts().join()).not.toMatch(/position/);
			await second();
			await waitFor(() => expect(statusTexts()).toContain("Block A moved to position 3 of 3."));
		});

		it.each(["drag", "menu"])("says where a moved block is when a later %s fails", async (how) => {
			await show();
			const first = hold(api.reorder);
			await menu("A", "Move down");
			await waitFor(() => expect(api.reorder).toHaveBeenCalled());
			if (how === "drag") act(() => drag.end({ active: { id: "C" }, over: { id: "B" } }));
			else await menu("C", "Move to top");
			const second = hold(api.reorder);
			await first();
			await waitFor(() => expect(api.reorder).toHaveBeenCalledTimes(2));
			await second(new Error("Failed to fetch"));
			await waitFor(() => expect(statusTexts()).toContain("Block A is at position 2 of 3."));
			expect(shown()).toBe("BAC");
			expect(toasts("error")).toEqual(["Couldn't save the new order. Try again."]);
		});

		it("gives no place when the order changed somewhere else", async () => {
			await show();
			const first = hold(api.reorder);
			await menu("A", "Move down");
			await waitFor(() => expect(api.reorder).toHaveBeenCalled());
			act(() => drag.end({ active: { id: "C" }, over: { id: "B" } }));
			const second = hold(api.reorder);
			await first();
			await waitFor(() => expect(api.reorder).toHaveBeenCalledTimes(2));
			await second(codeError("CONFLICT"));
			await failed();
			await pause();
			expect(statusTexts().join()).not.toMatch(/position/);
		});

		it("says a move with the title the block has by then", async () => {
			await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("C"));
			await menu("A", "Move down");
			await edit("A");
			type("New");
			save();
			await editorGone();
			await finish();
			await waitFor(() => expect(statusTexts()).toContain("New moved to position 2 of 3."));
		});

		/** The server stores the next request at once. Its answer waits. */
		const holdAnswer = (mock = api.update) => {
			const answer = mock.getMockImplementation() as (input: unknown) => Promise<object>;
			let arrive = () => {};
			mock.mockImplementationOnce(async (input: unknown) => {
				const stored = await answer(input);
				await new Promise<void>((done) => {
					arrive = done;
				});
				return stored;
			});
			return () => act(async () => arrive());
		};

		it("keeps a hide that was stored while the block was being saved", async () => {
			await show();
			const finishHide = hold(api.toggle);
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(api.toggle).toHaveBeenCalled());
			const answerSave = holdAnswer();
			await edit("A");
			type("New");
			save();
			await waitFor(() => expect(row("A")?.title).toBe("New"));
			await finishHide();
			await pause();
			// No read after the answer can put it right.
			api.list.mockRejectedValue(new Error("Failed to fetch"));
			await answerSave();
			await editorGone();
			expect(row("A")).toMatchObject({ title: "New", isEnabled: false });
			const switchNow = screen.getByRole("switch", { name: "Show New on page" });
			expect(switchNow.getAttribute("aria-checked")).toBe("false");
			expect(toasts().at(-1)).toMatch(/hidden/i);
		});

		it("keeps the last of two presses that were stored while the block was being saved", async () => {
			await show();
			const answerHide = holdAnswer(api.toggle);
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(row("A")?.isEnabled).toBe(false));
			fireEvent.click(toggle("A"));
			// The server saves the hidden block. The list doesn't know yet that it was hidden.
			const answerSave = holdAnswer();
			await edit("A");
			type("New");
			save();
			await waitFor(() => expect(row("A")?.title).toBe("New"));
			await answerHide();
			await waitFor(() => expect(row("A")?.isEnabled).toBe(true));
			await pause();
			api.list.mockRejectedValue(new Error("Failed to fetch"));
			await answerSave();
			await editorGone();
			const switchNow = screen.getByRole("switch", { name: "Show New on page" });
			expect(switchNow.getAttribute("aria-checked")).toBe("true");
			expect(toasts().at(-1)).toBe("Changes saved. Your page is updated.");
		});

		it.each<[string, Partial<Block>, Partial<Block>, string]>([
			["went to the page", { status: "draft" }, { status: "published" }, "Your page is updated."],
			["was hidden", {}, { isEnabled: false }, "This block is still hidden."],
		])("says what a save did to a block that %s somewhere else", async (_, before, since, text) => {
			has(block("A", before), block("B"));
			await show();
			server.rows = server.rows.map((r) => (r.id === "A" ? { ...r, ...since } : r));
			await edit("A");
			type("New");
			// The list has it from the answer, not from a read.
			api.list.mockRejectedValue(new Error("Failed to fetch"));
			save();
			await editorGone();
			expect(toasts()).toEqual([`Changes saved. ${text}`]);
			expect(toastAction()).toBeUndefined();
			const switchNow = screen.getByRole("switch", { name: "Show New on page" });
			expect(switchNow.getAttribute("aria-checked")).toBe(String(row("A")?.isEnabled));
			expect(screen.queryByRole("button", { name: /^Drafts/ })).toBeNull();
		});

		it("remembers a waiting save while another block is saved", async () => {
			await show();
			const finish = hold(api.update);
			await edit("A");
			type("One");
			vi.useFakeTimers({ shouldAdvanceTime: true });
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalled());
			await act(async () => vi.advanceTimersByTime(20_000));
			vi.useRealTimers();
			fireEvent.click(button("Back to blocks"));
			await screen.findByRole("alertdialog", { name: "Close this block now?" });
			fireEvent.click(button("Close block"));
			await editorGone();
			await edit("B");
			type("Other");
			save();
			await editorGone();
			expect(row("B")?.title).toBe("Other");
			fireEvent.click(button("Edit Block A"));
			await waitFor(() => expect(title().value).toBe("One"));
			// Still on its way, so it can't be sent a second time.
			expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
			await finish();
			await screen.findByRole("button", { name: "Save changes" });
			expect(title().value).toBe("One");
			expect(row("A")?.title).toBe("One");
		});

		it("keeps what a read already knows about a block that was just added", async () => {
			const { client } = await show();
			const answer = api.create.getMockImplementation() as (input: unknown) => Promise<object>;
			let arrive = () => {};
			api.create.mockImplementationOnce(async (input: unknown) => {
				const created = await answer(input);
				await new Promise<void>((done) => {
					arrive = done;
				});
				return created;
			});
			await menu("A", "Duplicate");
			await waitFor(() => expect(server.rows).toHaveLength(4));
			// Another tab gives it a title before the answer is here.
			server.rows = server.rows.map((r) =>
				r.title === "Block A copy" ? { ...r, title: "Newer" } : r,
			);
			await readAgain(client);
			api.list.mockRejectedValue(new Error("Failed to fetch"));
			await act(async () => arrive());
			await waitFor(() => expect(toasts()).toEqual(["Copy added as a draft"]));
			expect(button("Edit Newer")).toBeTruthy();
			expect(screen.getAllByRole("button", { name: /^Edit / })).toHaveLength(4);
		});

		it("reads the list once after adding", async () => {
			has(ready("A"), block("B"));
			await show();
			const reads = api.list.mock.calls.length;
			press(button("Add 1 draft to page"));
			await waitFor(() => expect(toasts()).toEqual(["1 block added to your page"]));
			await pause(200);
			expect(api.list.mock.calls.length - reads).toBe(1);
		});

		it("waits with a duplicate until the order is stored", async () => {
			await show();
			const finish = hold(api.reorder);
			await menu("A", "Move to bottom");
			await menu("B", "Duplicate");
			await pause();
			expect(api.create).not.toHaveBeenCalled();
			await finish();
			await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
			expect(api.create.mock.lastCall?.[0]).toMatchObject({ position: 1 });
			await waitFor(() =>
				expect(server.rows.map((r) => r.title)).toEqual([
					"Block B",
					"Block B copy",
					"Block C",
					"Block A",
				]),
			);
			expect(toasts("error")).toEqual([]);
		});

		it("stores the last press last, also after leaving the page and coming back", async () => {
			const { comeBack } = await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(isOn("A")).toBe(false));
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(isOn("A")).toBe(true));
			await comeBack();
			fireEvent.click(toggle("A"));
			await pause();
			expect(api.toggle).toHaveBeenCalledTimes(1);
			await finish();
			await waitFor(() => expect(api.toggle).toHaveBeenCalledTimes(3));
			await pause();
			expect(row("A")?.isEnabled).toBe(false);
			expect(isOn("A")).toBe(false);
		});

		it("gives up a hide and a move that wait 30 seconds behind a duplicate", async () => {
			await show();
			const finish = hold(api.create);
			await menu("A", "Duplicate");
			await waitFor(() => expect(api.create).toHaveBeenCalled());
			vi.useFakeTimers({ shouldAdvanceTime: true });
			fireEvent.click(toggle("B"));
			await menu("C", "Move to top");
			expect([isOn("B"), shown()]).toEqual([false, "CAB"]);
			await act(async () => vi.advanceTimersByTime(30_000));
			expect([isOn("B"), shown()]).toEqual([true, "ABC"]);
			expect(toasts("error")).toEqual([
				"Couldn't hide the block. Try again.",
				"Couldn't save the new order. Try again.",
			]);
			vi.useRealTimers();
			await finish();
			await pause();
			expect([api.toggle.mock.calls, api.reorder.mock.calls]).toEqual([[], []]);
			// The list takes new presses again.
			fireEvent.click(toggle("B"));
			await menu("C", "Move to top");
			await waitFor(() => expect(row("B")?.isEnabled).toBe(false));
			await waitFor(() => expect(order().startsWith("C")).toBe(true));
		});

		const otherTabNames = (id: string) => {
			server.rows = server.rows.map((r) => (r.id === id ? { ...r, title: "Other tab" } : r));
		};
		const footer = () => document.querySelector("[data-save-surface]")?.textContent;

		it("gives up the read after a conflict when it has no answer for 30 seconds", async () => {
			await show();
			await edit("A");
			otherTabNames("A");
			type("Mine");
			const reads = api.list.mock.calls.length;
			const finish = hold(api.list);
			vi.useFakeTimers({ shouldAdvanceTime: true });
			save();
			await waitFor(() => expect(api.list).toHaveBeenCalledTimes(reads + 1));
			await act(async () => vi.advanceTimersByTime(30_000));
			vi.useRealTimers();
			await waitFor(() => expect(footer()).toContain("Try again"));
			expect(title().value).toBe("Mine");
			fireEvent.click(button("Try again"));
			await screen.findByRole("alertdialog", { name: "This block changed somewhere else" });
			await finish();
		});

		it("gives up a conflict that waits 30 seconds behind a duplicate", async () => {
			await show();
			const finish = hold(api.create);
			await menu("B", "Duplicate");
			await edit("A");
			otherTabNames("A");
			type("Mine");
			vi.useFakeTimers({ shouldAdvanceTime: true });
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalled());
			await act(async () => vi.advanceTimersByTime(30_000));
			vi.useRealTimers();
			await waitFor(() => expect(footer()).toContain("Try again"));
			await finish();
			await waitFor(() => expect(document.querySelectorAll("li[data-block-id]")).toHaveLength(4));
		});

		it("gives up a conflict whose turn comes late, before the timer that ends it", async () => {
			await show();
			const finish = hold(api.create);
			await menu("B", "Duplicate");
			await edit("A");
			otherTabNames("A");
			type("Mine");
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalled());
			await pause();
			// The clock is past the deadline. The timers are not: a hidden tab runs them late.
			const late = Date.now() + 31_000;
			const clock = vi.spyOn(Date, "now").mockImplementation(() => late);
			try {
				await finish();
				await pause();
			} finally {
				clock.mockRestore();
			}
			await waitFor(() => expect(footer()).toContain("Try again"));
			expect(title().value).toBe("Mine");
		});

		it("sends a duplicate that waits behind a read without an answer", async () => {
			has(ready("A"), block("B"));
			await show();
			const reads = api.list.mock.calls.length;
			const finish = hold(api.list);
			vi.useFakeTimers({ shouldAdvanceTime: true });
			press(button("Add 1 draft to page"));
			await waitFor(() => expect(api.list).toHaveBeenCalledTimes(reads + 1));
			await menu("B", "Duplicate");
			expect(api.create).not.toHaveBeenCalled();
			await act(async () => vi.advanceTimersByTime(30_000));
			vi.useRealTimers();
			await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
			await finish();
		});

		it("keeps the last of three presses when the first fails", async () => {
			await show();
			const finish = hold(api.toggle);
			for (const on of [false, true, false]) {
				fireEvent.click(toggle("A"));
				await waitFor(() => expect(isOn("A")).toBe(on));
			}
			const finishLast = hold(api.toggle);
			await finish(new Error("Failed to fetch"));
			await pause();
			expect(isOn("A")).toBe(false);
			await finishLast();
			await pause();
			expect(isOn("A")).toBe(false);
			expect(row("A")?.isEnabled).toBe(false);
			expect(toasts("error")).toEqual([]);
		});

		/** The options of the failures on screen, and the ones that were ended. */
		const failedIds = () =>
			toast.error.mock.calls.map(([, options]) => (options as { id?: string }).id);
		const wasEnded = (id: string) => toast.dismiss.mock.calls.some(([ended]) => ended === id);
		const addDivider = async () => {
			// The add before this one opens its block when its answer is drawn. Wait for that.
			await waitFor(() => expect(screen.queryAllByRole("button", { busy: true })).toHaveLength(0));
			const back = screen.queryByRole("button", { name: "Back to blocks" });
			if (back) press(back);
			await editorGone();
			press(button("Add block"));
			press(button("Divider"));
		};

		it("ends the message of a failed hide once the hide works", async () => {
			await show();
			for (const failures of [1, 2]) {
				api.toggle.mockRejectedValueOnce(new Error("Failed to fetch"));
				fireEvent.click(toggle("A"));
				await waitFor(() => expect(failedIds()).toHaveLength(failures));
				await waitFor(() => expect(isOn("A")).toBe(true));
			}
			expect(failedIds()).toEqual(["failed:switch:A", "failed:switch:A"]);
			expect(wasEnded("failed:switch:A")).toBe(false);
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(wasEnded("failed:switch:A")).toBe(true));
			expect(row("A")?.isEnabled).toBe(false);
		});

		it("ends the message of a failed move once a move works", async () => {
			await show();
			api.reorder.mockRejectedValueOnce(new Error("Failed to fetch"));
			await menu("A", "Move down");
			await waitFor(() => expect(failedIds()).toEqual(["failed:order"]));
			expect(wasEnded("failed:order")).toBe(false);
			await menu("A", "Move down");
			await waitFor(() => expect(wasEnded("failed:order")).toBe(true));
			expect(order()).toBe("BAC");
		});

		it("ends the message of a failed duplicate once it works, and of a block that is deleted", async () => {
			await show();
			for (const id of ["A", "B"]) {
				api.create.mockRejectedValueOnce(new Error("Failed to fetch"));
				await menu(id, "Duplicate");
				await waitFor(() => expect(failedIds()).toContain(`failed:copy:${id}`));
			}
			await menu("A", "Duplicate");
			await waitFor(() => expect(wasEnded("failed:copy:A")).toBe(true));
			expect(wasEnded("failed:copy:B")).toBe(false);
			await remove("B");
			await waitFor(() => expect(wasEnded("failed:copy:B")).toBe(true));
		});

		it("ends the message of a failed Add to page once the server answers", async () => {
			has(ready("A"), block("B"));
			await show();
			api.publishAll.mockRejectedValueOnce(new Error("Failed to fetch"));
			press(button("Add 1 draft to page"));
			await waitFor(() => expect(failedIds()).toEqual(["failed:publish"]));
			// The first try did arrive after all, so this one finds nothing to add.
			api.publishAll.mockResolvedValueOnce({ published: 0, skipped: 0 });
			await waitFor(() => expect(button("Add 1 draft to page")).toBeTruthy());
			press(button("Add 1 draft to page"));
			await waitFor(() => expect(wasEnded("failed:publish")).toBe(true));
		});

		it("keeps the message of a failed Add to page when another one that waited works", async () => {
			has(ready("A"), ready("B"), block("C"));
			await show();
			const finish = hold(api.publishAll);
			await menu("A", "Add to page");
			await menu("B", "Add to page");
			await finish(new Error("Failed to fetch"));
			await waitFor(() => expect(toasts()).toContain("1 block added to your page"));
			expect(failedIds()).toEqual(["failed:publish"]);
			expect(wasEnded("failed:publish")).toBe(false);
			expect([row("A")?.status, row("B")?.status]).toEqual(["draft", "published"]);
			// The next press comes after the message, so its answer ends it.
			await menu("A", "Add to page");
			await waitFor(() => expect(wasEnded("failed:publish")).toBe(true));
		});

		it.each<[string, string, ReturnType<typeof vi.fn>, () => Promise<void>, () => Promise<void>]>([
			[
				"Add to page",
				"failed:publish",
				api.publishAll,
				() => menu("A", "Add to page"),
				() => menu("B", "Add to page"),
			],
			[
				"move",
				"failed:order",
				api.reorder,
				() => menu("A", "Move down"),
				() => menu("C", "Move up"),
			],
			["add", "failed:add", api.create, addDivider, addDivider],
		])(
			"keeps the message of a failed %s when the page was left and opened again before the next one",
			async (_, id, request, first, second) => {
				has(ready("A"), ready("B"), block("C"));
				const { comeBack } = await show();
				const finish = hold(request);
				await first();
				await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
				await comeBack();
				await second();
				await finish(new Error("Failed to fetch"));
				await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
				await pause();
				expect(failedIds()).toEqual([id]);
				expect(wasEnded(id)).toBe(false);
				// The next press comes after the message, so its answer ends it.
				await first();
				await waitFor(() => expect(wasEnded(id)).toBe(true));
			},
		);

		it("takes a copy back with Undo", async () => {
			await show();
			await menu("A", "Duplicate");
			await waitFor(() => expect(toasts()).toEqual(["Copy added as a draft"]));
			const id = api.create.mock.lastCall?.[0].id;
			const undo = toastAction();
			expect(undo?.label).toBe("Undo");
			await act(async () => undo?.onClick());
			await waitFor(() => expect(shown()).toBe("ABC"));
			expect(api.remove.mock.calls.map(([input]) => input)).toEqual([{ id }]);
			expect(screen.queryByRole("alertdialog")).toBeNull();
			await hasFocus(() => button("Edit Block B"));
		});

		it("goes back to the server's value when the last press fails and nothing can be read", async () => {
			await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(isOn("A")).toBe(false));
			fireEvent.click(toggle("A"));
			await waitFor(() => expect(isOn("A")).toBe(true));
			api.list.mockRejectedValue(new Error("Failed to fetch"));
			api.toggle.mockRejectedValueOnce(new Error("Failed to fetch"));
			await finish();
			await pause();
			// The hide was stored, the show was not.
			expect(row("A")?.isEnabled).toBe(false);
			expect(isOn("A")).toBe(false);
			expect(toasts("error")).toHaveLength(1);
		});

		it("takes a drafted row off the strip while a hide waits", async () => {
			has(ready("A"), block("B"));
			await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("B"));
			press(button("Add 1 draft to page"));
			await pause();
			// One write at a time, so the result and the strip come from the same list.
			expect(toasts()).toEqual([]);
			await finish();
			await waitFor(() => expect(toasts()).toEqual(["1 block added to your page"]));
			expect(screen.queryByRole("button", { name: /^Add \d/ })).toBeNull();
		});

		it("does not shift the list twice when a read already has the copy", async () => {
			const { client } = await show();
			const answer = api.create.getMockImplementation() as (input: unknown) => Promise<object>;
			let arrive = () => {};
			api.create.mockImplementationOnce(async (input: unknown) => {
				const created = await answer(input);
				await new Promise<void>((done) => {
					arrive = done;
				});
				return created;
			});
			await menu("A", "Duplicate");
			await waitFor(() => expect(server.rows).toHaveLength(4));
			await readAgain(client);
			// No read after the answer can put it right.
			api.list.mockRejectedValue(new Error("Failed to fetch"));
			await act(async () => arrive());
			await pause();
			await menu("B", "Duplicate");
			await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
			expect(api.create.mock.lastCall?.[0].position).toBe(3);
		});

		it("leaves an editor alone that was opened during a slow add", async () => {
			await show();
			press(button("Add block"));
			const finish = hold(api.create);
			press(button("Divider"));
			await edit("B");
			type("Mine");
			await finish();
			await waitFor(() => expect(toasts()).toEqual(["Divider added as a draft"]));
			await pause();
			expect(screen.queryByRole("alertdialog")).toBeNull();
			expect(title().value).toBe("Mine");
			fireEvent.click(button("Discard"));
			await discardQuestion();
			fireEvent.click(button("Discard changes"));
			await editorGone();
			expect(button("Edit Divider")).toBeTruthy();
		});

		it("does not open the new block after the picker was closed", async () => {
			await show();
			press(button("Add block"));
			const finish = hold(api.create);
			press(button("Divider"));
			press(button("Close"));
			await finish();
			await screen.findByRole("button", { name: "Edit Divider" });
			await pause();
			expect(screen.queryByRole("heading", { name: "Edit divider" })).toBeNull();
			expect(document.activeElement).toBe(button("Add block"));
		});

		describe("during a slow add", () => {
			const startAdding = async () => {
				await show();
				press(button("Add block"));
				const finish = hold(api.create);
				press(button("Divider"));
				return async () => {
					await finish();
					await waitFor(() => expect(toasts()).toEqual(["Divider added as a draft"]));
					await pause(200);
				};
			};
			const newEditor = () => screen.queryByRole("heading", { name: "Edit divider", hidden: true });

			it("opens nothing behind a question that was asked meanwhile", async () => {
				const finish = await startAdding();
				const question = await askToDelete("C");
				await finish();
				expect(newEditor()).toBeNull();
				press(question.getByText("Cancel"));
				await hasFocus(() => button("More actions for Block C"));
				expect(button("Edit Divider")).toBeTruthy();
			});

			it("stays on a row that got the focus meanwhile", async () => {
				const finish = await startAdding();
				button("Edit Block C").focus();
				await finish();
				expect(newEditor()).toBeNull();
				expect(document.activeElement).toBe(button("Edit Block C"));
				expect(button("Edit Divider")).toBeTruthy();
			});

			// In Safari a pressed button gets no focus, so only the press itself tells.
			it.each([
				["a switch", () => fireEvent.click(toggle("C"))],
				["a filter", () => fireEvent.click(button(/^Hidden/))],
			])("opens nothing after %s was pressed meanwhile", async (_, pressIt) => {
				has(block("A", { isEnabled: false }), block("B"), block("C"));
				const finish = await startAdding();
				pressIt();
				(document.activeElement as HTMLElement).blur();
				await finish();
				expect(newEditor()).toBeNull();
			});

			it.each([
				["nothing", () => (document.activeElement as HTMLElement).blur()],
				[
					"the page around it",
					() => {
						const main = screen.getByRole("main");
						main.tabIndex = -1;
						main.focus();
						expect(document.activeElement).toBe(main);
					},
				],
				["the paste field", () => screen.getByLabelText("Paste a link").focus()],
				["the picker's title", () => screen.getByRole("heading", { name: "Add a block" }).focus()],
			])("opens the new block when %s has the focus", async (_, moveFocus) => {
				const finish = await startAdding();
				moveFocus();
				await finish();
				expect(newEditor()).toBeTruthy();
			});

			it.each([
				["the title", () => screen.getByRole("heading", { name: "Add a block" })],
				["the sheet itself", () => screen.getByRole("dialog", { name: "Add a block" })],
			])("opens the new block on a phone when %s has the focus", async (_, target) => {
				Object.assign(media, { lg: false, coarse: true });
				await show();
				press(button("Add block"));
				await hasFocus(() => screen.getByRole("heading", { name: "Add a block" }));
				const finish = hold(api.create);
				// A tap gives a button no focus in Safari.
				fireEvent.click(button("Divider"));
				target().focus();
				expect(document.activeElement).toBe(target());
				await finish();
				await screen.findByRole("heading", { name: "Edit divider" });
			});

			it("keeps the new block last when a row is moved meanwhile", async () => {
				const finish = await startAdding();
				await menu("C", "Move to top");
				expect(shown()).toBe("CAB");
				await finish();
				await waitFor(() => expect(api.reorder).toHaveBeenCalledTimes(1));
				await pause();
				expect(server.rows.map((r) => r.title || r.type)).toEqual([
					"Block C",
					"Block A",
					"Block B",
					"divider",
				]);
				expect(shown()).toBe(order());
			});
		});

		it("adds once when the picker is closed and opened again", async () => {
			await show();
			press(button("Add block"));
			const finish = hold(api.create);
			press(button("Divider"));
			press(button("Close"));
			press(button("Add block"));
			const again = button("Divider");
			press(again);
			await pause();
			expect(api.create).toHaveBeenCalledTimes(1);
			expect(again.getAttribute("aria-busy")).toBe("true");
			await finish();
			await waitFor(() => expect(button("Divider").getAttribute("aria-busy")).toBeNull());
		});

		it("keeps the next block open when the sheet before it finishes closing", async () => {
			media.lg = false;
			await show();
			await edit("A");
			fireEvent.click(button("Close"));
			await pause(30);
			fireEvent.click(behind("Edit Block B"));
			await pause(400);
			expect(title().value).toBe("Block B");
		});

		it("stands on the stored block after a save during which more was typed", async () => {
			await show();
			const answer = api.update.getMockImplementation() as (input: unknown) => Promise<object>;
			api.update.mockImplementation((input: { title: string }) =>
				answer({ ...input, title: input.title.replace(/<[^>]*>/g, "") }),
			);
			const finish = hold(api.update);
			await edit("A");
			server.rows = server.rows.map((r) =>
				r.id === "A" ? { ...r, url: "https://other.example" } : r,
			);
			type("<b>One</b>");
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalled());
			type("<b>One</b> two");
			await finish();
			await waitFor(() =>
				expect(screen.getByLabelText<HTMLInputElement>("Address").value).toBe(
					"https://other.example",
				),
			);
			expect(title().value).toBe("<b>One</b> two");
			save();
			await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
			expect(api.update.mock.lastCall?.[0].base).toEqual({ title: "One" });
			await editorGone();
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});

		it("brings back what was deleted, not what this tab last saw", async () => {
			await show();
			const question = await askToDelete("A");
			server.rows = server.rows.map((r) =>
				r.id === "A" ? { ...r, isEnabled: false, url: "https://new.example" } : r,
			);
			press(question.getByText("Delete block"));
			await waitFor(() => expect(toasts()).toEqual(['Deleted "Block A"']));
			act(() => toastAction()?.onClick());
			await waitFor(() => expect(row("A")).toBeTruthy());
			expect(row("A")).toMatchObject({ isEnabled: false, url: "https://new.example" });
		});

		it("offers no Undo for a block that was gone", async () => {
			await show();
			const question = await askToDelete("A");
			server.rows = server.rows.filter((r) => r.id !== "A");
			press(question.getByText("Delete block"));
			await waitFor(() => expect(toasts("info")).toEqual(["This block was already deleted."]));
			expect(toasts()).toEqual([]);
			await hasFocus(() => button("Edit Block B"));
		});

		it("sends a block to the page once", async () => {
			has(ready("A"), ready("B"), block("C"));
			await show();
			const finish = hold(api.publishAll);
			await menu("A", "Add to page");
			await waitFor(() => expect(button("Add 1 draft to page")).toBeTruthy());
			press(button("More actions for Block A"));
			const item = await screen.findByRole("menuitem", { name: /^Add to page/ });
			expect(item.getAttribute("aria-disabled")).toBe("true");
			expect(item.textContent).toBe("Add to pageAdding…");
			fireEvent.keyDown(item, { key: "Escape" });
			await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
			await finish();
			await waitFor(() => expect(toasts()).toEqual(["1 block added to your page"]));
			expect(api.publishAll).toHaveBeenCalledTimes(1);
		});

		it("makes one copy at a time", async () => {
			await show();
			const finish = hold(api.create);
			await menu("A", "Duplicate");
			press(button("More actions for Block A"));
			const item = await screen.findByRole("menuitem", { name: /^Duplicate/ });
			expect(item.getAttribute("aria-disabled")).toBe("true");
			expect(item.textContent).toBe("DuplicateAdding…");
			fireEvent.click(item);
			fireEvent.keyDown(item, { key: "Escape" });
			await finish();
			await screen.findByRole("button", { name: "Edit Block A copy" });
			expect(api.create).toHaveBeenCalledTimes(1);
		});

		it("says only what is known when the list can't be read after adding", async () => {
			has(ready("A"), block("B", { status: "draft", isEnabled: false }), block("C"));
			await show();
			api.list.mockRejectedValue(new Error("Failed to fetch"));
			api.publishAll.mockResolvedValueOnce({ published: 1, skipped: 0 });
			press(button("Add 2 drafts to page"));
			await waitFor(() => expect(toasts()).toEqual(["1 block added"]));
		});

		it.each([
			["the added one is hidden", true, "1 block added"],
			["both can show", false, "1 block added to your page"],
		])(
			"says only what is known when another tab added one first: %s",
			async (_, isHidden, text) => {
				has(ready("A"), block("B", { status: "draft", isEnabled: !isHidden }), block("C"));
				await show();
				server.rows = server.rows.map((r) => (r.id === "A" ? { ...r, status: "published" } : r));
				press(button("Add 2 drafts to page"));
				await waitFor(() => expect(toasts()).toEqual([text]));
			},
		);

		it("leaves the focus where it was moved during a slow add", async () => {
			has(ready("A"), block("B", { status: "draft", url: null }), ready("C"), block("D"));
			await show();
			const finish = hold(api.publishAll);
			press(button("Add 2 drafts to page"));
			await waitFor(() => expect(api.publishAll).toHaveBeenCalled());
			button("Edit Block D").focus();
			await finish();
			await waitFor(() => expect(toasts()).toHaveLength(1));
			await pause(200);
			expect(document.activeElement).toBe(button("Edit Block D"));
		});

		describe("with a search", () => {
			beforeEach(() => has(...Array.from({ length: 21 }, (_, index) => block(`n${index}`))));
			const find = () => screen.getByRole("searchbox") as HTMLInputElement;

			it("leaves the search alone when a copy arrives", async () => {
				await show();
				const finish = hold(api.create);
				await menu("n0", "Duplicate");
				find().focus();
				fireEvent.change(find(), { target: { value: "n0" } });
				await finish();
				await waitFor(() => expect(toasts()).toEqual(["Copy added as a draft"]));
				await pause(200);
				expect(document.activeElement).toBe(find());
				expect(find().value).toBe("n0");
			});

			it("leaves the search alone when a new block arrives", async () => {
				await show();
				press(button("Add block"));
				const finish = hold(api.create);
				press(button("Divider"));
				find().focus();
				fireEvent.change(find(), { target: { value: "n5" } });
				await finish();
				await waitFor(() => expect(toasts()).toEqual(["Divider added as a draft"]));
				await pause(200);
				expect(document.activeElement).toBe(find());
				expect(find().value).toBe("n5");
				expect(shown()).toBe("n5");
			});

			it("clears the filter when Duplicate is pressed", async () => {
				await show();
				fireEvent.change(find(), { target: { value: "n0" } });
				const finish = hold(api.create);
				await menu("n0", "Duplicate");
				expect(find().value).toBe("");
				fireEvent.change(find(), { target: { value: "n5" } });
				await finish();
				await waitFor(() => expect(toasts()).toHaveLength(1));
				await pause(200);
				expect(find().value).toBe("n5");
			});
		});
	});

	describe("filters", () => {
		it("counts each kind, and shows a chip only when it has blocks", async () => {
			has(
				block("A", { status: "draft" }),
				block("B", { isEnabled: false }),
				block("C", { isEnabled: false }),
			);
			await show();
			const chips = within(screen.getByRole("toolbar", { name: "Filter blocks" }))
				.getAllByRole("button")
				.map((chip) => chip.textContent);
			expect(chips).toEqual(["All, 3", "Drafts, 1", "Hidden, 2"]);
			const reason = "Show all blocks to change the order.";
			expect(screen.queryByText(reason)).toBeNull();
			fireEvent.click(button(/^Hidden/));
			expect(screen.getByText(reason)).toBeTruthy();
			expect(screen.queryByRole("button", { name: "Edit Block A" })).toBeNull();
			expect(screen.queryByRole("button", { name: /^Reorder/ })).toBeNull();
		});

		it("moves the focus when a row stops matching, and keeps the chip at 0", async () => {
			has(block("A", { isEnabled: false }), block("B", { isEnabled: false }), block("C"));
			await show();
			fireEvent.click(button(/^Hidden/));
			press(screen.getByRole("switch", { name: "Show Block A on page" }));
			await hasFocus(() => button("Edit Block B"));
			press(screen.getByRole("switch", { name: "Show Block B on page" }));
			await hasFocus(() => button("Show all"));
			expect(screen.getByText("No hidden blocks")).toBeTruthy();
			expect(screen.queryByText("Show all blocks to change the order.")).toBeNull();
			expect(button(/^Hidden/).textContent).toBe("Hidden, 0");
			press(button("Show all"));
			// With nothing left to filter the chips are gone too.
			await hasFocus(() => button("Add block"));
			expect(screen.queryByRole("toolbar", { name: "Filter blocks" })).toBeNull();
		});

		it.each(["All", "Show all"])("focuses Add block when %s takes the chips away", async (exit) => {
			has(block("A", { isEnabled: false }), block("B"));
			await show();
			fireEvent.click(button(/^Hidden/));
			press(toggle("A"));
			await hasFocus(() => button("Show all"));
			press(button(exit === "All" ? /^All/ : "Show all"));
			await hasFocus(() => button("Add block"));
			expect(screen.queryByRole("toolbar", { name: "Filter blocks" })).toBeNull();
		});

		it("keeps the focus on All while other chips are left", async () => {
			has(block("A", { isEnabled: false }), block("B", { isEnabled: false }));
			await show();
			fireEvent.click(button(/^Hidden/));
			press(button(/^All/));
			await pause(300);
			expect(document.activeElement).toBe(button(/^All/));
		});

		it("keeps the focus when another tab takes the focused chip away", async () => {
			has(block("A", { status: "draft" }), block("B"));
			const { client } = await show();
			button(/^Drafts/).focus();
			server.rows = server.rows.map((r) => ({ ...r, status: "published" }));
			await readAgain(client);
			await hasFocus(() => button("Add block"));
		});

		it.each([
			["the focused chip", /^Drafts/],
			["the focused strip", "Add 1 draft to page"],
		])("focuses the empty page when another tab takes %s with the last block", async (_, name) => {
			has(block("A", { status: "draft" }));
			const { client } = await show();
			button(name).focus();
			expect(document.activeElement).toBe(button(name));
			server.rows = [];
			await readAgain(client);
			await hasFocus(() => screen.getByRole("heading", { name: "Add your first link" }));
		});

		const emptyPage = () => screen.getByRole("heading", { name: "Add your first link" });

		it.each([
			["Add block", async () => button("Add block").focus()],
			[
				"Show all",
				async () => {
					fireEvent.click(button(/^Hidden/));
					press(toggle("A"));
					await hasFocus(() => button("Show all"));
				},
			],
			[
				"an open menu",
				async () => {
					press(button("More actions for Block A"));
					await waitFor(() => expect(document.activeElement?.closest("[role=menu]")).toBeTruthy());
				},
			],
			[
				"the paste field",
				async () => {
					press(button("Add block"));
					await hasFocus(() => screen.getByLabelText("Paste a link"));
				},
			],
			[
				"Close of the picker",
				async () => {
					press(button("Add block"));
					button("Close").focus();
				},
			],
			[
				"the picker's sheet",
				async () => {
					resize(false);
					press(button("Add block"));
					await hasFocus(() => screen.getByLabelText("Paste a link"));
				},
			],
			[
				"Close of the picker's sheet",
				async () => {
					resize(false);
					press(button("Add block"));
					await hasFocus(() => screen.getByLabelText("Paste a link"));
					button("Close").focus();
				},
			],
		])("focuses the empty page when another tab takes the last block from %s", async (_, go) => {
			has(block("A", { isEnabled: false }));
			const { client } = await show();
			await go();
			expect(document.activeElement).not.toBe(document.body);
			server.rows = [];
			await readAgain(client);
			await hasFocus(emptyPage);
		});

		it("focuses the empty page from the find field too", async () => {
			has(...Array.from({ length: 21 }, (_, index) => block(`N${index}`)));
			const { client } = await show();
			screen.getByRole("searchbox", { name: "Find a block" }).focus();
			server.rows = [];
			await readAgain(client);
			await hasFocus(emptyPage);
		});

		it("leaves the focus alone when the last block goes and it is somewhere else", async () => {
			has(block("A"));
			const { client } = await show();
			server.rows = [];
			await readAgain(client);
			await pause(300);
			expect(document.activeElement).toBe(document.body);
		});

		it("focuses the next row when another tab deletes the block of the open menu", async () => {
			const { client } = await show();
			press(button("More actions for Block B"));
			await waitFor(() => expect(document.activeElement?.closest("[role=menu]")).toBeTruthy());
			server.rows = server.rows.filter((r) => r.id !== "B");
			await readAgain(client);
			await hasFocus(() => button("Edit Block C"));
		});

		it("focuses the next row after Cancel when another tab deleted the block in the question", async () => {
			const { client } = await show();
			const question = await askToDelete("B");
			server.rows = server.rows.filter((r) => r.id !== "B");
			await readAgain(client);
			fireEvent.click(question.getByText("Cancel"));
			await hasFocus(() => button("Edit Block C"));
		});

		it("focuses the next row when the block in the question was gone already", async () => {
			const { client } = await show();
			const question = await askToDelete("B");
			server.rows = server.rows.filter((r) => r.id !== "B");
			await readAgain(client);
			press(question.getByText("Delete block"));
			await hasFocus(() => button("Edit Block C"));
		});

		it("focuses All when a block arrives under Show all", async () => {
			has(block("A", { isEnabled: false }), block("B"));
			const { client } = await show();
			fireEvent.click(button(/^Hidden/));
			press(toggle("A"));
			await hasFocus(() => button("Show all"));
			server.rows = server.rows.map((r) => (r.id === "B" ? { ...r, isEnabled: false } : r));
			await readAgain(client);
			await hasFocus(() => button(/^All/));
		});

		it("stays in the strip when another tab adds the ready drafts", async () => {
			has(block("A", { status: "draft" }), block("B", { status: "draft", url: null }));
			const { client } = await show();
			button("Add 1 draft to page").focus();
			server.rows = server.rows.map((r) => (r.id === "A" ? { ...r, status: "published" } : r));
			await readAgain(client);
			await hasFocus(() => button("See drafts"));
		});

		it("focuses the row when the link to a feature that is off goes away", async () => {
			has(block("A", { type: "connect", url: null }), block("B"));
			api.settings.mockResolvedValue({ contact_form_enabled: "false" });
			const { client } = await show();
			screen.getByRole("link", { name: /^Messages are off/ }).focus();
			api.settings.mockResolvedValue({ contact_form_enabled: "true" });
			await act(() => client.refetchQueries({ queryKey: ["settings"] }));
			await hasFocus(() => button("Edit Block A"));
		});

		it.each([
			["All", "Clear the search to change the order."],
			["Hidden", "Clear the search and choose All to change the order."],
		])("says how to change the order while finding under %s", async (chip, note) => {
			has(
				...Array.from({ length: 21 }, (_, index) => block(`n${index}`, { isEnabled: index > 9 })),
			);
			await show();
			fireEvent.click(button(new RegExp(`^${chip}`)));
			fireEvent.change(screen.getByRole("searchbox"), { target: { value: "n3.example" } });
			await screen.findByText("1 block found");
			expect(screen.getByText(note)).toBeTruthy();
			press(button("More actions for Block n3"));
			await screen.findByRole("menuitem", { name: "Move up" });
			expect(screen.getAllByText(note)).toHaveLength(2);
			expect(screen.queryByText("Show all blocks to change the order.")).toBeNull();
		});

		it("finds a block in a long list, with moves and the strip put away", async () => {
			has(
				block("A", { status: "draft" }),
				...Array.from({ length: 20 }, (_, index) => block(`n${index}`)),
			);
			await show();
			const add = button("Add block");
			const field = screen.getByRole("searchbox", { name: "Find a block" });
			const chip = button(/^All/);
			const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING;
			expect(add.compareDocumentPosition(field) & FOLLOWS).toBeTruthy();
			expect(field.compareDocumentPosition(chip) & FOLLOWS).toBeTruthy();
			expect(screen.getByText(/isn't on your page yet/)).toBeTruthy();
			fireEvent.change(field, { target: { value: "n19.example" } });
			expect(screen.getAllByRole("button", { name: /^Edit / })).toHaveLength(1);
			expect(screen.getByText("1 block found")).toBeTruthy();
			expect(screen.queryByText(/isn't on your page yet/)).toBeNull();
			press(button("More actions for Block n19"));
			const move = await screen.findByRole("menuitem", { name: "Move up" });
			expect(move.getAttribute("aria-disabled")).toBe("true");
			fireEvent.keyDown(move, { key: "Escape" });
			await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
			fireEvent.change(field, { target: { value: "nowhere" } });
			press(button("Show all blocks"));
			await hasFocus(() => button(/^All/));
			expect(screen.getAllByRole("button", { name: /^Edit / })).toHaveLength(21);
		});

		it("keeps the find field when the list gets short", async () => {
			has(...Array.from({ length: 21 }, (_, index) => block(`n${index}`)));
			await show();
			const field = screen.getByRole("searchbox") as HTMLInputElement;
			fireEvent.change(field, { target: { value: "n19.example" } });
			await remove("n19");
			await screen.findByRole("button", { name: "Show all blocks" });
			field.focus();
			fireEvent.keyDown(field, { key: "Escape" });
			expect(shown()).toContain("n18");
			expect(document.activeElement).toBe(screen.getByRole("searchbox"));
			expect(field.value).toBe("");
			fireEvent.change(field, { target: { value: "n1" } });
			fireEvent.change(field, { target: { value: "" } });
			expect(document.activeElement).toBe(screen.getByRole("searchbox"));
		});

		it("has no find field for 20 blocks", async () => {
			has(...Array.from({ length: 20 }, (_, index) => block(`n${index}`)));
			await show();
			expect(screen.queryByRole("searchbox")).toBeNull();
		});
	});
});
