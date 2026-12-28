import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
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
	cleanup();
	await settle();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("BlockEditSheet", { timeout: 30_000 }, () => {
	it("has one header row and the footer last in the scrolling body", () => {
		render(page());
		expect(screen.getByRole("dialog", { name: "Edit link" })).toBeTruthy();
		expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual([
			"Edit link",
		]);
		expect(screen.queryByRole("button", { name: "Back to blocks" })).toBeNull();
		const footer = form().lastElementChild!;
		expect(form().className).toContain("overflow-y-auto");
		expect(footer.hasAttribute("data-save-surface")).toBe(true);
		// The kit's `html[data-keyboard-tight] [data-save-surface]` rule un-pins it.
		expect(footer.className).toMatch(/\bsticky bottom-0\b/);
	});

	it("focuses the first field, and on touch the title", async () => {
		render(page());
		await waitFor(() => expect(document.activeElement).toBe(field("Title")));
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
		const title = field("Title");
		type("Title", "Work");
		form().scrollTop = 120;
		fireEvent.scroll(form());
		expect(screen.queryByText("preview of a")).toBeNull();
		press("Preview");
		const preview = await screen.findByText("preview of a");
		expect(isShown(preview)).toBe(true);
		expect(title.closest("[hidden]")).toBeTruthy();
		expect(form().scrollTop).toBe(0);
		expect(document.querySelector("[data-save-surface]")).toBe(form().lastElementChild);
		press("Edit");
		expect(field("Title")).toBe(title);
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
		type("Title", "Work");
		expect(line()).toBe("Work");
		type("Title", "");
		expect(line()).toBeUndefined();
		expect(screen.getByRole("dialog", { name: "Edit link" })).toBeTruthy();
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
		type("Title", "Work");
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
		expect(field("Title").value).toBe("Work");

		confirm.mockReturnValue(true);
		act(() => window.history.back());
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(confirm).toHaveBeenCalledTimes(2);
	});

	it.each([
		["Close", () => press("Close")],
		["Escape", () => fireEvent.keyDown(field("Title"), { key: "Escape" })],
	])("asks once before %s drops edits", async (_, leave) => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		render(page());
		await waitFor(() => expect(document.activeElement).toBe(field("Title")));
		type("Title", "Work");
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
		type("Title", "Work");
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
		type("Title", "Work");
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
			type("Title", "Work");
			press("Save changes");
			rerender(page(!isLg));
			expect(screen.getByRole("button", { name: /Saving/ })).toBeTruthy();
			// A second one is not sent.
			fireEvent.keyDown(field("Title"), { key: "Enter" });
			await answer(result);
			check();
			expect(field("Title").value).toBe("Work");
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
		type("Title", "Work");
		press("Save changes");
		await settle();
		await act(async () => {
			resolve(result);
			// `send` goes on one step after the answer.
			await Promise.resolve();
			rerender(page(!isLg));
		});
		check();
		expect(field("Title").value).toBe("Work");
	});

	describe("with the question about leaving open", () => {
		const question = () =>
			screen.queryByRole("alertdialog", { name: "Close this block without saving?" });
		/** Saves, waits past the 20 seconds and asks to leave. */
		async function ask(isLg: boolean) {
			const view = render(
				<>
					{page(isLg)}
					<DiscardDialogHost />
				</>,
			);
			const answer = hold();
			type("Title", "Work");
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
			await answer(FAILED);
			await settle();
			expect(question()).toBeTruthy();
			press("Discard changes");
			await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		});
	});

	it.each([
		["to the sheet", true],
		["to the page", false],
	])("closes for a success that arrives after crossing 1024px %s", async (_, isLg) => {
		const { rerender } = render(page(isLg));
		const answer = hold();
		type("Title", "Work");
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
