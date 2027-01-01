import type { DndContextProps } from "@dnd-kit/core";
import * as blocks from "@linkden/validators/blocks";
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
import { afterEach, beforeEach, expect, vi } from "vitest";
import type { Block } from "@/components/admin/builder/builder-constants";

/** What the page's test files share: a small server, its mocks, and what a person does. */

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
vi.mock("@linkden/env/web", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://public.example" } }));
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

import * as messages from "@/components/admin/builder/block-messages";
import * as status from "@/components/admin/builder/block-status";
import { DiscardDialogHost } from "@/components/admin/discard-dialog";
import LinksBlocksPage from "./page";

export { address, api, drag, toast };
// Neither imported by a test file nor exported straight from here: both load the module before
// its mock is set.
export const MAX_BLOCKS = blocks.MAX_BLOCKS;
export const FULL_PAGE = messages.FULL_PAGE;
export const blockStatus = status.blockStatus;

// The whole page is drawn, which takes over a second on a busy machine.
configure({ asyncUtilTimeout: 10_000 });

// ── A small server ──────────────────────────────────────────────────────────

export const server = { rows: [] as Block[] };
export const block = (id: string, patch: Partial<Block> = {}): Block => ({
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
export const has = (...blocks: Block[]) => {
	server.rows = blocks.map((row, position) => ({ ...row, position }));
};
export const codeError = (code: string) => Object.assign(new Error(code), { data: { code } });
export const row = (id: string) => server.rows.find((stored) => stored.id === id);
export const order = () => server.rows.map(({ id }) => id).join("");

function resetServer() {
	for (const mock of Object.values(api)) mock.mockReset();
	api.settings.mockResolvedValue({});
	api.status.mockResolvedValue({ mode: "direct", available: false, hasUnpublishedChanges: false });
	api.list.mockImplementation(async () => structuredClone(server.rows));
	api.create.mockImplementation(async (input: Partial<Block>) => {
		const created = {
			...block("x"),
			title: null,
			url: null,
			status: "draft",
			...input,
		} as Block;
		const rows = [...server.rows];
		rows.splice(created.position, 0, created);
		server.rows = rows.map((stored, position) => ({ ...stored, position }));
		return structuredClone(created);
	});
	api.update.mockImplementation(async ({ id, base, ...changes }) => {
		const stored = row(id);
		if (!stored) throw codeError("NOT_FOUND");
		for (const [key, value] of Object.entries(base ?? {})) {
			if ((stored[key as keyof Block] ?? null) !== (value ?? null)) throw codeError("CONFLICT");
		}
		const next = { ...stored, ...changes };
		server.rows = server.rows.map((now) => (now.id === id ? next : now));
		return structuredClone(next);
	});
	api.remove.mockImplementation(async ({ id }) => {
		const block = structuredClone(row(id) ?? null);
		server.rows = server.rows.filter((stored) => stored.id !== id);
		return { success: true, block };
	});
	api.toggle.mockImplementation(async ({ id, isEnabled }) => {
		server.rows = server.rows.map((stored) =>
			stored.id === id ? { ...stored, isEnabled } : stored,
		);
	});
	type Moved = Array<{ id: string; position: number; from?: number }>;
	api.reorder.mockImplementation(async (moved: Moved) => {
		if (moved.some(({ id, from }) => row(id) && from !== undefined && row(id)?.position !== from)) {
			throw codeError("CONFLICT");
		}
		const place = new Map(moved.map(({ id, position }) => [id, position]));
		server.rows = server.rows
			.map((stored) => ({ ...stored, position: place.get(stored.id) ?? stored.position }))
			.sort((a, b) => a.position - b.position);
	});
	api.publishAll.mockImplementation(async ({ ids }: { ids: string[] }) => {
		const drafts = server.rows.filter((r) => ids.includes(r.id) && r.status === "draft");
		server.rows = server.rows.map((r) => (ids.includes(r.id) ? { ...r, status: "published" } : r));
		return { published: drafts.length, skipped: 0 };
	});
}
export const isStatic = () =>
	api.status.mockResolvedValue({ mode: "static", available: true, hasUnpublishedChanges: false });

/** The next request waits until the test settles it. */
export function hold(mock: ReturnType<typeof vi.fn>) {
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

export const media = { lg: true, coarse: false };
const listeners = new Set<() => void>();
/** The window crosses 1024px. */
export const resize = (lg: boolean) =>
	act(() => {
		media.lg = lg;
		for (const listener of listeners) listener();
	});
export const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** An open sheet hides the page behind it. */
export const behind = (name: string | RegExp) => screen.getByRole("button", { name, hidden: true });
export const press = (element: HTMLElement) => {
	element.focus();
	fireEvent.click(element);
};
export const hasFocus = (find: () => HTMLElement) =>
	waitFor(() => expect(document.activeElement).toBe(find()));

export const show = async (first: string | RegExp | null = /^Edit /) => {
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
	return {
		...view,
		client,
		again: () => view.rerender(page()),
		/** Leaves the page and comes back to it. */
		comeBack: async () => {
			view.unmount();
			render(page());
			await screen.findAllByRole("button", { name: /^Edit / });
		},
	};
};
/** Time for an answer to be drawn, and for the focus to follow it. */
export const pause = (ms = 60) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
/** The list is read again, as when the window gets the focus back. */
export const readAgain = async (client: QueryClient) => {
	await act(() => client.refetchQueries({ queryKey: ["list"] }));
	await pause();
};
/** The rows on screen. */
export const shown = () =>
	screen
		.getAllByRole("button", { name: /^Edit / })
		.map((b) => b.closest("li")?.getAttribute("data-block-id"))
		.join("");
export const toggle = (id: string) =>
	screen.getByRole("switch", { name: `Show Block ${id} on page` });
export const isOn = (id: string) => toggle(id).getAttribute("aria-checked") === "true";
export const edit = async (id: string) => {
	fireEvent.click(behind(`Edit Block ${id}`));
	await waitFor(() => expect(title().value).toBe(row(id)?.title));
};
export const title = () => screen.getByLabelText("Title (optional)") as HTMLInputElement;
export const type = (value: string) => fireEvent.change(title(), { target: { value } });
export const save = () => fireEvent.click(button("Save changes"));
export const saveAndAdd = () => press(button("Save and add to page"));
/** A divider's field is "Title (optional)", so the name is matched from its start. */
export const editorGone = () =>
	waitFor(() => expect(screen.queryAllByLabelText(/^Title/)).toHaveLength(0));
export const discardQuestion = () =>
	screen.findByRole("alertdialog", { name: "Close this block without saving?" });

export const menu = async (id: string, item: string | RegExp) => {
	press(button(`More actions for Block ${id}`));
	fireEvent.click(await screen.findByRole("menuitem", { name: item }));
	await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
};
export const askToDelete = async (id: string) => {
	await menu(id, "Delete");
	return within(await screen.findByRole("alertdialog", { name: `Delete "Block ${id}"?` }));
};
export const remove = async (id: string) =>
	press((await askToDelete(id)).getByText("Delete block"));

export type Shown = [
	text: string,
	options: { id?: unknown; action?: { label: string; onClick(): void } },
];
export const toasts = (kind: "success" | "info" | "error" = "success") =>
	(toast[kind].mock.calls as unknown as Shown[]).map(([text]) => text);
export const toastAction = (kind: "success" | "error" = "success") =>
	(toast[kind].mock.lastCall as unknown as Shown)[1].action;
export const statusTexts = () => screen.getAllByRole("status").map((line) => line.textContent);
export const failed = () => waitFor(() => expect(toasts("error")).toHaveLength(1));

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
afterEach(async () => {
	// Nothing on this page may use the browser's own question.
	expect(window.confirm).not.toHaveBeenCalled();
	// A toast counts down for up to 10 seconds and then calls toast.dismiss, in whichever test runs by then.
	for (const [, options] of [...toast.success.mock.calls, ...toast.info.mock.calls]) {
		(options as { onDismiss?(): void } | undefined)?.onDismiss?.();
	}
	const isEditorOpen = screen.queryAllByLabelText(/^Title/).length > 0;
	cleanup();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	Reflect.deleteProperty(Element.prototype, "getAnimations");
	// An open editor keeps its typed text for 100 ms, for the next editor of the same block.
	if (isEditorOpen) await new Promise((done) => setTimeout(done, 100));
});
