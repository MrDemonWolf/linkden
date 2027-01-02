import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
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

/** What the page's test files share: a small server, its mocks, and ways to find things. */

export interface Message {
	id: string;
	name: string;
	email: string;
	message: string;
	subject: string | null;
	isRead: boolean;
	blockId: string | null;
	createdAt: string;
	[detail: string]: unknown;
}
export interface ListInput {
	isRead?: boolean;
	blockId?: string;
	limit?: number;
	before?: { createdAt: string; id: string };
}

/** A small Inbox server. Each request is a mock, so a test can fail or delay one. */
const server = vi.hoisted(() => ({
	messages: [] as Message[],
	settings: {} as Record<string, string>,
	blocks: [] as { id: string; type: string; title: string; status: string; isEnabled: boolean }[],
	/** The owner's time zone, or undefined while it loads. */
	timeZone: "America/Chicago" as string | undefined,
	list: vi.fn(),
	count: vi.fn(),
	unreadCount: vi.fn(),
	get: vi.fn(),
	quota: vi.fn(),
	setRead: vi.fn(),
	markAllRead: vi.fn(),
	delete: vi.fn(),
	deleteMultiple: vi.fn(),
	getAll: vi.fn(),
	getSetting: vi.fn(),
	update: vi.fn(),
	listBlocks: vi.fn(),
	publication: vi.fn(),
	/** Raw calls, as `trpcClient` makes them. */
	call: (name: string) => (input?: unknown) =>
		(server as unknown as Record<string, (input?: unknown) => unknown>)[name]?.(input),
}));

vi.mock("@/utils/trpc", () => {
	const query = (path: string, fn: string) => {
		const key = path.split(".");
		return {
			queryOptions: (input?: unknown) => ({
				queryKey: input === undefined ? [key] : [key, { input }],
				queryFn: async () => server.call(fn)(input),
			}),
			queryKey: (input?: unknown) => (input === undefined ? [key] : [key, { input }]),
			pathKey: () => [key],
		};
	};
	const mutation = (fn: string) => ({
		mutationOptions: () => ({ mutationFn: async (input: unknown) => server.call(fn)(input) }),
	});
	return {
		trpc: {
			settings: {
				getAll: query("settings.getAll", "getAll"),
				get: query("settings.get", "getSetting"),
				update: mutation("update"),
				pathKey: () => [["settings"]],
			},
			blocks: { list: query("blocks.list", "listBlocks") },
			publication: { status: query("publication.status", "publication") },
			forms: {
				list: query("forms.list", "list"),
				count: query("forms.count", "count"),
				unreadCount: query("forms.unreadCount", "unreadCount"),
				get: query("forms.get", "get"),
				quota: query("forms.quota", "quota"),
				setRead: mutation("setRead"),
				markAllRead: mutation("markAllRead"),
				delete: mutation("delete"),
				deleteMultiple: mutation("deleteMultiple"),
			},
		},
		trpcClient: {
			forms: {
				list: { query: async (input: unknown) => server.call("list")(input) },
				count: { query: async (input: unknown) => server.call("count")(input) },
				unreadCount: { query: async () => server.call("unreadCount")() },
				get: { query: async (input: unknown) => server.call("get")(input) },
			},
		},
	};
});
vi.mock("@linkden/env/web", () => ({ env: { NEXT_PUBLIC_SITE_URL: "http://localhost:3101/" } }));
vi.mock("sonner", () => ({
	toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("next/navigation", async () => {
	const { useSyncExternalStore } = await import("react");
	return {
		usePathname: () => "/admin/inbox",
		// The router follows pushState, replaceState and Back.
		useSearchParams: () => {
			const search = useSyncExternalStore(
				(onChange) => {
					const { pushState, replaceState } = window.history;
					window.history.pushState = (...args) => {
						pushState.apply(window.history, args);
						onChange();
					};
					window.history.replaceState = (...args) => {
						replaceState.apply(window.history, args);
						onChange();
					};
					window.addEventListener("popstate", onChange);
					return () => {
						Object.assign(window.history, { pushState, replaceState });
						window.removeEventListener("popstate", onChange);
					};
				},
				() => window.location.search,
			);
			return new URLSearchParams(search);
		},
	};
});
vi.mock("@/components/admin/analytics/admin-time-zone", () => ({
	useAdminTimeZone: () => server.timeZone,
	formatInTimeZone: (value: string, timeZone: string, options: Intl.DateTimeFormatOptions) =>
		new Date(value).toLocaleString("en-US", { ...options, timeZone }),
}));

import { toast as mockedToast } from "sonner";
import { notify } from "@/lib/notify";
import InboxPage from "../page";

/** A test file that imports sonner itself could get it before the mock is set. */
export const toast = mockedToast;
export { server };

export const message = (id: string, name: string, extra: Partial<Message> = {}): Message => ({
	id,
	name,
	email: `${id}@example.com`,
	message: `Hello from ${name}`,
	phone: null,
	subject: null,
	company: null,
	whereMet: null,
	rating: null,
	attending: null,
	guests: null,
	blockId: null,
	blockTitle: null,
	isRead: true,
	createdAt: "2026-01-01T00:00:00.000Z",
	...extra,
});
/** Newest first, a minute apart. */
export const many = (count: number, extra: Partial<Message> = {}) =>
	Array.from({ length: count }, (_, i) =>
		message(`m${i + 1}`, `Sender ${i + 1}`, {
			createdAt: new Date(Date.UTC(2026, 0, 1) - i * 60_000).toISOString(),
			...extra,
		}),
	);
export const contactForm = (extra: Partial<(typeof server.blocks)[number]> = {}) => ({
	id: "form-1",
	type: "connect",
	title: "Contact",
	status: "published",
	isEnabled: true,
	...extra,
});

export const matching = ({ isRead, blockId }: ListInput = {}) =>
	server.messages.filter(
		(m) =>
			(isRead === undefined || m.isRead === isRead) &&
			(blockId === undefined || m.blockId === blockId),
	);

export function renderInbox(search = "") {
	window.history.replaceState(null, "", `/admin/inbox${search}`);
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	showInbox(client);
	return client;
}
/** After `cleanup()`: the person comes back to the Inbox, and the answers are still there. */
export const showInbox = (client: QueryClient) =>
	render(
		<QueryClientProvider client={client}>
			<InboxPage />
		</QueryClientProvider>,
	);

export const setPanes = (count: 1 | 2) =>
	vi.stubGlobal("matchMedia", () => ({
		matches: count === 2,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));

/** Rows by their sender. Asking a list of 100 for roles takes jsdom seconds. */
export const queryRow = (name: string) =>
	[...document.querySelectorAll<HTMLElement>("li button[data-message]")].find(
		(control) => control.closest("li")?.querySelector('[id$="-name"]')?.textContent === name,
	) ?? null;
export const row = (name: string) =>
	waitFor(() => {
		const found = queryRow(name);
		if (!found) throw new Error(`No row for ${name}`);
		return found;
	});
export const rowCount = () => document.querySelectorAll("li [data-message]").length;
export const rowNames = () =>
	[...document.querySelectorAll('li [id$="-name"]')].map((name) => name.textContent);
export const heading = (name: string) => screen.findByRole("heading", { level: 2, name });
export const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** By its words, for the long lists. A loading button also holds its other label. */
export const quickButton = (text: string) =>
	[...document.querySelectorAll("button")].find((control) =>
		control.textContent?.includes(text),
	) as HTMLElement;
export const errorToasts = () => vi.mocked(toast.error).mock.calls.map(([text]) => text);
export const startSelecting = async (...names: string[]) => {
	fireEvent.click(await screen.findByRole("button", { name: "Select messages" }));
	for (const name of names) {
		fireEvent.click(screen.getByRole("checkbox", { name: `Select message from ${name}` }));
	}
};
export const confirmDelete = async (title: string, label = "Delete message") => {
	const dialog = await screen.findByRole("alertdialog", { name: title });
	fireEvent.click(within(dialog).getByRole("button", { name: label }));
	return dialog;
};
/** Presses Mark all as read, and the same words in its question. */
export const markAllRead = async () => {
	fireEvent.click(quickButton("Mark all as read"));
	const dialog = await screen.findByRole("alertdialog", {
		name: /^Mark all messages .*as read\?$/,
	});
	fireEvent.click(within(dialog).getByRole("button", { name: "Mark all as read" }));
	return dialog;
};
/** Confirms a question whose answer is slow, waits until it can be closed, and closes it. */
export const closeSlow = async (opener: HTMLElement, title: string | RegExp, label: string) => {
	vi.useFakeTimers();
	try {
		fireEvent.click(opener);
		const dialog = screen.getByRole("alertdialog", { name: title });
		fireEvent.click(within(dialog).getByRole("button", { name: label }));
		await act(() => vi.advanceTimersByTimeAsync(20_500));
		fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
		await act(() => vi.advanceTimersByTimeAsync(500));
	} finally {
		vi.useRealTimers();
	}
};
/** The shell asks for the count every 30 seconds. */
export const pollUnread = async (client: QueryClient) => {
	const queryKey = [["forms", "unreadCount"]];
	// Until the first answer is there, asking again only joins the first request.
	await waitFor(() => expect(client.getQueriesData({ queryKey })[0]?.[1]).toBeDefined());
	await act(() => client.refetchQueries({ queryKey }));
};

/** Long enough for everything that is on its way to arrive. */
export const settle = (ms = 100) =>
	act(() => new Promise<void>((done) => void setTimeout(done, ms)));

// Lists of 120 rows are slow in jsdom, more so on a busy machine.
configure({ asyncUtilTimeout: 5_000 });
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
	setPanes(2);
	vi.stubGlobal("scrollTo", vi.fn());
	server.messages = [message("ada", "Ada Lovelace"), message("sam", "Sam")];
	server.settings = { contact_form_enabled: "true", branding_pp_url: "https://ada.test/privacy" };
	server.blocks = [contactForm()];
	server.timeZone = "America/Chicago";
	server.list.mockImplementation((input: ListInput) => {
		const rows = matching(input);
		const { before } = input;
		const start = before ? server.messages.findIndex((m) => m.id === before.id) : -1;
		const after = before
			? rows.filter((m) =>
					start >= 0 ? server.messages.indexOf(m) > start : m.createdAt < before.createdAt,
				)
			: rows;
		return after.slice(0, input.limit).map((m) => ({ ...m }));
	});
	server.count.mockImplementation((input: ListInput) => ({ total: matching(input).length }));
	server.unreadCount.mockImplementation(() => ({ count: matching({ isRead: false }).length }));
	server.get.mockImplementation(({ id }: { id: string }) => {
		const found = server.messages.find((m) => m.id === id);
		return found ? { ...found } : null;
	});
	server.quota.mockReturnValue({ limit: 7, reached: false, resetsAt: "2026-01-02T00:00:00.000Z" });
	server.setRead.mockImplementation(({ ids, isRead }: { ids: string[]; isRead: boolean }) => {
		for (const m of server.messages) if (ids.includes(m.id)) m.isRead = isRead;
	});
	server.markAllRead.mockImplementation((input?: { blockId?: string }) => {
		for (const m of matching(input)) m.isRead = true;
	});
	server.delete.mockImplementation(({ id }: { id: string }) => {
		server.messages = server.messages.filter((m) => m.id !== id);
	});
	server.deleteMultiple.mockImplementation(({ ids }: { ids: string[] }) => {
		server.messages = server.messages.filter((m) => !ids.includes(m.id));
	});
	server.getAll.mockImplementation(() => ({ ...server.settings }));
	server.getSetting.mockImplementation(({ key }: { key: string }) => ({
		key,
		value: server.settings[key],
	}));
	server.update.mockImplementation(({ key, value }: { key: string; value: string }) => {
		server.settings[key] = value;
	});
	server.listBlocks.mockImplementation(() => server.blocks);
	server.publication.mockReturnValue({ mode: "direct", available: false });
});
afterEach(() => {
	// A toast closes itself after 4 or 10 seconds, in whichever test runs by then.
	for (const shown of [toast.success, toast.info]) {
		for (const { value } of vi.mocked(shown).mock.results) notify.dismiss(value as string);
	}
	cleanup();
	vi.resetAllMocks();
	vi.unstubAllGlobals();
	window.history.replaceState(null, "", "/");
	delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
	focusManager.setFocused(undefined);
});
