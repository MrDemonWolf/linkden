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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface Message {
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
interface ListInput {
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

import { toast } from "sonner";
import InboxPage from "../page";

const LIMIT_TEXT =
	"Your page reached its limit of 7 messages a day. Visitors can write to you again on January 1 at 6:00 PM.";
const POLICY_TEXT =
	/Your form collects names and email addresses, but your page has no privacy policy\./;

const message = (id: string, name: string, extra: Partial<Message> = {}): Message => ({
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
const many = (count: number, extra: Partial<Message> = {}) =>
	Array.from({ length: count }, (_, i) =>
		message(`m${i + 1}`, `Sender ${i + 1}`, {
			createdAt: new Date(Date.UTC(2026, 0, 1) - i * 60_000).toISOString(),
			...extra,
		}),
	);
const contactForm = (extra: Partial<(typeof server.blocks)[number]> = {}) => ({
	id: "form-1",
	type: "connect",
	title: "Contact",
	status: "published",
	isEnabled: true,
	...extra,
});

const matching = ({ isRead, blockId }: ListInput = {}) =>
	server.messages.filter(
		(m) =>
			(isRead === undefined || m.isRead === isRead) &&
			(blockId === undefined || m.blockId === blockId),
	);

function renderInbox(search = "") {
	window.history.replaceState(null, "", `/admin/inbox${search}`);
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	render(
		<QueryClientProvider client={client}>
			<InboxPage />
		</QueryClientProvider>,
	);
	return client;
}

const setPanes = (count: 1 | 2) =>
	vi.stubGlobal("matchMedia", () => ({
		matches: count === 2,
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));

/** Rows by their sender. Asking a list of 100 for roles takes jsdom seconds. */
const queryRow = (name: string) =>
	[...document.querySelectorAll<HTMLElement>("li button[data-message]")].find(
		(control) => control.closest("li")?.querySelector('[id$="-name"]')?.textContent === name,
	) ?? null;
const row = (name: string) =>
	waitFor(() => {
		const found = queryRow(name);
		if (!found) throw new Error(`No row for ${name}`);
		return found;
	});
const rowCount = () => document.querySelectorAll("li [data-message]").length;
const rowNames = () =>
	[...document.querySelectorAll('li [id$="-name"]')].map((name) => name.textContent);
const heading = (name: string) => screen.findByRole("heading", { level: 2, name });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** By its words, for the long lists. A loading button also holds its other label. */
const quickButton = (text: string) =>
	[...document.querySelectorAll("button")].find((control) =>
		control.textContent?.includes(text),
	) as HTMLElement;
const errorToasts = () => vi.mocked(toast.error).mock.calls.map(([text]) => text);
const startSelecting = async (...names: string[]) => {
	fireEvent.click(await screen.findByRole("button", { name: "Select messages" }));
	for (const name of names) {
		fireEvent.click(screen.getByRole("checkbox", { name: `Select message from ${name}` }));
	}
};
const confirmDelete = async (title: string, label = "Delete message") => {
	const dialog = await screen.findByRole("alertdialog", { name: title });
	fireEvent.click(within(dialog).getByRole("button", { name: label }));
	return dialog;
};
/** The shell asks for the count every 30 seconds. */
const pollUnread = (client: QueryClient) =>
	act(() => client.refetchQueries({ queryKey: [["forms", "unreadCount"]] }));

/** Long enough for everything that is on its way to arrive. */
const settle = (ms = 100) => act(() => new Promise<void>((done) => void setTimeout(done, ms)));
/** As in a browser: a closing dialog stays in the page until its fade is done. */
const withFade = () => {
	Element.prototype.getAnimations = function () {
		if (!this.closest('[role="alertdialog"]')) return [];
		const finished = new Promise<void>((done) => void setTimeout(done, 120));
		const timing = { endTime: 120, iterations: 1 };
		const effect = { target: this, getComputedTiming: () => timing, getTiming: () => timing };
		return [{ finished, pending: false, playState: "running", effect }] as never;
	};
};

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
	server.update.mockImplementation(({ key, value }: { key: string; value: string }) => {
		server.settings[key] = value;
	});
	server.listBlocks.mockImplementation(() => server.blocks);
	server.publication.mockReturnValue({ mode: "direct", available: false });
});
afterEach(() => {
	cleanup();
	vi.resetAllMocks();
	vi.unstubAllGlobals();
	window.history.replaceState(null, "", "/");
	delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
	focusManager.setFocused(undefined);
});

describe("opening a message", () => {
	it("shows a message from its start, wherever the last one was left", async () => {
		renderInbox();
		fireEvent.click(await row("Ada Lovelace"));
		await heading("Ada Lovelace");
		const card = document.querySelector('[data-pane] [data-slot="card"]') as HTMLElement;
		const scrollTo = vi.fn();
		card.scrollTo = scrollTo as never;
		fireEvent.click(button("Mark as unread"));
		await settle();
		expect(scrollTo).not.toHaveBeenCalled();
		fireEvent.click(await row("Sam"));
		await heading("Sam");
		expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
	});

	it("marks it read once, at once, and leaves it alone after Mark as unread", async () => {
		server.messages[0] = message("ada", "Ada Lovelace", { isRead: false });
		let answer = () => {};
		const save = server.setRead.getMockImplementation() as (input: unknown) => void;
		server.setRead.mockImplementationOnce(
			(input) =>
				new Promise<void>((done) => {
					answer = () => done(save(input));
				}),
		);
		renderInbox();
		fireEvent.click(await row("Ada Lovelace"));
		await heading("Ada Lovelace");
		// Not a word of "unread" while the request is still running.
		expect(button("Mark as unread")).toBeTruthy();
		expect(button("Ada Lovelace")).toHaveAttribute("aria-current", "true");
		await act(async () => answer());
		fireEvent.click(button("Mark as unread"));
		expect(await screen.findByRole("button", { name: "Mark as read" })).toBeTruthy();
		await waitFor(() => expect(server.setRead).toHaveBeenCalledTimes(2));
		expect(server.setRead.mock.calls.map(([input]) => input)).toEqual([
			{ ids: ["ada"], isRead: true },
			{ ids: ["ada"], isRead: false },
		]);
	});

	it("puts the unread state back and says so when marking fails", async () => {
		server.messages[0] = message("ada", "Ada Lovelace", { isRead: false });
		server.setRead.mockRejectedValue(new Error("no"));
		renderInbox();
		fireEvent.click(await row("Ada Lovelace"));
		await waitFor(() =>
			expect(errorToasts()).toEqual(["Couldn't mark the message as read. Try again."]),
		);
		expect(button("Ada Lovelace unread")).toBeTruthy();
		expect(server.setRead).toHaveBeenCalledOnce();
	});

	it("does not read out a sender's initials", async () => {
		renderInbox();
		const ada = await row("Ada Lovelace");
		fireEvent.click(ada);
		await heading("Ada Lovelace");
		expect(ada).toHaveAccessibleName("Ada Lovelace");
		const circles = screen.getAllByText("AL");
		expect(circles).toHaveLength(2);
		for (const circle of circles) {
			expect(circle).toHaveAttribute("aria-hidden", "true");
			expect(circle).toHaveClass("bg-muted", "text-muted-foreground");
		}
	});

	it("shows sender, actions, message and details in that order", async () => {
		server.messages = [
			message("ada", "Ada", { subject: "Hi&bcc=x@evil.com", whereMet: "Berlin", guests: 2 }),
		];
		renderInbox("?message=ada");
		const name = await heading("Ada");
		const reply = screen.getByRole("link", { name: "Reply" });
		expect(reply).toHaveAttribute(
			"href",
			"mailto:ada@example.com?subject=Re%3A%20Hi%26bcc%3Dx%40evil.com",
		);
		const text = document.querySelector("[data-message-text]") as HTMLElement;
		const parts = [name, reply, button("Mark as unread"), text, screen.getByText("Where you met")];
		for (const [i, part] of parts.slice(1).entries()) {
			expect(
				(parts[i] as HTMLElement).compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
		}
		for (const part of [name, text]) {
			expect(part).toHaveAttribute("dir", "auto");
			expect(part?.className).not.toMatch(/truncate|line-clamp/);
		}
		const address = screen.getByText("ada@example.com");
		expect(address).toHaveAttribute("dir", "ltr");
		expect(address.className).not.toMatch(/truncate|line-clamp/);
		expect(address.closest("a")).toBeNull();
		expect(reply).toHaveAccessibleDescription(
			"Reply opens your email app, and you send your answer from there. If nothing opens, copy the email address above.",
		);
		expect(text).toHaveClass("max-w-[50ch]");
		expect(screen.queryByText("Rating")).toBeNull();
	});

	it("asks for a message when none is open, and for a choice in select mode", async () => {
		renderInbox();
		await row("Sam");
		expect(screen.getByText("Select a message to read it.")).toBeTruthy();
		await startSelecting();
		expect(screen.getByText("Choose messages to mark or delete.")).toBeTruthy();
		fireEvent.click(button("Done"));
		expect(screen.getByText("Select a message to read it.")).toBeTruthy();
	});

	it("copies the address, and says so when it can't", async () => {
		const writeText = vi
			.fn()
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new Error("no"));
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		renderInbox("?message=sam");
		await heading("Sam");
		fireEvent.click(button("Copy email address"));
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Email address copied", expect.anything()),
		);
		expect(writeText).toHaveBeenCalledWith("sam@example.com");
		fireEvent.click(button("Copy email address"));
		await waitFor(() =>
			expect(errorToasts()).toEqual([
				"Couldn't copy. Select the email address and copy it yourself.",
			]),
		);
	});

	it.each([
		["+1 (555) 010-0100", "tel:+15550100100"],
		["*21*5550100#", undefined],
		["555 0100 ext 5", undefined],
		["ask me", undefined],
	])("links a phone number, and only a phone number: %s", async (phone, href) => {
		server.messages = [message("ada", "Ada", { phone })];
		renderInbox("?message=ada");
		await heading("Ada");
		expect(screen.getByText(phone).closest("a")?.getAttribute("href")).toBe(href);
		expect(button("Copy phone number")).toBeTruthy();
	});

	it("keeps the times true while nothing else changes", async () => {
		vi.useFakeTimers({ now: new Date("2026-01-01T00:05:00.000Z") });
		try {
			renderInbox();
			await act(() => vi.advanceTimersByTimeAsync(100));
			const time = () => queryRow("Sam")?.closest("li")?.querySelector("time")?.textContent;
			expect(time()).toBe("5 min ago");
			await act(() => vi.advanceTimersByTimeAsync(60_000));
			expect(time()).toBe("6 min ago");
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("a read state under a filter", () => {
	beforeEach(() => {
		server.messages = [
			message("ada", "Ada", { isRead: false }),
			message("sam", "Sam", { isRead: false }),
		];
	});

	it("keeps the message in its place, in its new state, until the filter changes", async () => {
		renderInbox("?filter=unread");
		fireEvent.click(await row("Ada"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		await waitFor(() => expect(queryRow("Ada")).toHaveAccessibleName("Ada"));
		expect(rowNames()).toEqual(["Ada", "Sam"]);
		expect(server.list).toHaveBeenCalledOnce();

		fireEvent.click(button(/^Read$/));
		await waitFor(() => expect(rowNames()).toEqual(["Ada"]));
		fireEvent.click(button(/^Unread/));
		await waitFor(() => expect(rowNames()).toEqual(["Sam"]));
	});

	it("puts the old state back in the same row when marking fails", async () => {
		server.setRead.mockRejectedValue(new Error("no"));
		renderInbox("?filter=unread");
		fireEvent.click(await row("Ada"));
		await waitFor(() => expect(errorToasts()).toHaveLength(1));
		expect(rowNames()).toEqual(["Ada", "Sam"]);
		expect(button("Ada unread")).toBeTruthy();
	});

	it("keeps the open message when a refresh takes its row away", async () => {
		const client = renderInbox("?filter=unread");
		fireEvent.click(await row("Ada"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		await waitFor(() => expect(rowNames()).toEqual(["Sam"]));
		expect(await heading("Ada")).toBeTruthy();
	});

	it("moves focus to the next row when a refresh removes the one that has it", async () => {
		const client = renderInbox("?filter=unread");
		(await row("Ada")).focus();
		(server.messages[0] as Message).isRead = true;
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		await waitFor(() => expect(rowNames()).toEqual(["Sam"]));
		await waitFor(() => expect(button("Sam unread")).toHaveFocus());
	});

	it("moves focus to the empty heading when the last row goes", async () => {
		server.messages.length = 1;
		const client = renderInbox("?filter=unread");
		(await row("Ada")).focus();
		server.messages = [];
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		await waitFor(async () => expect(await heading("No unread messages")).toHaveFocus());
	});

	it("leaves focus alone when the last row goes while it is somewhere else", async () => {
		server.messages.length = 1;
		const client = renderInbox("?filter=unread");
		(await row("Ada")).focus();
		button(/^Unread/).focus();
		server.messages = [];
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		await heading("No unread messages");
		expect(button(/^Unread/)).toHaveFocus();
	});
});

describe("a linked message", () => {
	it("opens past the loaded rows with one request and leaves the list alone", async () => {
		server.messages = many(60, { isRead: false });
		renderInbox("?message=m60");
		await heading("Sender 60");
		await waitFor(() =>
			expect(server.setRead).toHaveBeenCalledExactlyOnceWith({ ids: ["m60"], isRead: true }),
		);
		expect(server.get).toHaveBeenCalledExactlyOnceWith({ id: "m60" });
		expect(server.list).toHaveBeenCalledOnce();
		expect(rowCount()).toBe(50);
	});

	it("does not ask for a message that is in the list", async () => {
		renderInbox("?message=sam");
		await heading("Sam");
		expect(server.get).not.toHaveBeenCalled();
	});

	it("says when it is gone and offers the list", async () => {
		renderInbox("?message=gone&filter=read");
		expect(await heading("This message isn't here anymore")).toBeTruthy();
		fireEvent.click(button("Show all messages"));
		expect(window.location.search).toBe("");
		expect(screen.queryByText("This message isn't here anymore")).toBeNull();
		await waitFor(() => expect(button("Ada Lovelace")).toHaveFocus());
	});

	it("says a message with an impossible id is gone, without asking", async () => {
		renderInbox(`?message=${"x".repeat(101)}`);
		expect(await heading("This message isn't here anymore")).toBeTruthy();
		await row("Sam");
		expect(server.get).not.toHaveBeenCalled();
	});

	it("shows a failed read in the message pane", async () => {
		server.get.mockRejectedValueOnce(new Error("no"));
		renderInbox("?message=other");
		server.messages.push(message("other", "Otto"));
		expect(await screen.findByText("Couldn't load this message")).toBeTruthy();
		// The list had loaded before Otto was added.
		fireEvent.click(button("Try again"));
		expect(await heading("Otto")).toBeTruthy();
	});
});

describe("one pane at a time", () => {
	beforeEach(() => setPanes(1));

	it("adds a step to the address, and Back returns to the same row and scroll position", async () => {
		renderInbox();
		const sam = await row("Sam");
		vi.stubGlobal("scrollY", 640);
		fireEvent.click(sam);
		expect(window.location.search).toBe("?message=sam");
		await waitFor(() => expect(screen.getByRole("heading", { level: 2 })).toHaveFocus());
		act(() => window.history.back());
		await waitFor(() => expect(window.location.search).toBe(""));
		await waitFor(() => expect(button("Sam")).toHaveFocus());
		expect(window.scrollTo).toHaveBeenLastCalledWith(0, 640);
	});

	it("does the same from Back to Inbox", async () => {
		renderInbox();
		fireEvent.click(await row("Sam"));
		const steps = window.history.length;
		fireEvent.click(await screen.findByRole("button", { name: "Back to Inbox" }));
		await waitFor(() => expect(button("Sam")).toHaveFocus());
		expect(window.location.search).toBe("");
		expect(window.history.length).toBe(steps);
	});

	it("replaces the address of a linked message and goes to its row", async () => {
		renderInbox("?message=sam");
		const back = vi.spyOn(window.history, "back");
		fireEvent.click(await screen.findByRole("button", { name: "Back to Inbox" }));
		expect(back).not.toHaveBeenCalled();
		back.mockRestore();
		await waitFor(() => expect(button("Sam")).toHaveFocus());
	});

	it("goes to the page heading when that row is not loaded", async () => {
		server.messages = many(60);
		renderInbox("?message=m60");
		await heading("Sender 60");
		fireEvent.click(button("Back to Inbox"));
		await waitFor(() =>
			expect(screen.getByRole("heading", { level: 1, name: "Inbox" })).toHaveFocus(),
		);
	});

	it("goes to the heading of a message that is gone", async () => {
		renderInbox();
		await row("Sam");
		act(() => window.history.pushState(null, "", "?message=gone"));
		await waitFor(async () =>
			expect(await heading("This message isn't here anymore")).toHaveFocus(),
		);
	});

	it("keeps focus on something visible when the window gets narrower or wider", async () => {
		let isWide = true;
		const listeners = new Set<() => void>();
		vi.stubGlobal("matchMedia", () => ({
			get matches() {
				return isWide;
			},
			addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
			removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
		}));
		const resize = (wide: boolean) =>
			act(() => {
				isWide = wide;
				for (const listener of [...listeners]) listener();
			});
		renderInbox("?message=sam");
		const name = await heading("Sam");
		(await row("Sam")).focus();
		resize(false);
		await waitFor(() => expect(name).toHaveFocus());
		button("Back to Inbox").focus();
		resize(true);
		await waitFor(() => expect(name).toHaveFocus());
		button("Delete").focus();
		resize(false);
		expect(button("Delete")).toHaveFocus();
	});

	it("goes back to the list after a delete, with focus on the next row", async () => {
		server.messages.push(message("zoe", "Zoe"));
		renderInbox();
		fireEvent.click(await row("Sam"));
		await heading("Sam");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(window.location.search).toBe(""));
		await waitFor(() => expect(button("Zoe")).toHaveFocus());
		expect(queryRow("Sam")).toBeNull();
	});
});

describe("older messages", () => {
	it("lets the buttons of the list wrap", async () => {
		server.messages = many(60);
		const client = renderInbox();
		await row("Sender 50");
		server.messages.unshift(message("new", "Nia", { isRead: false }));
		await pollUnread(client);
		await screen.findByRole("button", { name: "Show new messages" });
		for (const name of ["Load older messages", "Show new messages"]) {
			const control = quickButton(name);
			expect(control).toHaveClass("h-auto", "max-w-full", "whitespace-normal");
			expect(control).not.toHaveClass("whitespace-nowrap");
		}
	});

	it("asks for 51, shows 50, and starts after the last one loaded", async () => {
		server.messages = many(120);
		renderInbox();
		await row("Sender 50");
		expect(server.list.mock.calls[0]?.[0]).toEqual({ limit: 51 });
		expect(queryRow("Sender 51")).toBeNull();
		expect(screen.getByText("Showing 50 of 120")).toHaveAttribute("role", "status");

		const more = quickButton("Load older messages");
		more.focus();
		// Someone writes meanwhile: a count of rows would now show message 50 twice.
		server.messages.unshift(message("new", "New"));
		fireEvent.click(more);
		await row("Sender 100");
		expect(server.list.mock.lastCall?.[0]).toEqual({
			limit: 51,
			before: { id: "m50", createdAt: server.messages[50]?.createdAt },
		});
		expect(rowNames()).toEqual(many(100).map((m) => m.name));
		expect(more).toHaveFocus();
		expect(screen.getByText("Showing 100 of 120")).toBeTruthy();
	});

	it("skips none when a loaded message leaves the Unread filter", async () => {
		server.messages = many(70, { isRead: false });
		renderInbox("?filter=unread");
		fireEvent.click(await row("Sender 3"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 70");
		expect(rowNames()).toEqual(many(70).map((m) => m.name));
	});

	it("ends with the status line, and focus on the first message added", async () => {
		server.messages = many(60, { isRead: false });
		renderInbox();
		await row("Sender 50");
		const more = quickButton("Load older messages");
		more.focus();
		fireEvent.click(more);
		await waitFor(() => expect(queryRow("Sender 51")).toHaveFocus());
		expect(quickButton("Load older messages")).toBeUndefined();
		expect(screen.getByText("Showing all 60 messages")).toHaveAttribute("role", "status");
		expect(window.location.search).toBe("");
		expect(server.setRead).not.toHaveBeenCalled();
	});

	it("leaves focus alone when it is somewhere else", async () => {
		server.messages = many(60);
		renderInbox();
		const first = await row("Sender 1");
		fireEvent.click(quickButton("Load older messages"));
		first.focus();
		await row("Sender 60");
		expect(first).toHaveFocus();
	});

	it("keeps the rows and the button when a page fails", async () => {
		server.messages = many(60);
		renderInbox();
		await row("Sender 50");
		server.list.mockRejectedValueOnce(new Error("no"));
		const more = quickButton("Load older messages");
		more.focus();
		fireEvent.click(more);
		expect(await screen.findByText("Couldn't load older messages")).toBeTruthy();
		expect(more).toHaveTextContent("Try again");
		expect(more).toHaveFocus();
		expect(rowCount()).toBe(50);
		fireEvent.click(more);
		await row("Sender 60");
	});

	it("starts again when the filter changes, and shows no line for a list without older ones", async () => {
		server.messages = many(120, { isRead: false });
		renderInbox();
		await row("Sender 1");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 100");
		fireEvent.click(button(/^Unread/));
		await row("Sender 1");
		await waitFor(() => expect(rowCount()).toBe(50));
		fireEvent.click(button(/^All$/));
		await waitFor(() => expect(rowCount()).toBe(50));
		cleanup();

		server.messages = many(50);
		renderInbox();
		await row("Sender 50");
		expect(quickButton("Load older messages")).toBeUndefined();
		expect(screen.queryByText(/^Showing/)).toBeNull();
	});
});

describe("new messages", () => {
	it("wait for the button: nothing changes before it is pressed", async () => {
		const client = renderInbox();
		fireEvent.click(await row("Sam"));
		await startSelecting("Ada Lovelace");
		server.messages.unshift(message("new", "Nia", { isRead: false }));
		await pollUnread(client);
		const show = await screen.findByRole("button", { name: "Show new messages" });
		expect(rowNames()).toEqual(["Ada Lovelace", "Sam"]);
		expect(await heading("Sam")).toBeTruthy();
		expect(screen.getByText("1 of 2 selected")).toBeTruthy();
		// The newest message is asked for alone; the list itself is not loaded again.
		expect(server.list.mock.calls.filter(([input]) => input.limit === 51)).toHaveLength(1);

		fireEvent.click(show);
		await waitFor(() => expect(rowNames()).toEqual(["Nia", "Ada Lovelace", "Sam"]));
		await waitFor(() =>
			expect(screen.getByRole("checkbox", { name: "Select message from Nia" })).toHaveFocus(),
		);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
	});

	it.each(["", "?filter=unread"])("arrive in an empty list too (%s)", async (search) => {
		server.messages = [];
		const client = renderInbox(search);
		await heading(search ? "No unread messages" : "No messages yet");
		server.messages = [message("new", "Nia", { isRead: false })];
		await pollUnread(client);
		const show = await screen.findByRole("button", { name: "Show new messages" });
		expect(screen.getByText("New messages arrived.")).toHaveAttribute("role", "status");
		show.focus();
		fireEvent.click(show);
		await waitFor(() => expect(button("Nia unread")).toHaveFocus());
	});

	it("are noticed when the first count failed", async () => {
		server.unreadCount.mockRejectedValueOnce(new Error("no"));
		const client = renderInbox();
		await row("Sam");
		server.messages.unshift(message("new", "Nia", { isRead: false }));
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"], "newest"] }));
		expect(await screen.findByRole("button", { name: "Show new messages" })).toBeTruthy();
	});

	it("are not the messages marked unread here", async () => {
		const client = renderInbox("?message=sam");
		await heading("Sam");
		fireEvent.click(button("Mark as unread"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		await pollUnread(client);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
	});

	it("are noticed after some were read somewhere else", async () => {
		server.messages = many(3, { isRead: false });
		const client = renderInbox();
		await row("Sender 1");
		for (const m of server.messages) m.isRead = true;
		await pollUnread(client);
		// The list is loaded again first: a refresh for that may show what is new without the button.
		await waitFor(() => expect(button("Sender 1")).toBeTruthy());
		server.messages.unshift(message("new", "Nia", { isRead: false }));
		await pollUnread(client);
		expect(await screen.findByRole("button", { name: "Show new messages" })).toBeTruthy();
	});
});

describe("select mode", () => {
	it("keeps the place of the longest count", async () => {
		renderInbox();
		await row("Sam");
		const count = document.querySelector("[data-longest]");
		expect(count).toHaveAttribute("data-longest", "2 of 2 selected");
		expect(count?.querySelector('[role="status"]')).toHaveTextContent("");
		await startSelecting("Sam");
		expect(screen.getByText("1 of 2 selected").parentElement).toBe(count);
	});

	it("selects with a click on the row, and opens nothing until Done", async () => {
		server.messages = many(3, { isRead: false });
		renderInbox();
		await startSelecting();
		expect(screen.getByRole("checkbox", { name: "Select all shown" })).toHaveFocus();
		const [first] = screen.getAllByRole("listitem");
		fireEvent.click(first?.querySelector("label") as HTMLElement);
		expect(screen.getByText("1 of 3 selected")).toHaveAttribute("role", "status");
		expect(screen.getByRole("checkbox", { name: "Select all shown" })).toHaveAttribute(
			"aria-checked",
			"mixed",
		);
		expect(window.location.search).toBe("");
		expect(server.setRead).not.toHaveBeenCalled();

		fireEvent.click(button("Done"));
		await waitFor(() => expect(button("Select messages")).toHaveFocus());
		fireEvent.click(button("Sender 1 unread"));
		await heading("Sender 1");
	});

	it("leaves on Escape", async () => {
		renderInbox();
		await startSelecting("Sam");
		fireEvent.keyDown(screen.getByRole("checkbox", { name: "Select message from Sam" }), {
			key: "Escape",
		});
		await waitFor(() => expect(button("Select messages")).toHaveFocus());
		expect(screen.queryByRole("checkbox", { name: /^Select message from/ })).toBeNull();
	});

	it("marks in groups of 100, one after the other", async () => {
		server.messages = many(120, { isRead: false });
		renderInbox();
		await row("Sender 1");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 100");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 120");
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		let answer = () => {};
		const save = server.setRead.getMockImplementation() as (input: unknown) => void;
		server.setRead.mockImplementationOnce(
			(input) =>
				new Promise<void>((done) => {
					answer = () => done(save(input));
				}),
		);
		fireEvent.click(button("Mark as read"));
		await waitFor(() => expect(server.setRead).toHaveBeenCalledOnce());
		expect(server.setRead.mock.calls[0]?.[0].ids).toHaveLength(100);
		await act(async () => answer());
		await waitFor(() => expect(server.setRead).toHaveBeenCalledTimes(2));
		expect(server.setRead.mock.calls[1]?.[0].ids).toHaveLength(20);
		await waitFor(() => expect(screen.getByText("0 of 120 selected")).toBeTruthy());
	});

	it("keeps the rest selected when a later group fails", async () => {
		server.messages = many(120, { isRead: false });
		renderInbox();
		await row("Sender 1");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 100");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 120");
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		const save = server.setRead.getMockImplementation() as (input: unknown) => void;
		server.setRead.mockImplementationOnce(save).mockRejectedValueOnce(new Error("no"));
		fireEvent.click(button("Mark as read"));
		await waitFor(() => expect(errorToasts()).toEqual(["Couldn't mark all of them. Try again."]));
		expect(await screen.findByText("20 of 120 selected")).toBeTruthy();

		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		expect(screen.getByText("120 of 120 selected")).toBeTruthy();
		const remove = server.deleteMultiple.getMockImplementation() as (input: unknown) => void;
		server.deleteMultiple.mockImplementationOnce(remove).mockRejectedValueOnce(new Error("no"));
		fireEvent.click(button("Delete"));
		const dialog = await confirmDelete("Delete 120 messages?", "Delete messages");
		expect(
			await within(dialog).findByText(
				"Couldn't delete all of them. The ones left are still in the list.",
			),
		).toBeTruthy();
		expect(server.deleteMultiple.mock.calls.map(([input]) => input.ids.length)).toEqual([100, 20]);
		expect(within(dialog).getByRole("heading")).toHaveTextContent("Delete 20 messages?");
	});

	it.each([
		[["Ada Lovelace"], "Couldn't mark the message as unread. Try again."],
		[["Ada Lovelace", "Sam"], "Couldn't mark the messages as unread. Try again."],
	])("names a failure for %s", async (names, text) => {
		server.setRead.mockRejectedValue(new Error("no"));
		renderInbox();
		await startSelecting(...names);
		fireEvent.click(button("Mark as unread"));
		await waitFor(() => expect(errorToasts()).toEqual([text]));
		expect(screen.getByText(`${names.length} of 2 selected`)).toBeTruthy();
	});
});

describe("deleting", () => {
	it("opens the next message, with focus on its row", async () => {
		server.messages.push(message("zoe", "Zoe", { isRead: false }));
		renderInbox("?message=sam");
		await heading("Sam");
		fireEvent.click(button("Delete"));
		const dialog = await confirmDelete("Delete this message?");
		expect(dialog).toHaveTextContent("It's from \u2068Sam\u2069. You can't get it back.");
		await heading("Zoe");
		await waitFor(() => expect(button("Zoe")).toHaveFocus());
		expect(window.location.search).toBe("?message=zoe");
		expect(server.delete).toHaveBeenCalledExactlyOnceWith({ id: "sam" });
	});

	it("does not let a name turn the question around", async () => {
		server.messages = [message("ada", "Ada\u202E\u2069evil")];
		renderInbox("?message=ada");
		await heading("Adaevil");
		fireEvent.click(button("Delete"));
		const dialog = await screen.findByRole("alertdialog", { name: "Delete this message?" });
		expect(dialog).toHaveTextContent("It's from \u2068Adaevil\u2069. You can't get it back.");
	});

	it("opens the one before when it was the last, then the empty heading has focus", async () => {
		renderInbox("?message=sam");
		await heading("Sam");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await heading("Ada Lovelace");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(async () => expect(await heading("No messages yet")).toHaveFocus());
		expect(window.location.search).toBe("");
	});

	it("opens nothing after a linked message that was not loaded", async () => {
		server.messages = many(60);
		renderInbox("?message=m60");
		await heading("Sender 60");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(queryRow("Sender 1")).toHaveFocus());
		expect(window.location.search).toBe("");
		expect(screen.getByText("Select a message to read it.")).toBeTruthy();
		expect(screen.getByText("Showing 50 of 59")).toBeTruthy();
	});

	it("keeps a failure in the dialog", async () => {
		server.delete.mockRejectedValue(new Error("no"));
		renderInbox("?message=sam");
		await heading("Sam");
		button("Delete").focus();
		fireEvent.click(button("Delete"));
		const dialog = await confirmDelete("Delete this message?");
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Couldn't delete the message. Try again.",
		);
		expect(toast.error).not.toHaveBeenCalled();
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(button("Delete")).toHaveFocus());
	});

	it("can be closed after 20 seconds, and a late answer opens nothing", async () => {
		let answer = () => {};
		server.delete.mockImplementation(() => {
			server.messages = server.messages.filter((m) => m.id !== "ada");
			return new Promise<void>((done) => (answer = done));
		});
		renderInbox("?message=ada");
		await heading("Ada Lovelace");
		vi.useFakeTimers();
		try {
			fireEvent.click(button("Delete"));
			const dialog = screen.getByRole("alertdialog", { name: "Delete this message?" });
			fireEvent.click(within(dialog).getByRole("button", { name: "Delete message" }));
			await act(() => vi.advanceTimersByTimeAsync(20_500));
			fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
			await act(() => vi.advanceTimersByTimeAsync(500));
			expect(screen.queryByRole("alertdialog")).toBeNull();
			await act(async () => answer());
			await act(() => vi.advanceTimersByTimeAsync(500));
		} finally {
			vi.useRealTimers();
		}
		expect(queryRow("Ada Lovelace")).toBeNull();
		expect(await heading("This message isn't here anymore")).toBeTruthy();
	});

	it("does not hold the next question while the first delete runs", async () => {
		server.delete.mockImplementationOnce(() => new Promise(() => {}));
		renderInbox("?message=ada");
		await heading("Ada Lovelace");
		vi.useFakeTimers();
		try {
			fireEvent.click(button("Delete"));
			const dialog = screen.getByRole("alertdialog");
			fireEvent.click(within(dialog).getByRole("button", { name: "Delete message" }));
			await act(() => vi.advanceTimersByTimeAsync(20_500));
			fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
			await act(() => vi.advanceTimersByTimeAsync(500));
		} finally {
			vi.useRealTimers();
		}
		fireEvent.click(button("Sam"));
		await heading("Sam");
		fireEvent.click(button("Delete"));
		const dialog = await screen.findByRole("alertdialog", { name: "Delete this message?" });
		expect(within(dialog).getByRole("button", { name: "Delete message" })).not.toHaveAttribute(
			"aria-busy",
			"true",
		);
	});

	it("uses the form for one, or for many", async () => {
		renderInbox();
		await startSelecting("Ada Lovelace");
		fireEvent.click(button("Delete"));
		const one = await screen.findByRole("alertdialog", { name: "Delete 1 message?" });
		expect(one).toHaveTextContent("You can't get it back.");
		expect(within(one).getByRole("button", { name: "Delete message" })).toBeTruthy();
		fireEvent.click(within(one).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		fireEvent.click(screen.getByRole("checkbox", { name: "Select message from Sam" }));
		fireEvent.click(button("Delete"));
		const both = await confirmDelete("Delete 2 messages?", "Delete messages");
		expect(both).toHaveTextContent("You can't get them back.");
		expect(await heading("No messages yet")).toBeTruthy();
		await waitFor(() => expect(screen.getByText("No messages yet")).toHaveFocus());
	});

	it("goes on with older messages when all the loaded ones are gone", async () => {
		server.messages = many(55);
		renderInbox();
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete 50 messages?", "Delete messages");
		await waitFor(() => expect(rowNames()).toHaveLength(5));
		expect(screen.queryByText("No messages yet")).toBeNull();
		await waitFor(() =>
			expect(screen.getByRole("checkbox", { name: "Select message from Sender 51" })).toHaveFocus(),
		);
	});
});

describe("Accept messages", () => {
	const accept = () => screen.getByRole("switch", { name: "Accept messages" });

	it("is the header's one action and says that it saves by itself", async () => {
		renderInbox();
		await row("Sam");
		const header = document.querySelector("header") as HTMLElement;
		expect(within(header).getAllByRole("switch")).toEqual([accept()]);
		expect(within(header).queryByRole("button")).toBeNull();
		expect(accept()).toHaveAccessibleDescription(
			"Visitors can write to you. Takes effect right away.",
		);
		fireEvent.click(accept());
		expect(accept()).toHaveAccessibleDescription(
			"Visitors can't write to you. Messages you already have stay here. Takes effect right away.",
		);
	});

	it("names the way to a hidden form while there are messages", async () => {
		server.blocks = [contactForm({ isEnabled: false })];
		renderInbox();
		await row("Sam");
		await waitFor(() =>
			expect(accept()).toHaveAccessibleDescription(
				"Your contact form is hidden. Show it on your page so people can write to you. Go to your blocks",
			),
		);
		expect(screen.getByRole("link", { name: "Go to your blocks" })).toHaveAttribute(
			"href",
			"/admin/links",
		);
		cleanup();
		// The empty state has that button itself.
		server.messages = [];
		renderInbox();
		await heading("Your contact form is hidden");
		expect(screen.getAllByRole("link", { name: "Go to your blocks" })).toHaveLength(1);
	});

	it("asks for the hidden form to be shown, not for a second one", async () => {
		server.settings.contact_form_enabled = "false";
		server.blocks = [contactForm({ status: "draft" })];
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(accept()).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept());
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith(
				"Messages are on. Show your contact form so people can write to you.",
				expect.anything(),
			),
		);
	});

	it("changes at once, saves, and says what visitors can do", async () => {
		renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		expect(accept()).not.toBeChecked();
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Visitors can't write to you", expect.anything()),
		);
		expect(server.update).toHaveBeenCalledWith({ key: "contact_form_enabled", value: "false" });
		fireEvent.click(accept());
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Visitors can write to you", expect.anything()),
		);
	});

	it.each([
		["true", "Couldn't turn messages off. Try again."],
		["false", "Couldn't turn messages on. Try again."],
	])("goes back when it can't be saved (was %s)", async (value, text) => {
		server.settings.contact_form_enabled = value;
		server.update.mockRejectedValue(new Error("no"));
		renderInbox();
		await waitFor(() => expect(accept()).toHaveAttribute("aria-checked", value));
		await waitFor(() => expect(accept()).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept());
		await waitFor(() => expect(errorToasts()).toEqual([text]));
		expect(accept()).toHaveAttribute("aria-checked", value);
	});

	it("asks for a contact form when none is on the page", async () => {
		server.settings.contact_form_enabled = "false";
		server.blocks = [];
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(accept()).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept());
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith(
				"Messages are on. Add a contact form so people can write to you.",
				expect.anything(),
			),
		);
	});

	it("does not claim that a static page shows the form before the next publish", async () => {
		server.settings.contact_form_enabled = "false";
		server.publication.mockReturnValue({ mode: "static", available: true });
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(accept()).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept());
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith(
				"Messages are on. Publish to update your page.",
				expect.anything(),
			),
		);
	});

	it("says when you are signed out", async () => {
		server.update.mockRejectedValue(Object.assign(new Error(), { data: { httpStatus: 401 } }));
		renderInbox();
		await waitFor(() => expect(accept()).toBeChecked());
		fireEvent.click(accept());
		await waitFor(() => expect(errorToasts()).toEqual(["You're signed out."]));
	});
});

describe("filters", () => {
	beforeEach(() => {
		server.blocks = [contactForm(), contactForm({ id: "form-2", title: "" })];
		server.messages = [
			message("ada", "Ada", { isRead: false, blockId: "form-1" }),
			message("sam", "Sam", { isRead: false, blockId: "form-2" }),
		];
	});

	it("restores them from the address and writes changes back", async () => {
		renderInbox("?filter=unread");
		await row("Ada");
		expect(server.list).toHaveBeenCalledWith({ isRead: false, limit: 51 });
		expect(button(/^Unread, ?2$/)).toHaveAttribute("aria-pressed", "true");
		fireEvent.click(button(/^Read$/));
		expect(window.location.search).toBe("?filter=read");
		fireEvent.click(await screen.findByRole("button", { name: "All" }));
		expect(window.location.search).toBe("");
	});

	it("ignores a form that no control can clear", async () => {
		server.blocks = [contactForm()];
		renderInbox("?form=deleted-block");
		await waitFor(() => expect(server.list.mock.lastCall?.[0]).toEqual({ limit: 51 }));
	});

	it("marks all as read only for the form that is chosen", async () => {
		renderInbox("?form=form-1");
		await row("Ada");
		expect(screen.getByRole("combobox", { name: "Filter by form" })).toHaveTextContent("Contact");
		fireEvent.click(button("Mark all as read"));
		await waitFor(() => expect(server.markAllRead).toHaveBeenCalledWith({ blockId: "form-1" }));
		await waitFor(() => expect(button("Ada")).toBeTruthy());
		expect(server.messages.map((m) => m.isRead)).toEqual([true, false]);
	});

	it("shows every message when the forms can't be loaded", async () => {
		server.listBlocks.mockRejectedValue(new Error("no"));
		renderInbox("?form=gone");
		await row("Sam");
		expect(server.list).toHaveBeenCalledWith({ limit: 51 });
		expect(rowNames()).toEqual(["Ada", "Sam"]);
	});

	it("counts, offers and announces only what belongs to the form that is chosen", async () => {
		server.messages = [
			message("ada", "Ada", { blockId: "form-1" }),
			message("sam", "Sam", { isRead: false, blockId: "form-2" }),
		];
		const client = renderInbox("?form=form-1");
		await row("Ada");
		expect(screen.queryByRole("button", { name: "Mark all as read" })).toBeNull();
		server.messages.unshift(message("kim", "Kim", { isRead: false, blockId: "form-2" }));
		const poll = () => act(() => client.refetchQueries({ queryKey: [["forms", "count"]] }));
		await pollUnread(client);
		await poll();
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
		server.messages.unshift(message("nia", "Nia", { isRead: false, blockId: "form-1" }));
		await pollUnread(client);
		await poll();
		fireEvent.click(await screen.findByRole("button", { name: "Show new messages" }));
		await waitFor(() => expect(button("Nia unread")).toHaveFocus());
		expect(button(/^Unread, ?1$/)).toBeTruthy();
		expect(button("Mark all as read")).toBeTruthy();
	});

	it("loads the list again after Mark all as read, and keeps focus on the filter", async () => {
		renderInbox("?filter=unread");
		await row("Ada");
		const all = button("Mark all as read");
		all.focus();
		fireEvent.click(all);
		expect(await heading("No unread messages")).toBeTruthy();
		await waitFor(() => expect(button("Unread")).toHaveFocus());
	});

	it("says when marking all fails", async () => {
		server.markAllRead.mockRejectedValue(new Error("no"));
		renderInbox();
		await row("Ada");
		fireEvent.click(button("Mark all as read"));
		await waitFor(() =>
			expect(errorToasts()).toEqual(["Couldn't mark all messages as read. Try again."]),
		);
	});
});

describe("an empty Inbox", () => {
	beforeEach(() => {
		server.messages = [];
	});

	it.each([
		["?filter=unread", "No unread messages"],
		["?filter=read", "No read messages"],
		["?form=form-1", "No messages from this form"],
	])("filter on %s, also while messages are off", async (search, title) => {
		server.settings.contact_form_enabled = "false";
		server.blocks = [contactForm(), contactForm({ id: "form-2" })];
		renderInbox(search);
		await heading(title);
		expect(button("All")).toBeTruthy();
		expect(screen.queryByText("Select a message to read it.")).toBeNull();
		fireEvent.click(button("Show all messages"));
		expect(window.location.search).toBe("");
		await waitFor(async () => expect(await heading("Messages are off")).toHaveFocus());
		expect(screen.queryByRole("button", { name: "All" })).toBeNull();
	});

	it("stays when a refresh fails", async () => {
		const client = renderInbox("?filter=unread");
		await heading("No unread messages");
		server.list.mockRejectedValue(new Error("no"));
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
		expect(await heading("No unread messages")).toBeTruthy();
		expect(screen.queryByText("Loading messages…")).toBeNull();
	});

	it("puts focus on All when Show all messages finds some", async () => {
		server.messages = [message("ada", "Ada")];
		renderInbox("?filter=unread");
		await heading("No unread messages");
		fireEvent.click(button("Show all messages"));
		await row("Ada");
		await waitFor(() => expect(button("All")).toHaveFocus());
	});

	it("messages off, before a missing form", async () => {
		server.settings.contact_form_enabled = "false";
		server.blocks = [];
		renderInbox();
		await heading("Messages are off");
		expect(screen.getByText("Visitors can't write to you right now.")).toBeTruthy();
		fireEvent.click(button("Turn on messages"));
		expect(await heading("No contact form yet")).toBeTruthy();
		expect(server.update).toHaveBeenCalledWith({ key: "contact_form_enabled", value: "true" });
	});

	it("no contact form", async () => {
		server.blocks = [contactForm({ type: "link" })];
		renderInbox();
		await heading("No contact form yet");
		expect(screen.getByText("Add one to your page so people can write to you.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Add a contact form" })).toHaveAttribute(
			"href",
			"/admin/links?add=connect",
		);
	});

	it("only draft or hidden forms, before email delivery", async () => {
		server.settings.contact_delivery = "email";
		server.blocks = [contactForm({ status: "draft" }), contactForm({ isEnabled: false })];
		renderInbox();
		await heading("Your contact form is hidden");
		expect(screen.getByText("Show it on your page so people can write to you.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Go to your blocks" })).toHaveAttribute(
			"href",
			"/admin/links",
		);
	});

	it("delivery by email only", async () => {
		server.settings.contact_delivery = "email";
		renderInbox();
		await heading("Messages go to your email");
		expect(screen.getByText("Change this in Settings if you want them here too.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Email settings" })).toHaveAttribute(
			"href",
			"/admin/settings/email",
		);
	});

	it("ready", async () => {
		renderInbox();
		await heading("No messages yet");
		expect(screen.getByText("New messages show up here.")).toBeTruthy();
		const link = screen.getByRole("link", { name: /^View page ?\(opens in new tab\)$/ });
		expect(link).toHaveAttribute("href", "http://localhost:3101/");
	});

	it("shows the border of View page beside an open message", async () => {
		renderInbox("?message=ada");
		await heading("No messages yet");
		const link = await screen.findByRole("link", { name: /^View page/ });
		expect(link).toHaveClass("border-input-border");
		expect(link).not.toHaveClass("border-transparent");
	});

	it.each(["listBlocks", "getAll"] as const)("does not guess when %s fails", async (request) => {
		server[request].mockRejectedValue(new Error("no"));
		renderInbox();
		await heading("No messages yet");
		expect(screen.queryByRole("link")).toBeNull();
	});
});

describe("notices", () => {
	it.each([
		[
			"live",
			[contactForm()],
			"Visitors can write to you again on January 1 at 6:00 PM.",
			"Messages are on, but your page reached its daily limit. Takes effect right away.",
		],
		[
			"hidden",
			[contactForm({ status: "draft" })],
			"The limit resets on January 1 at 6:00 PM.",
			"Your contact form is hidden. Show it on your page so people can write to you.",
		],
		[
			"none",
			[],
			"The limit resets on January 1 at 6:00 PM.",
			"Add a contact form so people can write to you.",
		],
	] as const)(
		"tells the truth at the limit with a form that is %s",
		async (_form, blocks, second, hint) => {
			server.blocks = [...blocks];
			server.quota.mockReturnValue({
				limit: 7,
				reached: true,
				resetsAt: "2026-01-02T00:00:00.000Z",
			});
			renderInbox();
			await screen.findByText(`Your page reached its limit of 7 messages a day. ${second}`);
			expect(await screen.findByText(hint)).toBeTruthy();
		},
	);

	it("does not say that visitors can write when messages are turned on at the limit", async () => {
		server.settings.contact_form_enabled = "false";
		server.quota.mockReturnValue({ limit: 7, reached: true, resetsAt: "2026-01-02T00:00:00.000Z" });
		renderInbox();
		await row("Sam");
		const accept = screen.getByRole("switch", { name: "Accept messages" });
		await waitFor(() => expect(accept).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(accept);
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledExactlyOnceWith(
				"Messages are on, but your page reached its daily limit",
				expect.anything(),
			),
		);
	});

	it("says when the daily limit is reached, in the owner's time zone, above an empty state too", async () => {
		server.messages = [];
		server.quota.mockReturnValue({ limit: 7, reached: true, resetsAt: "2026-01-02T00:00:00.000Z" });
		renderInbox();
		const alert = (await screen.findByText(LIMIT_TEXT)).closest('[data-slot="alert"]');
		expect(alert).not.toHaveAttribute("role");
		expect(await screen.findByRole("link", { name: "Turn on spam protection" })).toHaveAttribute(
			"href",
			"/admin/settings/integrations",
		);
		const empty = await heading("No messages yet");
		expect(
			(alert as Element).compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("leaves out the spam protection link when a check is set up", async () => {
		server.settings.captcha_provider = "turnstile";
		server.quota.mockReturnValue({ limit: 7, reached: true, resetsAt: "2026-01-02T00:00:00.000Z" });
		renderInbox();
		await screen.findByText(LIMIT_TEXT);
		await row("Sam");
		expect(screen.queryByRole("link", { name: "Turn on spam protection" })).toBeNull();
	});

	it("shows nothing when the limit can't be read or is not reached", async () => {
		server.quota.mockRejectedValue(new Error("no"));
		renderInbox();
		await row("Sam");
		expect(screen.queryByText(/its limit of/)).toBeNull();
	});

	it("goes when the limit can't be read any more, and while messages are off", async () => {
		const reached = { limit: 7, reached: true, resetsAt: "2026-01-02T00:00:00.000Z" };
		server.quota.mockReturnValue(reached);
		const client = renderInbox();
		await screen.findByText(LIMIT_TEXT);
		const check = () => act(() => client.refetchQueries({ queryKey: [["forms", "quota"]] }));
		server.quota.mockRejectedValue(new Error("no"));
		await check();
		await waitFor(() => expect(screen.queryByText(LIMIT_TEXT)).toBeNull());
		server.quota.mockReset().mockReturnValue(reached);
		await check();
		await screen.findByText(LIMIT_TEXT);
		fireEvent.click(screen.getByRole("switch"));
		expect(screen.queryByText(LIMIT_TEXT)).toBeNull();
	});

	it("names the day in the owner's time zone, and no day until that is known", async () => {
		vi.useFakeTimers({ now: new Date("2026-01-01T18:00:00.000Z"), toFake: ["Date"] });
		try {
			server.quota.mockReturnValue({
				limit: 7,
				reached: true,
				resetsAt: "2026-01-02T00:00:00.000Z",
			});
			for (const [zone, when] of [
				["America/Chicago", " Visitors can write to you again today at 6:00 PM."],
				["Europe/Berlin", " Visitors can write to you again tomorrow at 1:00 AM."],
				[undefined, ""],
			] as const) {
				server.timeZone = zone;
				renderInbox();
				await screen.findByText(`Your page reached its limit of 7 messages a day.${when}`);
				cleanup();
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it.each<[string, Record<string, string>, boolean]>([
		["there is none", { branding_pp_url: "" }, true],
		["a link is saved", {}, false],
		["the text is in use", { branding_pp_mode: "text", branding_pp_text: "We keep it." }, false],
		["only the link not in use is saved", { branding_pp_mode: "text" }, true],
		["messages are off", { branding_pp_url: "", contact_form_enabled: "false" }, false],
	])("about a missing privacy policy when %s", async (_case, settings, isShown) => {
		Object.assign(server.settings, settings);
		renderInbox();
		await row("Sam");
		await waitFor(() =>
			expect(screen.getByRole("switch")).not.toHaveAttribute("aria-disabled", "true"),
		);
		expect(screen.queryByText(POLICY_TEXT) !== null).toBe(isShown);
		if (isShown) {
			expect(screen.getByRole("link", { name: "Add a privacy policy" })).toHaveAttribute(
				"href",
				"/admin/design/branding",
			);
		}
	});

	it("says nothing about privacy while settings load, or with no form on the page", async () => {
		server.settings.branding_pp_url = "";
		server.getAll.mockReturnValue(new Promise(() => {}));
		renderInbox();
		await row("Sam");
		expect(screen.queryByText(POLICY_TEXT)).toBeNull();
		cleanup();
		server.getAll.mockImplementation(() => server.settings);
		server.blocks = [];
		renderInbox();
		await row("Sam");
		await waitFor(() => expect(screen.getByRole("switch")).toBeChecked());
		expect(screen.queryByText(POLICY_TEXT)).toBeNull();
	});
});

// Each of these is one order in which requests and answers can cross. `held` keeps an
// answer back until the test lets it go.
describe("answers that cross", () => {
	const held = () => {
		let open = () => {};
		const gate = new Promise<void>((done) => (open = done));
		return {
			gate,
			go: () =>
				act(async () => {
					open();
					await gate;
				}),
		};
	};
	type Request = "list" | "get" | "setRead" | "delete" | "deleteMultiple";
	/** The next call works out its answer at once ("late answer") or only when it is let go. */
	const hold = (name: Request, when: "late answer" | "late request" = "late request") => {
		const { gate, go } = held();
		const run = server[name].getMockImplementation() as (input: unknown) => unknown;
		server[name].mockImplementationOnce(async (input: unknown) => {
			const early = when === "late answer" ? run(input) : undefined;
			await gate;
			return when === "late answer" ? early : run(input);
		});
		return go;
	};
	const savedAs = (id: string) => server.messages.find((m) => m.id === id)?.isRead;
	const reload = (client: QueryClient) =>
		act(() => client.refetchQueries({ queryKey: [["forms", "list"]] }));
	/** What the shell and the Inbox ask for every 30 seconds. */
	const poll = async (client: QueryClient) => {
		await pollUnread(client);
		await act(() => client.refetchQueries({ queryKey: [["forms", "list"], "newest"] }));
		await settle();
	};
	const listCalls = () => server.list.mock.calls.filter(([input]) => input.limit === 51).length;
	const selectedText = () => screen.getByText(/selected$/).textContent;
	/** Asks to delete, waits until the question can be closed, and closes it. */
	const closeSlowDelete = async (title: string) => {
		vi.useFakeTimers();
		try {
			fireEvent.click(button("Delete"));
			const dialog = screen.getByRole("alertdialog", { name: title });
			fireEvent.click(within(dialog).getByRole("button", { name: "Delete message" }));
			await act(() => vi.advanceTimersByTimeAsync(20_500));
			fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
			await act(() => vi.advanceTimersByTimeAsync(500));
		} finally {
			vi.useRealTimers();
		}
	};

	it("sends Mark as unread after the read it follows", async () => {
		server.messages[0] = message("ada", "Ada", { isRead: false });
		const go = hold("setRead");
		renderInbox();
		fireEvent.click(await row("Ada"));
		await heading("Ada");
		fireEvent.click(button("Mark as unread"));
		await settle();
		expect(server.setRead).toHaveBeenCalledOnce();
		expect(button("Ada unread")).toBeTruthy();
		await go();
		await waitFor(() => expect(server.setRead).toHaveBeenCalledTimes(2));
		await settle();
		expect(button("Ada unread")).toBeTruthy();
		expect(savedAs("ada")).toBe(false);
	});

	it("shows what the server holds when a read and the unread after it both fail", async () => {
		server.messages[0] = message("ada", "Ada", { isRead: false });
		const { gate, go } = held();
		server.setRead.mockImplementation(async () => {
			await gate;
			throw new Error("no");
		});
		renderInbox();
		fireEvent.click(await row("Ada"));
		await heading("Ada");
		fireEvent.click(button("Mark as unread"));
		await go();
		await settle();
		expect(server.setRead).toHaveBeenCalledTimes(2);
		expect(button("Ada unread")).toBeTruthy();
	});

	it("marks nothing back to unread when all were marked as read meanwhile", async () => {
		server.messages[0] = message("ada", "Ada", { isRead: false });
		const { gate, go } = held();
		const markAll = server.markAllRead.getMockImplementation() as () => void;
		server.markAllRead.mockImplementationOnce(async () => {
			await gate;
			markAll();
		});
		server.setRead.mockRejectedValue(new Error("no"));
		renderInbox();
		await row("Ada");
		fireEvent.click(button("Mark all as read"));
		fireEvent.click(button("Ada unread"));
		await heading("Ada");
		await go();
		await settle();
		expect(savedAs("ada")).toBe(true);
		expect(button("Ada")).toBeTruthy();
	});

	it("offers no new messages for a poll during a slow mark", async () => {
		server.messages[0] = message("ada", "Ada", { isRead: false });
		const go = hold("setRead");
		const client = renderInbox();
		fireEvent.click(await row("Ada"));
		await heading("Ada");
		await poll(client);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
		await go();
	});

	it("offers no new messages for a list asked for before a mark here", async () => {
		const client = renderInbox("?message=sam");
		await heading("Sam");
		const go = hold("list", "late answer");
		void client.refetchQueries({ queryKey: [["forms", "list"], { inbox: {} }] });
		await settle();
		fireEvent.click(button("Mark as unread"));
		await go();
		await poll(client);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
		expect(button("Sam unread")).toBeTruthy();
	});

	it("leaves the next question, its message and the address alone after a late delete", async () => {
		server.messages = [
			message("ada", "Ada"),
			message("zoe", "Zoe", { isRead: false }),
			message("sam", "Sam"),
		];
		const go = hold("delete");
		renderInbox("?message=ada");
		await heading("Ada");
		await closeSlowDelete("Delete this message?");
		fireEvent.click(button("Sam"));
		await heading("Sam");
		fireEvent.click(button("Delete"));
		const next = await screen.findByRole("alertdialog", { name: "Delete this message?" });
		await go();
		await waitFor(() => expect(queryRow("Ada")).toBeNull());
		await settle();
		expect(next).toHaveTextContent("Sam");
		expect(window.location.search).toBe("?message=sam");
		expect(savedAs("zoe")).toBe(false);
	});

	it("does not hold or close the next question about a selection", async () => {
		server.messages = many(4);
		const go = hold("delete");
		renderInbox();
		await startSelecting("Sender 1");
		// Both questions have the same words, so only the messages tell them apart.
		await closeSlowDelete("Delete 1 message?");
		fireEvent.click(button("Done"));
		await startSelecting("Sender 2");
		fireEvent.click(button("Delete"));
		const next = await screen.findByRole("alertdialog", { name: "Delete 1 message?" });
		expect(within(next).getByRole("button", { name: "Delete message" })).not.toHaveAttribute(
			"aria-busy",
			"true",
		);
		await go();
		await waitFor(() => expect(rowNames()).not.toContain("Sender 1"));
		await settle(400);
		expect(screen.getByRole("alertdialog", { name: "Delete 1 message?" })).toBeTruthy();
	});

	/** Every text the page showed from now on, also for a moment. */
	const watchWords = () => {
		const seen: string[] = [];
		const observer = new MutationObserver(() => seen.push(document.body.textContent ?? ""));
		observer.observe(document.body, { subtree: true, childList: true, characterData: true });
		return () => {
			observer.disconnect();
			return seen.join("\n");
		};
	};

	it.each([
		["the checkbox for all, with others left", 3],
		["the empty heading, with none left", 1],
	])(
		"closes the question when its message was deleted somewhere else: focus on %s",
		async (_, count) => {
			withFade();
			server.messages = many(count, { isRead: false });
			const client = renderInbox();
			await row("Sender 1");
			await poll(client);
			await startSelecting("Sender 1");
			fireEvent.click(button("Delete"));
			await screen.findByRole("alertdialog", { name: "Delete 1 message?" });
			const words = watchWords();
			server.messages.shift();
			await pollUnread(client);
			await waitFor(() => expect(queryRow("Sender 1")).toBeNull());
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			await settle(300);
			await waitFor(() =>
				expect(
					count > 1
						? screen.getByRole("checkbox", { name: "Select all shown" })
						: screen.getByText("No messages yet"),
				).toHaveFocus(),
			);
			expect(words()).not.toContain("Delete 0 messages?");
			expect(server.delete).not.toHaveBeenCalled();
			expect(toast.success).not.toHaveBeenCalled();
		},
	);

	it("keeps the question while its delete runs and the list no longer has the message", async () => {
		server.messages = many(3, { isRead: false });
		const go = hold("delete");
		const client = renderInbox();
		await row("Sender 1");
		await poll(client);
		await startSelecting("Sender 1");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete 1 message?");
		server.messages.shift();
		// As when the tab gets focus again.
		await reload(client);
		await waitFor(() => expect(rowNames()).toEqual(["Sender 2", "Sender 3"]));
		await settle(300);
		expect(screen.getByRole("alertdialog", { name: "Delete 1 message?" })).toBeTruthy();
		await go();
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(toast.success).toHaveBeenCalledExactlyOnceWith("Message deleted", expect.anything());
	});

	it("asks for no older messages while Mark all as read loads the list again", async () => {
		server.messages = many(60, { isRead: false });
		renderInbox();
		await row("Sender 50");
		const go = hold("list");
		fireEvent.click(quickButton("Mark all as read"));
		await waitFor(() => expect(listCalls()).toBe(2));
		await settle();
		const more = quickButton("Load older messages");
		expect(more).toHaveAttribute("aria-busy", "true");
		fireEvent.click(more);
		await settle();
		expect(server.list.mock.calls.filter(([input]) => input.before)).toHaveLength(0);
		await go();
		await waitFor(() => expect(more).not.toHaveAttribute("aria-busy", "true"));
		fireEvent.click(more);
		await row("Sender 60");
	});

	describe("offers no new messages", () => {
		const expectNoNew = () => {
			expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
			expect(screen.queryByText("New messages arrived.")).toBeNull();
		};

		it("after Mark all as read under the Unread filter", async () => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox("?filter=unread");
			await row("Sender 1");
			await poll(client);
			fireEvent.click(button("Mark all as read"));
			await heading("No unread messages");
			await settle();
			expectNoNew();
		});

		it("when all were read somewhere else", async () => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox("?filter=unread");
			await row("Sender 1");
			await poll(client);
			for (const m of server.messages) m.isRead = true;
			await pollUnread(client);
			await heading("No unread messages");
			await settle();
			expectNoNew();
		});

		it("when a refresh drops a message that was read here", async () => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox("?filter=unread");
			await row("Sender 1");
			await poll(client);
			fireEvent.click(await row("Sender 1"));
			await waitFor(() => expect(savedAs("m1")).toBe(true));
			await settle();
			await act(() =>
				client.refetchQueries({ queryKey: [["forms", "list"], { inbox: { isRead: false } }] }),
			);
			await settle();
			expect(rowNames()).toEqual(["Sender 2", "Sender 3"]);
			expectNoNew();
		});

		it("for a linked message marked as unread over an empty Unread list", async () => {
			server.messages = [message("ada", "Ada")];
			const client = renderInbox("?filter=unread&message=ada");
			await heading("Ada");
			fireEvent.click(button("Mark as unread"));
			await waitFor(() => expect(savedAs("ada")).toBe(false));
			await settle();
			await poll(client);
			expectNoNew();
		});

		it("for an answer from before the list was loaded that arrives after it", async () => {
			server.messages = many(3, { isRead: false });
			const client = renderInbox("?filter=unread");
			await row("Sender 1");
			await settle();
			const go = hold("list", "late answer");
			void client.refetchQueries({ queryKey: [["forms", "list"], "newest"] });
			await settle();
			for (const m of server.messages) m.isRead = true;
			await act(() =>
				client.refetchQueries({ queryKey: [["forms", "list"], { inbox: { isRead: false } }] }),
			);
			await heading("No unread messages");
			await go();
			await settle();
			expectNoNew();
		});

		it("once the button was pressed for one that was deleted somewhere else", async () => {
			const client = renderInbox();
			await row("Sam");
			server.messages.unshift(
				message("new", "Nia", { isRead: false, createdAt: "2026-02-01T00:00:00.000Z" }),
			);
			await poll(client);
			const show = await screen.findByRole("button", { name: "Show new messages" });
			server.messages.shift();
			fireEvent.click(show);
			await settle();
			expectNoNew();
		});
	});

	it("keeps a deleted message away when an answer about it arrives late", async () => {
		server.messages = many(60);
		const client = renderInbox("?message=m60");
		await heading("Sender 60");
		const answer = hold("get", "late answer");
		const remove = hold("delete");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		void client.refetchQueries({ queryKey: [["forms", "get"]] });
		await settle();
		await remove();
		await settle();
		await answer();
		await settle();
		// Opened again: the late answer is all there is, and it still had the message.
		server.get.mockReturnValue(new Promise(() => {}));
		act(() => window.history.pushState(null, "", "?message=m60"));
		expect(await heading("This message isn't here anymore")).toBeTruthy();
	});

	it("keeps Mark as unread over an older answer about the message", async () => {
		server.messages = many(60);
		const client = renderInbox("?message=m60");
		await heading("Sender 60");
		const answer = hold("get", "late answer");
		const mark = hold("setRead");
		fireEvent.click(button("Mark as unread"));
		await settle();
		void client.refetchQueries({ queryKey: [["forms", "get"]] });
		await settle();
		await mark();
		await answer();
		await settle();
		expect(button("Mark as read")).toBeTruthy();
		expect(savedAs("m60")).toBe(false);
	});

	it("does not select a message again that left the list and came back", async () => {
		server.messages = many(60);
		const client = renderInbox();
		await row("Sender 50");
		await startSelecting("Sender 50");
		server.messages.unshift(message("new", "New", { createdAt: "2026-02-01T00:00:00.000Z" }));
		await reload(client);
		await waitFor(() => expect(selectedText()).toBe("0 of 50 selected"));
		fireEvent.click(quickButton("Load older messages"));
		await waitFor(() => expect(rowCount()).toBe(61));
		expect(selectedText()).toBe("0 of 61 selected");
	});

	it("leaves a selection made after Done alone when a mark from before it arrives", async () => {
		const go = hold("setRead");
		renderInbox();
		await startSelecting("Sam");
		fireEvent.click(button("Mark as unread"));
		await settle();
		fireEvent.click(button("Done"));
		await startSelecting("Sam");
		await go();
		await settle();
		expect(selectedText()).toBe("1 of 2 selected");
	});

	it("counts down only for a message the total had counted", async () => {
		server.messages = [
			...many(80, { isRead: false }),
			message("old", "Old", { createdAt: "2025-01-01T00:00:00.000Z" }),
		];
		renderInbox("?filter=unread&message=old");
		await heading("Old");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await waitFor(() => expect(server.delete).toHaveBeenCalledOnce());
		await settle();
		expect(screen.getByText("Showing 50 of 80")).toBeTruthy();
	});

	it("gives no total when a refresh and a delete crossed", async () => {
		server.messages = many(60);
		const client = renderInbox("?message=m1");
		await heading("Sender 1");
		const go = hold("delete", "late answer");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await settle();
		await reload(client);
		await go();
		await settle();
		expect(screen.getByText("Showing the newest 50")).toBeTruthy();
	});

	it("shows the rows as read when the refresh after Mark all as read fails", async () => {
		server.blocks = [contactForm(), contactForm({ id: "form-2" })];
		server.messages = [
			message("ada", "Ada", { isRead: false, blockId: "form-1" }),
			message("sam", "Sam", { isRead: false, blockId: "form-2" }),
		];
		renderInbox("?form=form-1&message=sam");
		await row("Ada");
		await heading("Sam");
		await waitFor(() => expect(savedAs("sam")).toBe(true));
		fireEvent.click(button("Mark as unread"));
		await waitFor(() => expect(savedAs("sam")).toBe(false));
		server.list.mockRejectedValue(new Error("no"));
		fireEvent.click(await screen.findByRole("button", { name: "Mark all as read" }));
		await waitFor(() => expect(button("Ada")).toBeTruthy());
		await settle();
		// The open message is of the other form.
		expect(button("Mark as read")).toBeTruthy();
	});

	/** Two pages of messages, the second one loaded with the button. */
	const twoPages = async (extra: Partial<Message> = {}) => {
		server.messages = many(60, extra);
		const client = renderInbox();
		await row("Sender 50");
		fireEvent.click(quickButton("Load older messages"));
		await row("Sender 60");
		return client;
	};
	/** Holds the next request for an older page. Its answer is worked out at once. */
	const holdOlder = () => {
		const { gate, go } = held();
		const run = server.list.getMockImplementation() as (input: ListInput) => Message[];
		let isHeld = false;
		server.list.mockImplementation((input: ListInput) => {
			if (isHeld || !input.before) return run(input);
			isHeld = true;
			const early = run(input);
			return gate.then(() => early);
		});
		return go;
	};
	/** The list of pages alone, not the question for the newest message. */
	const reloadPages = async (client: QueryClient) => {
		void client.refetchQueries({ queryKey: [["forms", "list"], { inbox: {} }] });
		await settle();
	};

	it("keeps a deleted message away while a refresh waits for its second page", async () => {
		const client = await twoPages();
		const go = holdOlder();
		await reloadPages(client);
		await startSelecting("Sender 1");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete 1 message?");
		await waitFor(() => expect(savedAs("m1")).toBeUndefined());
		await go();
		await settle();
		expect(rowNames().slice(0, 2)).toEqual(["Sender 2", "Sender 3"]);
		expect(rowCount()).toBe(59);
		expect(screen.getByText("Showing all 59 messages")).toBeTruthy();
	});

	it("keeps a mark while a refresh waits for its second page, in the row and the message", async () => {
		const client = await twoPages({ isRead: false });
		const go = holdOlder();
		await reloadPages(client);
		fireEvent.click(await row("Sender 1"));
		await heading("Sender 1");
		await waitFor(() => expect(savedAs("m1")).toBe(true));
		await go();
		await settle();
		expect(queryRow("Sender 1")).toHaveAccessibleName("Sender 1");
		expect(button("Mark as unread")).toBeTruthy();
	});

	it("marks all as read after every group of a mark that was asked for earlier", async () => {
		server.messages = many(121).map((m, i) => ({ ...m, isRead: i < 120 }));
		renderInbox();
		await row("Sender 50");
		for (const name of ["Sender 100", "Sender 121"]) {
			fireEvent.click(quickButton("Load older messages"));
			await row(name);
		}
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		fireEvent.click(screen.getByRole("checkbox", { name: "Select message from Sender 121" }));
		const go = hold("setRead");
		fireEvent.click(quickButton("Mark as unread"));
		await settle();
		fireEvent.click(quickButton("Done"));
		fireEvent.click(quickButton("Mark all as read"));
		await settle();
		expect(server.markAllRead).not.toHaveBeenCalled();
		await go();
		await waitFor(() => expect(server.markAllRead).toHaveBeenCalledOnce());
		await settle();
		expect(server.setRead.mock.calls.map(([input]) => input.ids.length)).toEqual([100, 20]);
		expect(server.setRead.mock.invocationCallOrder[1]).toBeLessThan(
			server.markAllRead.mock.invocationCallOrder[0] as number,
		);
		expect(matching({ isRead: false })).toEqual([]);
		expect(document.querySelectorAll('li [id$="-unread"]')).toHaveLength(0);
	});

	it.each(["a poll", "the tab that is shown again"])(
		"loads the list again after an older page that %s crossed",
		async (what) => {
			server.messages = many(120, { isRead: false });
			const client = renderInbox();
			await row("Sender 50");
			await poll(client);
			const go = holdOlder();
			fireEvent.click(quickButton("Load older messages"));
			await settle();
			(server.messages[0] as Message).isRead = true;
			if (what === "a poll") await poll(client);
			else {
				act(() => focusManager.setFocused(true));
				await settle();
			}
			await go();
			await settle();
			expect(rowCount()).toBe(100);
			expect(queryRow("Sender 1")).toHaveAccessibleName("Sender 1");
		},
	);

	it.each(["in the list", "from a link"])(
		"keeps what the server has when a mark fails and an older answer arrives: %s",
		async (where) => {
			server.messages = many(60, { isRead: false });
			const isListed = where === "in the list";
			const [id, name] = isListed ? ["m1", "Sender 1"] : ["m60", "Sender 60"];
			const client = renderInbox();
			await row("Sender 1");
			if (!isListed) act(() => window.history.pushState(null, "", `?message=${id}`));
			else fireEvent.click(await row(name));
			await heading(name);
			await waitFor(() => expect(savedAs(id)).toBe(true));
			await settle();
			// An answer from before the message was read.
			(server.messages.find((m) => m.id === id) as Message).isRead = false;
			const go = hold(isListed ? "list" : "get", "late answer");
			if (isListed) await reloadPages(client);
			else {
				void client.refetchQueries({ queryKey: [["forms", "get"]] });
				await settle();
			}
			(server.messages.find((m) => m.id === id) as Message).isRead = true;
			server.setRead.mockRejectedValueOnce(new Error("no"));
			fireEvent.click(button("Mark as unread"));
			await waitFor(() => expect(errorToasts()).toHaveLength(1));
			await go();
			await settle();
			expect(button("Mark as unread")).toBeTruthy();
			if (isListed) expect(queryRow(name)).toHaveAccessibleName(name);
		},
	);

	it("shows what was marked as unread, or deleted while read, somewhere else", async () => {
		server.messages = many(4);
		const client = renderInbox();
		await row("Sender 1");
		await poll(client);
		(server.messages[1] as Message).isRead = false;
		await poll(client);
		await waitFor(() => expect(queryRow("Sender 2")).toHaveAccessibleName("Sender 2 unread"));
		expect(listCalls()).toBe(2);
		server.messages.splice(2, 1);
		await poll(client);
		await waitFor(() => expect(rowNames()).toEqual(["Sender 1", "Sender 2", "Sender 4"]));
		expect(listCalls()).toBe(3);
		// Nothing changed since: nothing is loaded again.
		await poll(client);
		expect(listCalls()).toBe(3);
		expect(screen.queryByRole("button", { name: "Show new messages" })).toBeNull();
	});

	it("moves focus from Mark all as read to the filter that is pressed by then", async () => {
		server.messages = many(3, { isRead: false });
		const { gate, go } = held();
		const run = server.markAllRead.getMockImplementation() as () => void;
		server.markAllRead.mockImplementationOnce(() => gate.then(run));
		renderInbox();
		await row("Sender 1");
		fireEvent.click(button("Mark all as read"));
		fireEvent.click(button(/^Unread/));
		await settle();
		quickButton("Mark all as read").focus();
		await go();
		await heading("No unread messages");
		await waitFor(() => expect(button("Unread")).toHaveFocus());
		expect(button("Unread")).toHaveAttribute("aria-pressed", "true");
	});

	it.each([1, 2] as const)(
		"closes the question about an open message that is gone (%s panes)",
		async (panes) => {
			withFade();
			setPanes(panes);
			server.messages = many(3);
			const client = renderInbox();
			fireEvent.click(await row("Sender 1"));
			await heading("Sender 1");
			fireEvent.click(button("Delete"));
			await screen.findByRole("alertdialog", { name: "Delete this message?" });
			server.messages.shift();
			await act(() => client.invalidateQueries());
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
			await settle(300);
			expect(document.activeElement?.textContent).toBe("This message isn't here anymore");
			expect(server.delete).not.toHaveBeenCalled();
			expect(toast.success).not.toHaveBeenCalled();
		},
	);

	it("keeps the question about one message while its own delete runs", async () => {
		server.messages = many(3);
		// Saved at once, answered late.
		const go = hold("delete", "late answer");
		const client = renderInbox();
		fireEvent.click(await row("Sender 1"));
		await heading("Sender 1");
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete this message?");
		await act(() => client.invalidateQueries());
		await settle(200);
		expect(screen.getByRole("alertdialog", { name: "Delete this message?" })).toBeTruthy();
		await go();
		await heading("Sender 2");
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledExactlyOnceWith("Message deleted", expect.anything()),
		);
	});

	it.each([
		[
			["Sender 1"],
			"The message you selected isn't in the list anymore, so there's nothing to delete.",
		],
		[
			["Sender 1", "Sender 2"],
			"The messages you selected aren't in the list anymore, so there's nothing to delete.",
		],
	])("says why a question about a selection closes: %s", async (names, text) => {
		withFade();
		server.messages = many(4);
		const client = renderInbox();
		await startSelecting(...names);
		fireEvent.click(button("Delete"));
		await screen.findByRole("alertdialog");
		server.messages = server.messages.filter((m) => !names.includes(m.name));
		await reload(client);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await settle(300);
		expect(toast.info).toHaveBeenCalledExactlyOnceWith(text, expect.anything());
		expect(screen.getByRole("checkbox", { name: "Select all shown" })).toHaveFocus();
		expect(server.delete).not.toHaveBeenCalled();
	});

	it("says it in the question when only some of the selection left", async () => {
		server.messages = many(4);
		const client = renderInbox();
		await startSelecting("Sender 1", "Sender 2", "Sender 3");
		fireEvent.click(button("Delete"));
		await screen.findByRole("alertdialog", { name: "Delete 3 messages?" });
		expect(screen.queryByText(/you selected/)).toBeNull();
		server.messages.shift();
		await reload(client);
		expect(
			await screen.findByRole("alertdialog", { name: "Delete 2 messages?" }),
		).toHaveAccessibleDescription(
			"You can't get them back. 1 message you selected isn't in the list anymore.",
		);
		server.messages.shift();
		await reload(client);
		expect(
			await screen.findByRole("alertdialog", { name: "Delete 1 message?" }),
		).toHaveAccessibleDescription(
			"You can't get it back. 2 messages you selected aren't in the list anymore.",
		);
		await confirmDelete("Delete 1 message?");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(toast.info).not.toHaveBeenCalled();
	});

	it("does not say it about messages deleted from here before a group failed", async () => {
		server.messages = many(120);
		renderInbox();
		await row("Sender 50");
		for (const name of ["Sender 100", "Sender 120"]) {
			fireEvent.click(quickButton("Load older messages"));
			await row(name);
		}
		await startSelecting();
		fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
		fireEvent.click(quickButton("Delete"));
		const remove = server.deleteMultiple.getMockImplementation() as (input: unknown) => void;
		server.deleteMultiple.mockImplementationOnce(remove).mockRejectedValueOnce(new Error("no"));
		await confirmDelete("Delete 120 messages?", "Delete messages");
		const dialog = await screen.findByRole("alertdialog", { name: "Delete 20 messages?" });
		await within(dialog).findByText(/The ones left are still in the list/);
		expect(dialog).toHaveAccessibleDescription("You can't get them back.");
	});

	it("focuses the next row after a delete in select mode, also once the dialog has faded", async () => {
		withFade();
		server.messages = many(3);
		renderInbox();
		await startSelecting("Sender 1");
		button("Delete").focus();
		fireEvent.click(button("Delete"));
		await confirmDelete("Delete 1 message?");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await settle(400);
		expect(screen.getByRole("checkbox", { name: "Select message from Sender 2" })).toHaveFocus();
	});

	it("gives focus back to Delete on Cancel", async () => {
		withFade();
		renderInbox();
		await startSelecting("Sam");
		const opener = button("Delete");
		opener.focus();
		fireEvent.click(opener);
		const dialog = await screen.findByRole("alertdialog");
		const cancel = within(dialog).getByRole("button", { name: "Cancel" });
		await waitFor(() => expect(cancel).toHaveFocus());
		fireEvent.click(cancel);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await settle(300);
		expect(opener).toHaveFocus();
	});

	it("loads the list again for what was read somewhere else, and never for a mark here", async () => {
		server.messages = many(3, { isRead: false });
		const client = renderInbox();
		await row("Sender 1");
		await poll(client);
		await startSelecting("Sender 3");
		fireEvent.click(button("Mark as read"));
		await waitFor(() => expect(savedAs("m3")).toBe(true));
		await settle();
		await poll(client);
		expect(listCalls()).toBe(1);
		fireEvent.click(button("Done"));

		for (const m of server.messages) m.isRead = true;
		await poll(client);
		await waitFor(() => expect(button("Sender 1")).toBeTruthy());
		expect(listCalls()).toBe(2);
	});
});

it("keeps Try again on screen while the list loads again", async () => {
	server.list.mockRejectedValueOnce(new Error("no"));
	renderInbox();
	expect(await screen.findByText("Couldn't load your messages")).toBeTruthy();
	let answer = (_rows: Message[]) => {};
	server.list.mockImplementationOnce(() => new Promise<Message[]>((done) => (answer = done)));
	const retry = button("Try again");
	retry.focus();
	fireEvent.click(retry);
	await waitFor(() => expect(retry).toHaveAttribute("aria-busy", "true"));
	expect(retry).toHaveFocus();
	await act(async () => answer(server.messages));
	expect(await row("Sam")).toBeTruthy();
});
