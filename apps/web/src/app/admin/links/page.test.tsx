import type { DndContextProps } from "@dnd-kit/core";
import { MAX_BLOCKS } from "@linkden/validators/blocks";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	act,
	cleanup,
	configure,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Block } from "@/components/admin/builder/builder-constants";

const api = vi.hoisted(() => ({
	list: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	remove: vi.fn(),
	toggle: vi.fn(),
	reorder: vi.fn(),
	publishAll: vi.fn(),
	status: vi.fn(),
	settings: vi.fn(),
}));
const address = vi.hoisted(() => ({ search: "" }));
const toast = vi.hoisted(() => {
	let id = 0;
	const kind = () => vi.fn((_text: string, _options?: unknown) => ++id);
	return { success: kind(), info: kind(), error: kind(), dismiss: vi.fn() };
});

vi.mock("@/utils/trpc", () => {
	const query = (name: string, queryFn: () => unknown) => {
		const queryKey = [name];
		return { queryKey: () => queryKey, queryOptions: () => ({ queryKey, queryFn }) };
	};
	const mutation = (mutationFn: (input: unknown) => unknown) => ({
		mutationKey: () => ["blocks"],
		mutationOptions: () => ({ mutationFn }),
	});
	return {
		trpc: {
			blocks: {
				list: query("list", api.list),
				hasDraft: query("hasDraft", async () => ({ hasDraft: false })),
				create: mutation(api.create),
				update: mutation(api.update),
				delete: mutation(api.remove),
				toggleEnabled: mutation(api.toggle),
				reorder: mutation(api.reorder),
				publishAll: mutation(api.publishAll),
			},
			settings: { getAll: query("settings", api.settings) },
			publication: { status: query("status", api.status) },
			public: { getPage: query("page", async () => null) },
		},
	};
});
// A full page of 500 rows takes jsdom minutes.
vi.mock("@linkden/validators/blocks", async (load) => ({
	...(await load<typeof import("@linkden/validators/blocks")>()),
	MAX_BLOCKS: 25,
}));
vi.mock("next/navigation", () => ({
	useSearchParams: () => new URLSearchParams(address.search),
	useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/admin/page-preview", () => ({
	PagePreview: ({ overrides }: { overrides?: { blocks?: Array<{ title: string | null }> } }) => (
		<p>previewing {overrides?.blocks?.map((b) => b.title).join(", ")}</p>
	),
}));

// jsdom has no sizes, so nothing can be dragged in it. The tests drop a row themselves.
const drag = vi.hoisted(() => ({ end: (_event: unknown) => {} }));
vi.mock("@dnd-kit/core", async (load) => {
	const real = await load<typeof import("@dnd-kit/core")>();
	return {
		...real,
		DndContext: (props: DndContextProps) => {
			drag.end = props.onDragEnd as typeof drag.end;
			return <real.DndContext {...props} />;
		},
	};
});

// To count how often a row is worked out.
vi.mock("@/components/admin/builder/block-status", async (load) => {
	const real = await load<typeof import("@/components/admin/builder/block-status")>();
	return { ...real, blockStatus: vi.fn(real.blockStatus) };
});

import { FULL_PAGE } from "@/components/admin/builder/block-messages";
import { blockStatus } from "@/components/admin/builder/block-status";
import { DiscardDialogHost } from "@/components/admin/discard-dialog";
import LinksBlocksPage from "./page";

// The whole page is drawn, which takes over a second on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

// ── A small server ──────────────────────────────────────────────────────────

let rows: Block[] = [];
const block = (id: string, patch: Partial<Block> = {}): Block => ({
	id,
	title: `Block ${id}`,
	type: "link",
	url: `https://${id.toLowerCase()}.example.com`,
	icon: null,
	embedType: null,
	embedUrl: null,
	socialIcons: null,
	config: "{}",
	position: 0,
	isEnabled: true,
	status: "published",
	scheduledStart: null,
	scheduledEnd: null,
	createdAt: new Date(0),
	updatedAt: new Date(0),
	...patch,
});
const has = (...blocks: Block[]) => {
	rows = blocks.map((row, position) => ({ ...row, position }));
};
const codeError = (code: string) => Object.assign(new Error(code), { data: { code } });
const row = (id: string) => rows.find((stored) => stored.id === id);
const order = () => rows.map(({ id }) => id).join("");

function resetServer() {
	for (const mock of Object.values(api)) mock.mockReset();
	api.settings.mockResolvedValue({});
	api.status.mockResolvedValue({ mode: "direct", available: false, hasUnpublishedChanges: false });
	api.list.mockImplementation(async () => structuredClone(rows));
	api.create.mockImplementation(async (input: Partial<Block>) => {
		const created = {
			...block("x"),
			title: null,
			url: null,
			status: "draft",
			...input,
		} as Block;
		rows = [...rows];
		rows.splice(created.position, 0, created);
		rows = rows.map((stored, position) => ({ ...stored, position }));
		return structuredClone(created);
	});
	api.update.mockImplementation(async ({ id, base, ...changes }) => {
		const stored = row(id);
		if (!stored) throw codeError("NOT_FOUND");
		for (const [key, value] of Object.entries(base ?? {})) {
			if ((stored[key as keyof Block] ?? null) !== (value ?? null)) throw codeError("CONFLICT");
		}
		const next = { ...stored, ...changes };
		rows = rows.map((now) => (now.id === id ? next : now));
		return structuredClone(next);
	});
	api.remove.mockImplementation(async ({ id }) => {
		const block = structuredClone(row(id) ?? null);
		rows = rows.filter((stored) => stored.id !== id);
		return { success: true, block };
	});
	api.toggle.mockImplementation(async ({ id, isEnabled }) => {
		rows = rows.map((stored) => (stored.id === id ? { ...stored, isEnabled } : stored));
	});
	type Moved = Array<{ id: string; position: number; from?: number }>;
	api.reorder.mockImplementation(async (moved: Moved) => {
		if (moved.some(({ id, from }) => row(id) && from !== undefined && row(id)?.position !== from)) {
			throw codeError("CONFLICT");
		}
		const place = new Map(moved.map(({ id, position }) => [id, position]));
		rows = rows
			.map((stored) => ({ ...stored, position: place.get(stored.id) ?? stored.position }))
			.sort((a, b) => a.position - b.position);
	});
	api.publishAll.mockImplementation(async ({ ids }: { ids: string[] }) => {
		const drafts = rows.filter((r) => ids.includes(r.id) && r.status === "draft");
		rows = rows.map((r) => (ids.includes(r.id) ? { ...r, status: "published" } : r));
		return { published: drafts.length, skipped: 0 };
	});
}
const isStatic = () =>
	api.status.mockResolvedValue({ mode: "static", available: true, hasUnpublishedChanges: false });

/** The next request waits until the test settles it. */
function hold(mock: ReturnType<typeof vi.fn>) {
	const answer = mock.getMockImplementation() as (input: unknown) => unknown;
	let open = (_error?: Error) => {};
	const gate = new Promise<void>((resolve, reject) => {
		open = (error) => (error ? reject(error) : resolve());
	});
	mock.mockImplementationOnce(async (input: unknown) => {
		await gate;
		return answer(input);
	});
	return (error?: Error) => act(async () => open(error));
}

// ── The person ──────────────────────────────────────────────────────────────

const media = { lg: true, coarse: false };
const listeners = new Set<() => void>();
/** The window crosses 1024px. */
const resize = (lg: boolean) =>
	act(() => {
		media.lg = lg;
		for (const listener of listeners) listener();
	});
const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** An open sheet hides the page behind it. */
const behind = (name: string | RegExp) => screen.getByRole("button", { name, hidden: true });
const press = (element: HTMLElement) => {
	element.focus();
	fireEvent.click(element);
};
const hasFocus = (find: () => HTMLElement) =>
	waitFor(() => expect(document.activeElement).toBe(find()));

const show = async (first: string | RegExp | null = /^Edit /) => {
	const page = () => (
		<QueryClientProvider client={client}>
			<main>
				<LinksBlocksPage />
			</main>
			<DiscardDialogHost />
		</QueryClientProvider>
	);
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const view = render(page());
	if (first) await screen.findAllByRole("button", { name: first });
	// The mode of the page is known.
	await waitFor(() => expect(client.isFetching()).toBe(0));
	return { ...view, client, again: () => view.rerender(page()) };
};
/** Time for an answer to be drawn, and for the focus to follow it. */
const pause = (ms = 60) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
/** The list is read again, as when the window gets the focus back. */
const readAgain = async (client: QueryClient) => {
	await act(() => client.refetchQueries({ queryKey: ["list"] }));
	await pause();
};
/** The rows on screen. */
const shown = () =>
	screen
		.getAllByRole("button", { name: /^Edit / })
		.map((b) => b.closest("li")?.getAttribute("data-block-id"))
		.join("");
const toggle = (id: string) => screen.getByRole("switch", { name: `Show Block ${id} on page` });
const isOn = (id: string) => toggle(id).getAttribute("aria-checked") === "true";
const edit = async (id: string) => {
	fireEvent.click(behind(`Edit Block ${id}`));
	await waitFor(() => expect(title().value).toBe(row(id)?.title));
};
const title = () => screen.getByLabelText("Title") as HTMLInputElement;
const type = (value: string) => fireEvent.change(title(), { target: { value } });
const save = () => fireEvent.click(button("Save changes"));
const editorGone = () => waitFor(() => expect(screen.queryByLabelText("Title")).toBeNull());
const discardQuestion = () =>
	screen.findByRole("alertdialog", { name: "Close this block without saving?" });

const menu = async (id: string, item: string | RegExp) => {
	press(button(`More actions for Block ${id}`));
	fireEvent.click(await screen.findByRole("menuitem", { name: item }));
	await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
};
const askToDelete = async (id: string) => {
	await menu(id, "Delete");
	return within(await screen.findByRole("alertdialog", { name: `Delete "Block ${id}"?` }));
};
const remove = async (id: string) => press((await askToDelete(id)).getByText("Delete block"));

type Shown = [text: string, options: { id?: unknown; action?: { label: string; onClick(): void } }];
const toasts = (kind: "success" | "info" | "error" = "success") =>
	(toast[kind].mock.calls as unknown as Shown[]).map(([text]) => text);
const toastAction = (kind: "success" | "error" = "success") =>
	(toast[kind].mock.lastCall as unknown as Shown)[1].action;
const statusTexts = () => screen.getAllByRole("status").map((line) => line.textContent);
const failed = () => waitFor(() => expect(toasts("error")).toHaveLength(1));

beforeEach(() => {
	media.lg = true;
	media.coarse = false;
	address.search = "";
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: query.includes("1024") ? media.lg : query.includes("coarse") && media.coarse,
		addEventListener: (_: string, listener: () => void) => listeners.add(listener),
		removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
	}));
	vi.stubGlobal("scrollTo", vi.fn());
	vi.stubGlobal(
		"confirm",
		vi.fn(() => true),
	);
	Element.prototype.scrollIntoView = vi.fn();
	window.history.replaceState(null, "", "/admin/links");
	resetServer();
	has(block("A"), block("B"), block("C"));
	for (const mock of Object.values(toast)) mock.mockClear();
});
afterEach(() => {
	// Nothing on this page may use the browser's own question.
	expect(window.confirm).not.toHaveBeenCalled();
	cleanup();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	Reflect.deleteProperty(Element.prototype, "getAnimations");
});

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
			expect(screen.queryByRole("group", { name: "Filter blocks" })).toBeNull();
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
			expect(row(rows[0]!.id)?.status).toBe("draft");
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
		expect(rows.map((r) => r.title)).toEqual(["Block A", "Block A copy", "Block B"]);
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
			[
				"direct",
				{ published: 1, skipped: 0 },
				{ isEnabled: false },
				"1 block added. It isn't showing now. The blocks list says why.",
			],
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
				if (answer.published) rows = rows.map((r) => ({ ...r, status: "published" }));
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
			rows = rows.map((r) => (r.id === "A" ? { ...r, config: '{"description":"Other tab"}' } : r));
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
			rows = rows.map((r) => (r.id === "A" ? { ...r, title: "Theirs" } : r));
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
			rows = rows.filter((r) => r.id !== "A");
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
			await discardQuestion();
			fireEvent.click(button("Discard changes"));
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
			expect(rows).toEqual([]);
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
			expect(toast.dismiss).toHaveBeenCalledTimes(1);
			expect(toast.dismiss).toHaveBeenCalledWith(toast.success.mock.results[1]?.value);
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
				Object.assign(new Error(`Page is limited to ${MAX_BLOCKS} blocks`), {
					data: { code: "BAD_REQUEST", httpStatus: 400 },
				}),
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
			rows = [...rows, block("D", { position: 3 })];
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
			const [a, b, c, d] = rows;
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
			rows = ["B", "C", "D", "E"].map((id, index) => block(id, { position: index + 1 }));
			await show();
			const [b, c, d, e] = rows;
			rows = [b!, c!, { ...e!, position: 3 }, { ...d!, position: 4 }];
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
			const [a, b, c, d] = rows;
			has(a!, b!, d!, c!);
			await menu("A", "Move to bottom");
			await failed();
			await waitFor(() => expect(shown()).toBe("ABDC"));
			expect(order()).toBe("ABDC");
		});

		it("gives blocks that share a place their own when one is moved", async () => {
			rows = [block("A"), block("B"), block("C", { position: 1 })];
			await show();
			await menu("A", "Move down");
			await waitFor(() => expect(order()).toBe("BAC"));
			expect(rows.map((r) => r.position)).toEqual([0, 1, 2]);
		});

		it("keeps the last row last when the others changed places", async () => {
			const { client } = await show();
			const finish = hold(api.toggle);
			fireEvent.click(toggle("C"));
			await menu("A", "Move to bottom");
			const [a, b, c] = rows;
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
			const [a, b, c, d] = rows;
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
			rows = rows.filter((r) => r.id !== "A");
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
			rows = rows.map((r) => (r.id === "A" ? { ...r, ...since } : r));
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
			await discardQuestion();
			fireEvent.click(button("Discard changes"));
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
			await waitFor(() => expect(rows).toHaveLength(4));
			// Another tab gives it a title before the answer is here.
			rows = rows.map((r) => (r.title === "Block A copy" ? { ...r, title: "Newer" } : r));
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
				expect(rows.map((r) => r.title)).toEqual(["Block B", "Block B copy", "Block C", "Block A"]),
			);
			expect(toasts("error")).toEqual([]);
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
			await waitFor(() => expect(rows).toHaveLength(4));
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
				expect(rows.map((r) => r.title || r.type)).toEqual([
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
			rows = rows.map((r) => (r.id === "A" ? { ...r, url: "https://other.example" } : r));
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
			rows = rows.map((r) =>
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
			rows = rows.filter((r) => r.id !== "A");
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
				rows = rows.map((r) => (r.id === "A" ? { ...r, status: "published" } : r));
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
			const chips = within(screen.getByRole("group", { name: "Filter blocks" }))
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
			expect(screen.queryByRole("group", { name: "Filter blocks" })).toBeNull();
		});

		it.each(["All", "Show all"])("focuses Add block when %s takes the chips away", async (exit) => {
			has(block("A", { isEnabled: false }), block("B"));
			await show();
			fireEvent.click(button(/^Hidden/));
			press(toggle("A"));
			await hasFocus(() => button("Show all"));
			press(button(exit === "All" ? /^All/ : "Show all"));
			await hasFocus(() => button("Add block"));
			expect(screen.queryByRole("group", { name: "Filter blocks" })).toBeNull();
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
			rows = rows.map((r) => ({ ...r, status: "published" }));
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
			rows = [];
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
			rows = [];
			await readAgain(client);
			await hasFocus(emptyPage);
		});

		it("focuses the empty page from the find field too", async () => {
			has(...Array.from({ length: 21 }, (_, index) => block(`N${index}`)));
			const { client } = await show();
			screen.getByRole("searchbox", { name: "Find a block" }).focus();
			rows = [];
			await readAgain(client);
			await hasFocus(emptyPage);
		});

		it("leaves the focus alone when the last block goes and it is somewhere else", async () => {
			has(block("A"));
			const { client } = await show();
			rows = [];
			await readAgain(client);
			await pause(300);
			expect(document.activeElement).toBe(document.body);
		});

		it("focuses the next row when another tab deletes the block of the open menu", async () => {
			const { client } = await show();
			press(button("More actions for Block B"));
			await waitFor(() => expect(document.activeElement?.closest("[role=menu]")).toBeTruthy());
			rows = rows.filter((r) => r.id !== "B");
			await readAgain(client);
			await hasFocus(() => button("Edit Block C"));
		});

		it("focuses the next row after Cancel when another tab deleted the block in the question", async () => {
			const { client } = await show();
			const question = await askToDelete("B");
			rows = rows.filter((r) => r.id !== "B");
			await readAgain(client);
			fireEvent.click(question.getByText("Cancel"));
			await hasFocus(() => button("Edit Block C"));
		});

		it("focuses the next row when the block in the question was gone already", async () => {
			const { client } = await show();
			const question = await askToDelete("B");
			rows = rows.filter((r) => r.id !== "B");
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
			rows = rows.map((r) => (r.id === "B" ? { ...r, isEnabled: false } : r));
			await readAgain(client);
			await hasFocus(() => button(/^All/));
		});

		it("stays in the strip when another tab adds the ready drafts", async () => {
			has(block("A", { status: "draft" }), block("B", { status: "draft", url: null }));
			const { client } = await show();
			button("Add 1 draft to page").focus();
			rows = rows.map((r) => (r.id === "A" ? { ...r, status: "published" } : r));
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
			["Hidden", "Clear the search and select All to change the order."],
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
		expect(screen.getByText(/^Couldn't load your blocks\./)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Add block" })).toBeNull();
		fireEvent.click(button("Try again"));
		await screen.findByRole("button", { name: "Edit Block A" });
	});
});
