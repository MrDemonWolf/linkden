import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewOverrides } from "@/components/admin/page-preview";

vi.mock("@/utils/trpc", () => {
	const query = (key: string, data: unknown) => ({
		queryOptions: () => ({ queryKey: [key], queryFn: async () => data }),
	});
	return {
		trpc: {
			settings: { getAll: query("settings", {}) },
			public: { getPage: query("page", { settings: { defaultColorMode: "light" } }) },
			publication: {
				status: query("status", { mode: "direct", scheduler: { configured: false } }),
			},
		},
	};
});
vi.mock("../icon-picker", () => ({ IconPicker: () => <button type="button">icon</button> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
// The page preview has its own tests.
vi.mock("@/components/admin/page-preview", () => ({
	PagePreview: ({ focusBlockId }: { focusBlockId?: string }) => <p>preview of {focusBlockId}</p>,
}));

import { DiscardDialogHost } from "../../discard-dialog";
import { BlockEditPanel } from "../block-edit-panel";
import { BlockEditSheet } from "../block-edit-sheet";
import type { Block } from "../builder-constants";

const block = {
	id: "a",
	type: "link",
	title: "Portfolio",
	url: "https://example.com",
	config: "{}",
	isEnabled: true,
	status: "published",
} as Block;

const FAILED = {
	status: "failed",
	failure: { text: "Couldn't save. Check your connection.", canRetry: true, signIn: false },
};
const onSave = vi.fn();
const onClose = vi.fn();
const onRebase = vi.fn();
let isTouch = false;

/** As the blocks page places the editor: in the page from 1024px, else in the sheet. */
function Page({ isLg = false }: { isLg?: boolean }) {
	const [isEditing, setIsEditing] = useState(true);
	const [edits, setEdits] = useState<Partial<Block> | null>(null);
	if (!isEditing) return null;
	const overrides = { blocks: [{ ...block, ...edits }] } as PreviewOverrides;
	const panel = (
		<BlockEditPanel
			block={{ ...block, ...edits }}
			savedBlock={block}
			onChange={setEdits}
			onSave={onSave}
			onRebase={onRebase}
			onClose={() => {
				onClose();
				setIsEditing(false);
			}}
			isSaving={false}
		/>
	);
	return isLg ? (
		panel
	) : (
		<BlockEditSheet type={block.type} overrides={overrides} focusBlockId={block.id}>
			{panel}
		</BlockEditSheet>
	);
}
const client = new QueryClient();
const page = (isLg = false) => (
	<QueryClientProvider client={client}>
		<Page isLg={isLg} />
	</QueryClientProvider>
);

/** Also longer than an editor that was taken away is remembered. */
const settle = (ms = 120) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const form = () => document.querySelector<HTMLElement>("[data-block-editor]")!;
const isShown = (element: HTMLElement) => element.closest("[hidden]") === null;
const JSON_BOX = "Block settings as JSON";
/** jsdom has no layout: here the footer starts at 700, and the sheet ends at 800. */
const layOut = (errorBottom: number) =>
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
		if (this.id === "edit-config-error") return new DOMRect(0, errorBottom - 20, 100, 20);
		return this.hasAttribute("data-save-surface")
			? new DOMRect(0, 700, 100, 100)
			: new DOMRect(0, 0, 100, 800);
	});
/** The ids of what was scrolled into view, in order. */
const scrolledTo = () =>
	vi
		.mocked(Element.prototype.scrollIntoView)
		.mock.contexts.map((element) => (element as Element).id);
/** Keeps the next save waiting for the answer given here. */
function hold() {
	let answer = (_: unknown) => {};
	onSave.mockReturnValueOnce(
		new Promise((resolve) => {
			answer = resolve;
		}),
	);
	return (result: unknown) => act(async () => answer(result));
}

beforeEach(() => {
	isTouch = false;
	onSave.mockReset().mockResolvedValue({ status: "saved" });
	onClose.mockReset();
	onRebase.mockReset();
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: query.includes("coarse") ? isTouch : query.includes("1024"),
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	Element.prototype.scrollIntoView = vi.fn();
	Element.prototype.getAnimations ??= () => [];
});
afterEach(async () => {
	const isSaved = onSave.mock.settledResults.some(({ value }) => value?.status === "saved");
	const closes = onClose.mock.calls.length;
	cleanup();
	await settle();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	// The sheet calls onClose only after it has slid away, in whichever test runs by then.
	if (isSaved) expect(closes, "a saved block must close before the test ends").toBe(1);
});

describe("BlockEditSheet", { timeout: 30_000 }, () => {
	it("has one header row and the footer last in the scrolling body", () => {
		render(page());
		expect(screen.getByRole("dialog", { name: "Edit link" })).toBeTruthy();
		expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
			"Edit link",
		]);
		expect(screen.queryByRole("button", { name: "Back to blocks" })).toBeNull();
		// Room between the title and the rounded edge of the sheet.
		expect(screen.getByRole("heading").parentElement!.className).toMatch(/\bpy-2\b/);
		// With large text the buttons go under the title together, not Close alone.
		const buttons = screen.getByRole("button", { name: "Close" }).parentElement!;
		expect(buttons.textContent).toBe("Preview");
		const footer = form().lastElementChild!;
		expect(form().className).toContain("overflow-y-auto");
		expect(footer.hasAttribute("data-save-surface")).toBe(true);
		// The kit's `html[data-keyboard-tight] [data-save-surface]` rule un-pins it.
		expect(footer.className).toMatch(/\bsticky bottom-0\b/);
		// What the browser scrolls to stops 8px from the header, with room for an error over the footer.
		expect(form().className).toContain("**:scroll-mt-[8px]");
		expect(form().className).toContain(
			"**:scroll-mb-[calc(var(--save-bar-height,64px)+min(5rem,10dvh)",
		);
	});

	it("focuses the first field, and on touch the title", async () => {
		render(page());
		await waitFor(() => expect(document.activeElement).toBe(field("Title (optional)")));
		cleanup();
		await settle();
		isTouch = true;
		render(page());
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Edit link" })),
		);
	});

	it("swaps the fields for the preview and back without losing them", async () => {
		render(page());
		const title = field("Title (optional)");
		type("Title (optional)", "Work");
		form().scrollTop = 120;
		fireEvent.scroll(form());
		expect(screen.queryByText("preview of a")).toBeNull();
		press("Preview");
		const preview = await screen.findByText("preview of a");
		expect(isShown(preview)).toBe(true);
		expect(title.closest("[hidden]")).toBeTruthy();
		expect(form().scrollTop).toBe(0);
		// The longer title has no room beside the light and dark control.
		expect(screen.getByRole("heading", { name: "Preview" })).toBeTruthy();
		expect(screen.getByRole("dialog", { name: "Edit link" })).toBeTruthy();
		// It never shrinks, or the footer would lie over its end.
		expect(preview.parentElement?.className).toContain("shrink-0 grow");
		expect(document.querySelector("[data-save-surface]")).toBe(form().lastElementChild);
		press("Edit");
		expect(screen.getByRole("heading", { name: "Edit link" })).toBeTruthy();
		expect(field("Title (optional)")).toBe(title);
		expect(title.closest("[hidden]")).toBeNull();
		expect(title.value).toBe("Work");
		expect(form().scrollTop).toBe(120);
		// The picture stays too, and with it its place.
		expect(screen.getByText("preview of a")).toBe(preview);
		expect(isShown(preview)).toBe(false);
		press("Preview");
		expect(screen.getByText("preview of a")).toBe(preview);
		expect(isShown(preview)).toBe(true);
	});

	it("names the block under the title", () => {
		render(page());
		const line = () =>
			screen.getByRole("heading", { name: "Edit link" }).parentElement?.querySelector("p")
				?.textContent;
		expect(line()).toBe("Portfolio");
		type("Title (optional)", "Work");
		expect(line()).toBe("Work");
		type("Title (optional)", "");
		expect(line()).toBeUndefined();
		expect(screen.getByRole("dialog", { name: "Edit link" })).toBeTruthy();
	});

	it.each([
		["scrolls to a JSON error behind the sheet's footer, once", false, 720, 1],
		["leaves a JSON error above the footer where it is", false, 690, 0],
		["leaves the page where it is for a JSON error in the panel", true, 720, 0],
	])("%s", async (_, isLg, errorBottom, scrolls) => {
		render(page(isLg));
		layOut(errorBottom);
		const scrolled = () => scrolledTo().filter((id) => id === "edit-config-error").length;
		type(JSON_BOX, "{x");
		await settle();
		expect(scrolled()).toBe(0);
		const focused = document.activeElement;
		fireEvent.blur(field(JSON_BOX));
		expect(document.getElementById("edit-config-error")).toBeTruthy();
		await settle();
		expect(scrolled()).toBe(scrolls);
		type(JSON_BOX, "{xy");
		await settle();
		expect(scrolled()).toBe(scrolls);
		expect(document.activeElement).toBe(focused);
	});

	it("waits with a JSON error that comes back while typing until the box is left, once", async () => {
		render(page());
		layOut(720);
		const scrolled = () => scrolledTo().filter((id) => id === "edit-config-error").length;
		act(() => field(JSON_BOX).focus());
		type(JSON_BOX, "{x");
		act(() => field(JSON_BOX).blur());
		await settle();
		expect(scrolled()).toBe(1);
		act(() => field(JSON_BOX).focus());
		type(JSON_BOX, "{}");
		await settle();
		expect(document.getElementById("edit-config-error")).toBeNull();
		type(JSON_BOX, "{x");
		await settle();
		expect(document.getElementById("edit-config-error")).toBeTruthy();
		expect(scrolled()).toBe(1);
		act(() => field(JSON_BOX).blur());
		await settle();
		expect(scrolled()).toBe(2);
		// The same error again: the person has seen it, and may have scrolled away.
		act(() => field(JSON_BOX).focus());
		act(() => field(JSON_BOX).blur());
		await settle();
		expect(scrolled()).toBe(2);
	});

	it("keeps the field the person went to in view after the scroll to a JSON error", async () => {
		render(page());
		layOut(720);
		type(JSON_BOX, "{x");
		await settle();
		act(() => field(JSON_BOX).focus());
		press("Schedule");
		act(() => field("Starts").focus());
		await settle();
		expect(scrolledTo().slice(-2)).toEqual(["edit-config-error", "edit-start"]);
	});

	it("goes back to the fields for an error", async () => {
		render(page());
		type("Address", "nope");
		press("Preview");
		const preview = await screen.findByText("preview of a");
		press("Save changes");
		await waitFor(() => expect(document.activeElement).toBe(field("Address")));
		expect(isShown(preview)).toBe(false);
		expect(onSave).not.toHaveBeenCalled();
	});

	it("leaves the preview with Back first, then the editor through one question", async () => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		render(page());
		type("Title (optional)", "Work");
		press("Preview");
		const preview = await screen.findByText("preview of a");
		await settle();
		act(() => window.history.back());
		await waitFor(() => expect(isShown(preview)).toBe(false));
		expect(confirm).not.toHaveBeenCalled();
		await settle();

		act(() => window.history.back());
		await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
		await settle();
		expect(field("Title (optional)").value).toBe("Work");

		confirm.mockReturnValue(true);
		act(() => window.history.back());
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(confirm).toHaveBeenCalledTimes(2);
	});

	it("leaves the preview with Escape first", async () => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		render(page());
		type("Title (optional)", "Work");
		press("Preview");
		const preview = await screen.findByText("preview of a");
		await settle();
		const pressEscape = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });
		// The light and dark control goes away with the picture, and focus with it.
		act(() => screen.getByRole("radio", { name: /light/i }).focus());
		const tooltip = () => document.querySelector('[data-slot="tooltip-content"]');
		await waitFor(() => expect(tooltip()).toBeTruthy());
		pressEscape();
		await waitFor(() => expect(tooltip()).toBeNull());
		expect(isShown(preview)).toBe(true);
		pressEscape();
		await waitFor(() => expect(isShown(preview)).toBe(false));
		expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Edit link" }));
		await settle();
		expect(confirm).not.toHaveBeenCalled();
		expect(field("Title (optional)").value).toBe("Work");

		pressEscape();
		await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
		await settle();
		expect(onClose).not.toHaveBeenCalled();
	});

	it.each([
		["Close", () => press("Close")],
		["Escape", () => fireEvent.keyDown(field("Title (optional)"), { key: "Escape" })],
	])("asks once before %s drops edits", async (_, leave) => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		render(page());
		await waitFor(() => expect(document.activeElement).toBe(field("Title (optional)")));
		type("Title (optional)", "Work");
		leave();
		await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
		await settle(300);
		expect(onClose).not.toHaveBeenCalled();
		confirm.mockReturnValue(true);
		leave();
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(confirm).toHaveBeenCalledTimes(2);
	});

	it("Close waits while a save runs", async () => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		render(page());
		const answer = hold();
		type("Title (optional)", "Work");
		press("Save changes");
		press("Close");
		await settle(300);
		expect(confirm).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		await answer(FAILED);
		press("Close");
		await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
	});

	it("moves focus to Save changes when Undo goes away, and stays in the preview", async () => {
		render(page());
		onSave.mockResolvedValueOnce({ status: "conflict", newest: { ...block, title: "Theirs" } });
		type("Title (optional)", "Work");
		press("Save changes");
		fireEvent.click(await screen.findByRole("button", { name: "Use the other version" }));
		press("Preview");
		const preview = await screen.findByText("preview of a");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		const undo = screen.getByRole("button", { name: "Undo" });
		act(() => undo.focus());
		fireEvent.click(undo);
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Save changes" }));
		expect(isShown(preview)).toBe(true);
	});

	it.each([true, false])(
		"never clears a stored time that was unfinished at 1024px (%s)",
		async (isLg) => {
			const stored = block.scheduledEnd;
			block.scheduledEnd = new Date(2027, 0, 3, 9);
			try {
				// Strict as in development, where React takes each new panel away and puts it back.
				const { rerender } = render(page(isLg), { reactStrictMode: true });
				fireEvent.click(screen.getByRole("button", { name: /^Schedule/ }));
				Object.defineProperty(field("Ends"), "validity", { value: { badInput: true } });
				type("Ends", "");
				rerender(page(!isLg));
				await settle();
				expect(field("Ends").value).toBe("2027-01-03T09:00");
				fireEvent.blur(field("Ends"));
				type("Title (optional)", "Work");
				press("Save changes");
				await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
				expect(onSave.mock.lastCall?.[1].changes).toEqual({ title: "Work" });
				await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
			} finally {
				block.scheduledEnd = stored;
			}
		},
	);

	const footer = () => document.querySelector("[data-save-surface]")!;
	const outcomes: Record<string, { answer: unknown; check: () => void }> = {
		failed: {
			answer: FAILED,
			check: () => {
				expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
				const said = [...footer().querySelectorAll("[role=status]")].map(
					(node) => node.textContent,
				);
				expect(said.join().split(FAILED.failure.text)).toHaveLength(2);
			},
		},
		deleted: {
			answer: { status: "deleted" },
			check: () => {
				expect(footer().textContent).toContain("This block was deleted in another tab");
				expect(
					[...footer().querySelectorAll("button")].map((button) => button.textContent),
				).toEqual(["Discard"]);
			},
		},
		conflict: {
			answer: { status: "conflict", newest: { ...block, title: "Theirs" } },
			check: () =>
				expect(
					screen.getByRole("alertdialog", { name: "This block changed somewhere else" }),
				).toBeTruthy(),
		},
	};
	it.each(
		Object.keys(outcomes).flatMap((name) => [
			[name, "to the sheet", true] as const,
			[name, "to the page", false] as const,
		]),
	)(
		"%s that arrives after crossing 1024px %s reaches the editor on screen",
		async (name, _, isLg) => {
			const { answer: result, check } = outcomes[name]!;
			const { rerender } = render(page(isLg));
			const answer = hold();
			type("Title (optional)", "Work");
			press("Save changes");
			rerender(page(!isLg));
			expect(screen.getByRole("button", { name: /Saving/ })).toBeTruthy();
			// A second one is not sent.
			fireEvent.keyDown(field("Title (optional)"), { key: "Enter" });
			await answer(result);
			check();
			expect(field("Title (optional)").value).toBe("Work");
			// What is on screen already goes along as well.
			rerender(page(isLg));
			await settle();
			check();
			expect(onSave).toHaveBeenCalledOnce();
			expect(onClose).not.toHaveBeenCalled();
		},
	);

	it.each(
		Object.keys(outcomes).flatMap((name) => [
			[name, "to the sheet", true] as const,
			[name, "to the page", false] as const,
		]),
	)("%s in the same moment as crossing 1024px %s is not lost", async (name, _, isLg) => {
		const { answer: result, check } = outcomes[name]!;
		let resolve = (_: unknown) => {};
		// Runs its callback at once, so the answer and the crossing are drawn together.
		onSave.mockReturnValueOnce({
			// biome-ignore lint/suspicious/noThenProperty: stands in for the page's promise
			then: (done: (result: unknown) => void) => {
				resolve = done;
			},
		});
		const { rerender } = render(page(isLg));
		type("Title (optional)", "Work");
		press("Save changes");
		await settle();
		await act(async () => {
			resolve(result);
			// `send` goes on one step after the answer.
			await Promise.resolve();
			rerender(page(!isLg));
		});
		check();
		expect(field("Title (optional)").value).toBe("Work");
	});

	describe("with the question about leaving open", () => {
		const question = () => screen.queryByRole("alertdialog", { name: /^Close this block/ });
		/** Saves, waits past the 20 seconds and asks to leave. */
		async function ask(isLg: boolean) {
			const view = render(
				<>
					{page(isLg)}
					<DiscardDialogHost />
				</>,
			);
			const answer = hold();
			type("Title (optional)", "Work");
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			press("Save changes");
			act(() => vi.advanceTimersByTime(20_000));
			vi.useRealTimers();
			press(isLg ? "Back to blocks" : "Close");
			await waitFor(() => expect(question()).toBeTruthy());
			return { ...view, answer };
		}
		const sizes = [
			["page", true],
			["sheet", false],
		] as const;

		it.each(sizes)("a save that worked takes it away, in the %s", async (_, isLg) => {
			const { answer } = await ask(isLg);
			await answer({ status: "saved" });
			await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		});

		it.each(sizes)("a conflict shows only its own question, in the %s", async (_, isLg) => {
			const { answer } = await ask(isLg);
			await answer(outcomes.conflict!.answer);
			await waitFor(() => expect(question()).toBeNull());
			expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
			outcomes.conflict!.check();
			expect(onClose).not.toHaveBeenCalled();
			press("Keep editing");
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			// The next question about leaving works again.
			press(isLg ? "Back to blocks" : "Close");
			await waitFor(() => expect(question()).toBeTruthy());
			press("Discard changes");
			await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		});

		it("a failure leaves it open, because the changes can still be lost", async () => {
			const { answer } = await ask(true);
			// While the save runs nothing can be said to be lost.
			expect(question()?.textContent).toContain("A save may still finish.");
			await answer(FAILED);
			await settle();
			expect(question()).toBeTruthy();
			press("Close block");
			await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		});
	});

	it.each([
		["to the sheet", true],
		["to the page", false],
	])("closes for a success that arrives after crossing 1024px %s", async (_, isLg) => {
		const { rerender } = render(page(isLg));
		const answer = hold();
		type("Title (optional)", "Work");
		press("Save changes");
		rerender(page(!isLg));
		await answer({ status: "saved" });
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(onRebase).not.toHaveBeenCalled();
	});

	it("puts the focus back into an open group from the sheet to the page", async () => {
		// As browsers do: what is inert can't take the focus.
		const focus = HTMLElement.prototype.focus;
		vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
			this: HTMLElement,
			options,
		) {
			if (!this.closest("[inert]")) focus.call(this, options);
		});
		const { rerender } = render(page());
		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
		act(() => field("Ends").focus());
		rerender(page(true));
		await waitFor(() => expect(document.activeElement).toBe(field("Ends")));
	});

	it("keeps a group open across 1024px, with the focus in it", async () => {
		const { rerender } = render(page(true));
		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
		act(() => field("Ends").focus());
		rerender(page(false));
		await waitFor(() => expect(document.activeElement).toBe(field("Ends")));
		expect(screen.getByRole("button", { name: "Schedule" }).getAttribute("aria-expanded")).toBe(
			"true",
		);
	});

	it("forgets the field it put the focus back into once the focus went on", async () => {
		const { rerender } = render(page());
		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
		act(() => field("Ends").focus());
		rerender(page(true));
		await waitFor(() => expect(document.activeElement).toBe(field("Ends")));
		act(() => field("Address").focus());
		act(() => field("Address").blur());
		rerender(page());
		// The first field, as for an editor that just opened.
		await waitFor(() => expect(document.activeElement).toBe(field("Title (optional)")));
	});

	it.each([
		["to the sheet", true],
		["to the page", false],
	])("keeps a time that is none yet, its group and the focus across 1024px %s", async (_, isLg) => {
		// As in a browser: what is inert can't take the focus.
		const focus = HTMLElement.prototype.focus;
		vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
			this: HTMLElement,
			options,
		) {
			if (!this.closest("[inert]")) focus.call(this, options);
		});
		// React's development checks take a new editor away once and put it back.
		const strict = (isLg: boolean) => <StrictMode>{page(isLg)}</StrictMode>;
		const { rerender } = render(strict(isLg));
		fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
		type("Ends", "10000-01-01T11:00");
		act(() => field("Ends").focus());
		rerender(strict(!isLg));
		await waitFor(() => expect(document.activeElement).toBe(field("Ends")));
		expect(field("Ends").value).toBe("10000-01-01T11:00");
		expect(field("Ends").closest("[inert]")).toBeNull();
		press("Save changes");
		await settle();
		expect(field("Ends").getAttribute("aria-invalid")).toBe("true");
		expect(onSave).not.toHaveBeenCalled();
	});

	it("keeps the text and the focused field across 1024px", async () => {
		const confirm = vi.spyOn(window, "confirm");
		const { rerender } = render(page(true));
		type("Address", "https://example.org");
		act(() => field("Address").focus());

		rerender(page(false));
		await waitFor(() => expect(document.activeElement).toBe(field("Address")));
		expect(screen.getByRole("dialog").contains(field("Address"))).toBe(true);
		expect(field("Address").value).toBe("https://example.org");
		await settle(200);
		expect(document.activeElement).toBe(field("Address"));

		rerender(page(true));
		await waitFor(() => expect(document.activeElement).toBe(field("Address")));
		await settle(200);
		expect(document.activeElement).toBe(field("Address"));
		expect(field("Address").value).toBe("https://example.org");
		expect(confirm).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		press("Save changes");
		await waitFor(() =>
			expect(onSave.mock.lastCall?.[1]).toEqual({
				changes: { url: "https://example.org" },
				base: { url: "https://example.com" },
			}),
		);
	});
});
