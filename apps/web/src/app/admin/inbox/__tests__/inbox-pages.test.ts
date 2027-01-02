import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/** Every request of the page goes to `ask`, which a test sets. */
const server = vi.hoisted(() => ({
	ask: async (_name: string, _input?: unknown): Promise<unknown> => undefined,
}));
vi.mock("@/utils/trpc", () => {
	const query = (name: string) => {
		const key = ["forms", name];
		const queryKey = (input?: unknown) => (input === undefined ? [key] : [key, { input }]);
		return {
			queryOptions: (input?: unknown) => ({
				queryKey: queryKey(input),
				queryFn: () => server.ask(name, input),
			}),
			queryKey,
			pathKey: () => [key],
		};
	};
	const mutation = (name: string) => ({
		mutationOptions: () => ({ mutationFn: (input: unknown) => server.ask(name, input) }),
	});
	const raw = (name: string) => ({ query: (input?: unknown) => server.ask(name, input) });
	return {
		trpc: {
			forms: {
				...Object.fromEntries(["list", "count", "unreadCount", "get"].map((n) => [n, query(n)])),
				...Object.fromEntries(
					["setRead", "markAllRead", "delete", "deleteMultiple"].map((n) => [n, mutation(n)]),
				),
			},
		},
		trpcClient: {
			forms: Object.fromEntries(["list", "count", "get"].map((n) => [n, raw(n)])),
		},
	};
});

import { neighborOf } from "@/components/admin/connections/rows";
import {
	createLoads,
	createLocalChanges,
	flattenPages,
	INBOX_PAGE_SIZE,
	inGroups,
	toPage,
	useInboxMessages,
} from "../inbox-pages";

afterEach(cleanup);

/** What the server counted from one moment to another. */
const counted = (askedAt: number, answeredAt = askedAt) => ({ askedAt, answeredAt });

const row = (id: string, isRead = true) => ({ id, isRead, createdAt: "2026-01-01T00:00:00.000Z" });
const rows = (count: number) => Array.from({ length: count }, (_, i) => row(`m${i}`));
const wait = () => new Promise((done) => setTimeout(done));
/** A request that is answered when the test says so. */
const held = () => {
	let answer = () => {};
	let refuse = (_error: Error) => {};
	const request = new Promise<void>((resolve, reject) => {
		answer = resolve;
		refuse = reject;
	});
	return { request, answer, refuse };
};

describe("toPage", () => {
	it("shows 50 of 51 and starts the next page after the 50th", () => {
		const page = toPage(rows(INBOX_PAGE_SIZE + 1), 7);
		expect(page.rows).toHaveLength(50);
		expect(page.askedAt).toBe(7);
		expect(page.next).toEqual({ createdAt: "2026-01-01T00:00:00.000Z", id: "m49" });
	});

	it("has no next page after exactly 50, or none", () => {
		expect(toPage(rows(INBOX_PAGE_SIZE), 1).next).toBeNull();
		expect(toPage([], 1).next).toBeNull();
	});
});

it("shows a message that is on two pages once", () => {
	const flat = flattenPages([{ rows: [row("a"), row("b")] }, { rows: [row("b"), row("c")] }]);
	expect(flat.map((r) => r.id)).toEqual(["a", "b", "c"]);
});

describe("createLocalChanges", () => {
	const never = Number.NEGATIVE_INFINITY;
	const later = Number.POSITIVE_INFINITY;

	it("keeps a change over an older answer, and trusts one that was asked for after it", async () => {
		const local = createLocalChanges();
		const save = held();
		const marked = local.mark([row("a", false)], true, () => save.request, vi.fn());
		expect(local.now(row("a", false), never)?.isRead).toBe(true);
		save.answer();
		expect(await marked).toEqual({ done: ["a"] });
		expect(local.now(row("a", false), never)?.isRead).toBe(true);
		expect(local.now(row("a", false), later)?.isRead).toBe(false);
		await local.remove([row("a")], async () => {}, vi.fn());
		expect(local.now(row("a"), never)).toBeNull();
	});

	it("keeps what the server has over an older answer when a mark fails", async () => {
		const local = createLocalChanges();
		await local.mark([row("a", false)], true, async () => {}, vi.fn());
		const onBack = vi.fn();
		const error = new Error("no");
		const failed = local.mark([row("a", true)], false, () => Promise.reject(error), onBack);
		expect(await failed).toEqual({ done: [], error });
		expect(onBack).toHaveBeenCalledExactlyOnceWith(1);
		expect(local.now(row("a", false), never)?.isRead).toBe(true);
	});

	it("sends writes to one message in turn, others at once, and goes on after a failure", async () => {
		const local = createLocalChanges();
		const sent: string[] = [];
		const first = held();
		const send = (name: string, id: string, isRead: boolean, answer: Promise<unknown>) =>
			local.mark(
				[row(id, !isRead)],
				isRead,
				() => {
					sent.push(name);
					return answer;
				},
				vi.fn(),
			);
		const all = [
			send("a1", "a", true, first.request),
			send("a2", "a", false, Promise.resolve()),
			send("b", "b", true, Promise.resolve()),
		];
		await wait();
		expect(sent).toEqual(["a1", "b"]);
		first.refuse(new Error("no"));
		await Promise.all(all);
		expect(sent).toEqual(["a1", "b", "a2"]);
		expect(local.now(row("a"), never)?.isRead).toBe(false);
		expect(local.isBusy()).toBe(false);
	});

	it("saves a mark again when the one before it is still open, and that one fails", async () => {
		const local = createLocalChanges();
		const first = held();
		const onBack = vi.fn();
		const failed = local.mark([row("a", false)], true, () => first.request, onBack);
		const save = vi.fn(async () => {});
		const second = local.mark([row("a", true)], true, save, onBack);
		first.refuse(new Error("no"));
		// The second press says what happened to the message, so the first one says nothing.
		expect(await failed).toEqual({ done: [] });
		expect(await second).toEqual({ done: ["a"] });
		expect(save).toHaveBeenCalledOnce();
		expect(onBack).not.toHaveBeenCalled();
		expect(local.now(row("a", false), never)?.isRead).toBe(true);
	});

	it("holds every group of a mark back from what is asked for later", async () => {
		const local = createLocalChanges();
		const sent: string[] = [];
		const first = held();
		const save = vi.fn((ids: string[]) => {
			sent.push(`mark ${ids.length}`);
			return sent.length === 1 ? first.request : Promise.resolve();
		});
		const mark = local.mark(rows(250), false, save, vi.fn());
		// In the last group, which is not sent yet.
		const one = local.mark([row("m249", false)], true, async () => void sent.push("one"), vi.fn());
		const all = local.markAll({}, async () => void sent.push("all"));
		await wait();
		expect(sent).toEqual(["mark 100"]);
		expect(local.isBusy()).toBe(true);
		first.answer();
		await Promise.all([mark, one, all]);
		expect(sent).toEqual(["mark 100", "mark 100", "mark 50", "one", "all"]);
		expect(local.now(row("m249", false), never)?.isRead).toBe(true);
		expect(local.isBusy()).toBe(false);
	});

	it("says which messages are done when a later group fails", async () => {
		const local = createLocalChanges();
		const save = vi.fn().mockResolvedValueOnce({}).mockRejectedValue(new Error("no"));
		const { done, error } = await local.remove(rows(250), save, vi.fn());
		expect(done).toHaveLength(100);
		expect(error).toBeTruthy();
		expect(save).toHaveBeenCalledTimes(2);
	});

	it("counts on from an answer with what was saved since, or not at all", async () => {
		const local = createLocalChanges();
		await local.mark([row("a", false)], true, async () => {}, vi.fn());
		expect(local.count(5, counted(never), { isRead: false })).toBe(4);
		expect(local.count(5, counted(never), {})).toBe(5);
		expect(local.count(5, counted(later), { isRead: false })).toBe(5);
		expect(local.count(5, counted(never), { isRead: false, blockId: "form" })).toBe(5);
		await local.remove([row("a"), row("b", false)], async () => {}, vi.fn());
		expect(local.count(5, counted(never), {})).toBe(3);
		expect(local.count(5, counted(never), { isRead: false })).toBe(3);
		await local.markAll({}, async () => {});
		expect(local.count(5, counted(never), { isRead: false })).toBe(0);
		expect(local.count(5, counted(never), {})).toBeUndefined();
	});

	it("does not guess whether a count has a change that was sent while the server counted", async () => {
		const local = createLocalChanges();
		const crossed = counted(never, Number.POSITIVE_INFINITY);
		await local.mark([row("a", false)], true, async () => {}, vi.fn());
		expect(local.count(1, crossed, { isRead: false })).toBeUndefined();
		// A mark never changes how many there are.
		expect(local.count(5, crossed, {})).toBe(5);
		await local.remove([row("a")], async () => {}, vi.fn());
		const page = { rows: [row("b")], next: null, askedAt: never };
		expect(local.total([{ ...page, counts: { ...crossed, total: 1 } }], {})).toBeUndefined();
		expect(local.total([{ ...page, counts: { ...counted(never), total: 2 } }], {})).toBe(1);
	});
});

describe("createLoads", () => {
	it("loads one after the other, and once for all who ask meanwhile", async () => {
		const loads = createLoads();
		const log: string[] = [];
		const older = held();
		void loads.older(() => {
			log.push("older");
			return older.request;
		});
		const load = async () => log.push("refresh") > 0;
		const [a, b] = [loads.refresh(load), loads.refresh(load)];
		await wait();
		expect(log).toEqual(["older"]);
		older.refuse(new Error("no"));
		expect(await Promise.all([a, b])).toEqual([true, true]);
		expect(log).toEqual(["older", "refresh"]);
		await loads.refresh(load);
		expect(log).toEqual(["older", "refresh", "refresh"]);
	});

	it("still waits for an older page that was asked for between two refreshes", async () => {
		const loads = createLoads();
		const log: string[] = [];
		const load = async () => log.push("refresh") > 0;
		const older = held();
		void loads.refresh(load);
		void loads.older(() => {
			log.push("older");
			return older.request;
		});
		void loads.refresh(load);
		await wait();
		const last = loads.refresh(load);
		await wait();
		expect(log).toEqual(["refresh", "older"]);
		older.answer();
		await last;
		expect(log).toEqual(["refresh", "older", "refresh"]);
	});
});

describe("neighborOf", () => {
	it("takes the next one that stays, else the one before", () => {
		const ids = ["a", "b", "c", "d"];
		expect(neighborOf(ids, "b", new Set(["b"]))).toBe("c");
		expect(neighborOf(ids, "b", new Set(["b", "c"]))).toBe("d");
		expect(neighborOf(ids, "d", new Set(["d", "c"]))).toBe("b");
		expect(neighborOf(ids, "d", new Set(ids))).toBeNull();
		expect(neighborOf(ids, "not loaded", new Set())).toBeNull();
	});
});

it("makes groups of 100 at most", () => {
	expect(inGroups(rows(250)).map((group) => group.length)).toEqual([100, 100, 50]);
	expect(inGroups([])).toEqual([]);
});

describe("an answer from before a change", () => {
	const all = rows(60).map((m) => ({ ...m, isRead: false, blockId: null }));
	const setUp = async (answers: Record<string, () => Promise<unknown>>) => {
		let unread = all.length;
		server.ask = async (name, input) => {
			const { before, limit = 0, isRead } = (input ?? {}) as Record<string, unknown>;
			if (name === "list") return before ? answers.older?.() : all.slice(0, Number(limit));
			if (name === "count") return { total: isRead === false ? unread : all.length };
			if (name !== "setRead") return { count: unread };
			await answers.setRead?.();
			unread -= 1;
		};
		const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
		const { result } = renderHook(() => useInboxMessages({}, null), {
			wrapper: ({ children }: { children: ReactNode }) =>
				createElement(QueryClientProvider, { client }, children),
		});
		await vi.waitFor(() => expect(result.current.rows).toHaveLength(50));
		await vi.waitFor(() => expect(result.current.unreadHere).toBe(60));
		return { client, result };
	};
	type Marked = Parameters<ReturnType<typeof useInboxMessages>["mark"]>[0];
	const last = [all[59]] as unknown as Marked;

	it("does not put the old state back when an older page was on its way", async () => {
		const older = held();
		const asked = vi.fn(() => older.request.then(() => all.slice(50)));
		const { result } = await setUp({ older: asked });
		act(() => result.current.loadOlder());
		await vi.waitFor(() => expect(asked).toHaveBeenCalledOnce());
		await act(async () => void (await result.current.mark(last, true)));
		older.answer();
		await vi.waitFor(() => expect(result.current.rows).toHaveLength(60));
		expect(result.current.rows.at(-1)).toMatchObject({ id: "m59", isRead: true });
		expect(result.current.rows.at(-2)).toMatchObject({ id: "m58", isRead: false });
	});

	it("does not put the old number in the badge while a change is being saved", async () => {
		const save = held();
		const { client, result } = await setUp({ setRead: () => save.request });
		let marked: Promise<unknown> = Promise.resolve();
		act(() => {
			marked = result.current.mark(last, true);
		});
		await vi.waitFor(() => expect(result.current.unreadHere).toBe(59));
		// The shell asks for the count too, and the server has not saved the change yet.
		await act(() => client.refetchQueries({ queryKey: [["forms", "unreadCount"]] }));
		await act(wait);
		expect(result.current.unreadHere).toBe(59);
		save.answer();
		await act(async () => void (await marked));
	});
});

/**
 * A model of the Inbox: a server with messages, the page's own hook, and a network where
 * every request waits until the test lets the server see it, and then until the test lets
 * the answer go. A seed decides what the person, another device and the network do, so the
 * orders that nobody thought of are tried too.
 */
describe("whatever the order of requests and answers", () => {
	type Filters = { isRead?: boolean; blockId?: string };
	interface Message {
		id: string;
		isRead: boolean;
		blockId: string;
		createdAt: string;
	}
	interface Waiting {
		name: string;
		run: () => unknown;
		fails?: "refused" | "lost";
		/** Set when the server has seen it. */
		answer?: () => void;
		resolve: (value: unknown) => void;
		reject: (error: Error) => void;
	}

	/** mulberry32: the same numbers for the same seed. */
	const randomOf = (seed: number) => {
		let state = seed;
		return () => {
			state = (state + 0x6d2b79f5) | 0;
			let t = Math.imul(state ^ (state >>> 15), 1 | state);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
		};
	};

	function world(count: number, isRead: (i: number) => boolean) {
		const at = (minute: number) => new Date(Date.UTC(2026, 0, 1) + minute * 60_000).toISOString();
		const model = {
			messages: Array.from(
				{ length: count },
				(_, i): Message => ({
					id: `m${i + 1}`,
					isRead: isRead(i),
					blockId: i % 3 ? "a" : "b",
					createdAt: at(-i),
				}),
			),
			waiting: [] as Waiting[],
		};
		let arrived = 0;
		const match = ({ isRead: read, blockId }: Filters = {}) =>
			model.messages.filter(
				(m) => (read === undefined || m.isRead === read) && (!blockId || m.blockId === blockId),
			);
		const setRead = (ids: readonly string[], read: boolean) => {
			for (const m of model.messages) if (ids.includes(m.id)) m.isRead = read;
		};
		const remove = (ids: readonly string[]) => {
			model.messages = model.messages.filter((m) => !ids.includes(m.id));
		};
		const arrive = () => {
			arrived += 1;
			model.messages.unshift({
				id: `n${arrived}`,
				isRead: false,
				blockId: "a",
				createdAt: at(arrived),
			});
		};
		// biome-ignore lint/suspicious/noExplicitAny: what the page sends
		const api: Record<string, (input: any) => unknown> = {
			list: ({ before, limit, ...filters }) =>
				match(filters)
					.filter((m) => !before || m.createdAt < before.createdAt)
					.slice(0, limit)
					.map((m) => ({ ...m })),
			count: (filters) => ({ total: match(filters).length }),
			unreadCount: () => ({ count: match({ isRead: false }).length }),
			get: ({ id }) => {
				const found = model.messages.find((m) => m.id === id);
				return found ? { ...found } : null;
			},
			setRead: ({ ids, isRead: read }) => setRead(ids, read),
			markAllRead: (filters) =>
				setRead(
					match(filters).map((m) => m.id),
					true,
				),
			delete: ({ id }) => remove([id]),
			deleteMultiple: ({ ids }) => remove(ids),
		};
		server.ask = (name, input) =>
			new Promise((resolve, reject) => {
				const copy = input === undefined ? undefined : structuredClone(input);
				model.waiting.push({ name, run: () => api[name]?.(copy) ?? null, resolve, reject });
			});
		const WRITES = ["setRead", "markAllRead", "delete", "deleteMultiple"];
		return Object.assign(model, {
			match,
			setRead,
			remove,
			arrive,
			isWrite: (request: Waiting) => WRITES.includes(request.name),
			onAnswer: (_request: Waiting) => {},
			/** The server sees it now; its answer still waits. */
			see(request: Waiting, fails?: "refused" | "lost") {
				request.fails = fails;
				const value = fails === "refused" ? undefined : request.run();
				request.answer = () => (fails ? request.reject(new Error("no")) : request.resolve(value));
			},
			release(request: Waiting) {
				if (!request.answer) this.see(request);
				model.waiting.splice(model.waiting.indexOf(request), 1);
				this.onAnswer(request);
				request.answer?.();
			},
		});
	}
	type World = ReturnType<typeof world>;

	/** Long enough for an answer to reach the screen, and for what it makes the page ask for. */
	const flush = () =>
		act(async () => {
			for (let i = 0; i < 4; i += 1) await new Promise((done) => setImmediate(done));
		});

	function openInbox(client: QueryClient, filters: Filters, openId: string | null) {
		const wrapper = ({ children }: { children: ReactNode }) =>
			createElement(QueryClientProvider, { client }, children);
		return renderHook(
			(props: { filters: Filters; openId: string | null }) =>
				useInboxMessages(props.filters, props.openId),
			{ wrapper, initialProps: { filters, openId } },
		);
	}
	function setup(net: World, start: Filters = {}) {
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
		});
		let props = { filters: start, openId: null as string | null };
		let view = openInbox(client, props.filters, props.openId);
		const inbox = () => view.result.current;
		/** Lets the server see and answer everything, also what those answers ask for. */
		const answerAll = async () => {
			await flush();
			for (let i = 0; net.waiting.length > 0; i += 1) {
				if (i > 400) throw new Error("The page never stops asking");
				net.release(net.waiting[0] as Waiting);
				await flush();
			}
		};
		return {
			client,
			inbox,
			props: () => props,
			answerAll,
			show(next: Partial<typeof props>) {
				props = { ...props, ...next };
				view.rerender(props);
			},
			/** To another page of the editor and back. */
			comeBack() {
				view.unmount();
				view = openInbox(client, props.filters, props.openId);
			},
			/** What the shell and the Inbox ask for every 30 seconds. */
			poll: () => {
				void client.refetchQueries({ queryKey: [["forms", "unreadCount"]] });
				void client.refetchQueries({ queryKey: [["forms", "list"], "newest", props.filters] });
			},
			/** The tab is shown again. */
			focus: () => {
				void client.refetchQueries({ queryKey: [["forms", "unreadCount"]] });
				void inbox().refresh();
			},
			hasBadge: () => client.getQueryState([["forms", "unreadCount"]])?.status === "success",
			unread: () => client.getQueryData<{ count: number }>([["forms", "unreadCount"]])?.count,
		};
	}
	type Page = ReturnType<typeof setup>;

	/** What is on the screen agrees with the server, whichever messages those are. */
	const expectTrueRows = (net: World, page: Page) => {
		const { rows, message } = page.inbox();
		const saved = new Map(net.messages.map((m) => [m.id, m.isRead]));
		expect(rows.filter((row) => saved.get(row.id) !== row.isRead)).toEqual([]);
		if (message) expect(saved.get(message.id)).toBe(message.isRead);
		// A count that was refused leaves the badge as it was until the next one.
		if (page.hasBadge()) expect(page.unread()).toBe(net.match({ isRead: false }).length);
	};
	/** The screen is what a fresh load of as many pages would show. */
	const expectFresh = (net: World, page: Page) => {
		expectTrueRows(net, page);
		const { rows, total, hasNew, list, message } = page.inbox();
		const all = net.match(page.props().filters);
		const pages = list.data?.pages.length ?? 0;
		expect(rows.map((row) => row.id)).toEqual(
			all.slice(0, pages * INBOX_PAGE_SIZE).map((m) => m.id),
		);
		expect(total).toBe(all.length);
		expect(hasNew).toBe(false);
		expect(page.unread()).toBe(net.match({ isRead: false }).length);
		const { openId } = page.props();
		if (openId) expect(message?.id).toBe(net.messages.find((m) => m.id === openId)?.id);
	};

	/** Requests that change neither the messages nor the badge. */
	const READS = new Set(["list", "count", "get"]);
	type Rows = Page["inbox"] extends () => { rows: infer T } ? T : never;
	const FILTERS: readonly Filters[] = [
		{},
		{ isRead: false },
		{ isRead: true },
		{ blockId: "a" },
		{ blockId: "a", isRead: false },
	];

	async function play(seed: number, log: string[]) {
		const random = randomOf(seed);
		const below = (n: number) => Math.floor(random() * n);
		const pick = <T>(items: readonly T[]) => items[below(items.length)] as T;
		const net = world(105 + below(30), () => random() < 0.5);
		const page = setup(net, pick(FILTERS));
		/** The last state asked for here, and what a delete here was answered for. */
		const asked = new Map<string, { isRead: boolean; at: number }>();
		const gone = new Set<string>();
		let isOnlyHere = true;
		/** After Mark all as read the badge waits for a count that nothing crosses. A refused one leaves it. */
		let isBadgeSure = true;
		let isCountRefused = false;
		let presses = 0;
		/** Mark all as read shows when it is saved, and only over what was asked for before it. */
		const marksOfAll: { at: number; filters: Filters }[] = [];
		net.onAnswer = ({ name, fails }) => {
			if (name === "unreadCount" && fails) isCountRefused = true;
			if (name !== "markAllRead") return;
			const all = marksOfAll.shift();
			if (!all || fails) return;
			isBadgeSure = false;
			for (const { id } of net.match(all.filters)) {
				if ((asked.get(id)?.at ?? 0) < all.at) asked.set(id, { isRead: true, at: all.at });
			}
		};
		await flush();
		const isLoaded = random() < 0.8;
		if (isLoaded) await page.answerAll();
		// Now and then every page is there from the start: more messages than one group.
		if (isLoaded && random() < 0.4) {
			while (page.inbox().list.hasNextPage) {
				act(() => page.inbox().loadOlder());
				await page.answerAll();
			}
		}

		const mark = (messages: readonly { id: string; isRead: boolean }[], isRead: boolean) => {
			presses += 1;
			const at = presses;
			void page
				.inbox()
				.mark(messages as Rows, isRead)
				.then(({ error }) => {
					if (!error) return;
					for (const { id } of messages) if (asked.get(id)?.at === at) asked.delete(id);
				});
			for (const m of messages) asked.set(m.id, { isRead, at });
		};
		const some = () => {
			const { rows } = page.inbox();
			if (random() < 0.3) return rows;
			const from = below(rows.length || 1);
			return rows.slice(from, from + 1 + below(3));
		};
		const steps: Record<string, () => void> = {
			open: () => {
				const { rows } = page.inbox();
				// Often the last one, which the first group of a large mark leaves out.
				const last = random() < 0.3 ? rows.at(-1) : undefined;
				const id = (last ?? (random() < 0.7 ? pick(rows) : pick(net.messages)))?.id;
				if (!id) return;
				act(() => page.show({ openId: id }));
				const { message } = page.inbox();
				if (message && !message.isRead) mark([message], true);
			},
			toggle: () => {
				const { message } = page.inbox();
				if (message) mark([message], !message.isRead);
			},
			markSome: () => mark(some(), random() < 0.5),
			markAll: () => {
				presses += 1;
				const { blockId } = page.props().filters;
				marksOfAll.push({ at: presses, filters: { blockId } });
				void page
					.inbox()
					.markAllRead()
					.catch(() => {});
			},
			remove: () => {
				const messages = some();
				if (messages.length === 0) return;
				void page
					.inbox()
					.remove(messages)
					.then(({ done }) => {
						for (const id of done) gone.add(id);
					});
			},
			older: () => {
				if (page.inbox().list.hasNextPage) page.inbox().loadOlder();
			},
			poll: () => page.poll(),
			focus: () => page.focus(),
			filter: () => page.show({ filters: pick(FILTERS), openId: null }),
			comeBack: () => page.comeBack(),
			elsewhere: () => {
				isOnlyHere = false;
				const ids = [pick(net.messages)?.id ?? ""];
				const what = below(4);
				if (what === 0) net.arrive();
				else if (what === 1) net.remove(ids);
				else net.setRead(ids, what === 2);
			},
		};
		// The ones named twice happen twice as often.
		const names = [...Object.keys(steps), "open", "toggle", "markSome", "older", "focus"];
		// With nothing changed elsewhere more can be said, so most sequences leave it out.
		if (random() < 0.7) names.splice(names.indexOf("elsewhere"), 1);
		const check = () => {
			for (const row of page.inbox().rows) {
				if (gone.has(row.id)) throw new Error(`${row.id} was deleted and came back`);
				const wanted = asked.get(row.id)?.isRead;
				if (isOnlyHere && wanted !== undefined && wanted !== row.isRead) {
					throw new Error(`${row.id} should be ${wanted ? "read" : "unread"}`);
				}
			}
			if (!isOnlyHere) return;
			const isQuiet = !net.waiting.some(net.isWrite);
			if (isQuiet) {
				// Under Unread or Read what was marked here stays, and the number keeps counting it.
				const { filters } = page.props();
				const { total } = page.inbox();
				const real = net.match(filters).length;
				if (filters.isRead === undefined && total !== undefined && total !== real) {
					throw new Error(`Says ${total} of ${real}`);
				}
				// With no write on its way the server has what was asked for last, loaded here or
				// not, and every row says what the server has, also after a write that failed.
				const wrong = net.messages.find((m) => (asked.get(m.id)?.isRead ?? m.isRead) !== m.isRead);
				if (wrong) throw new Error(`${wrong.id} is saved wrong`);
				const saved = new Map(net.messages.map((m) => [m.id, m.isRead]));
				const old = page.inbox().rows.find((row) => saved.get(row.id) !== row.isRead);
				if (old) throw new Error(`${old.id} is shown wrong`);
			}
			// The badge counts what was asked for, also while it is being saved. A delete shows in
			// it when it is saved.
			const isMoving = net.waiting.some(({ name }) => name !== "setRead" && !READS.has(name));
			if (isQuiet && !isMoving) isBadgeSure = true;
			if (!isLoaded || !isBadgeSure || isCountRefused || isMoving) return;
			const unread = net.messages.filter((m) => !(asked.get(m.id)?.isRead ?? m.isRead)).length;
			if (page.unread() === unread) return;
			throw new Error(`The badge says ${page.unread()}, not ${unread}`);
		};
		/** Some networks hold reads back longer than writes, so that more happens meanwhile. */
		const writesFirst = random();
		for (let i = 0; i < 40; i += 1) {
			// The network moves more often than the person, in any order.
			const writes = random() < writesFirst ? net.waiting.filter(net.isWrite) : [];
			const request = random() < 0.6 ? pick(writes.length > 0 ? writes : net.waiting) : undefined;
			if (request) {
				const fails =
					!request.answer && random() < 0.08 ? pick(["refused", "lost"] as const) : undefined;
				log.push(
					`${request.answer ? "answer" : `see${fails ? ` (${fails})` : ""}`} ${request.name}`,
				);
				if (request.answer) net.release(request);
				else {
					if (fails === "lost" && net.isWrite(request)) isOnlyHere = false;
					net.see(request, fails);
				}
			} else {
				const name = pick(names);
				log.push(name);
				act(() => steps[name]?.());
			}
			await flush();
			check();
		}
		// Half of the time the tab is shown again while the last requests, a first load too, still
		// wait. That refresh is asked for after every change, so nothing else is needed. The first
		// count of the badge is not part of it: the shell asks for that one again by itself.
		if (!net.waiting.some(net.isWrite) && random() < 0.5 && page.hasBadge()) {
			log.push("the tab was shown again before the last answers");
			page.focus();
			await page.answerAll();
			expectFresh(net, page);
		}
		await page.answerAll();
		check();
		log.push("everything has answered");
		if (isOnlyHere && page.inbox().list.data) expectTrueRows(net, page);
		page.focus();
		await page.answerAll();
		log.push("the tab was shown again");
		expectFresh(net, page);
	}

	it.each([
		["the only page", 2, {}],
		["the first of two pages", 60, {}],
		["the only page of a form", 9, { blockId: "a" }],
	])(
		"notices a delete somewhere else at any moment of the first load: %s",
		async (_, count, filters) => {
			for (let moment = 0; moment < 8; moment += 1) {
				const net = world(count, () => true);
				const page = setup(net, filters);
				await flush();
				for (let i = 0; i < moment; i += 1) {
					const next = net.waiting.find((request) => !request.answer);
					if (next) net.see(next);
					else {
						for (const request of [...net.waiting]) net.release(request);
						await flush();
					}
				}
				net.remove(["m2"]);
				await page.answerAll();
				// Nobody shows the tab again: only the question of every 30 seconds.
				for (let i = 0; i < 2; i += 1) {
					page.poll();
					await page.answerAll();
				}
				expectFresh(net, page);
				cleanup();
			}
		},
	);

	it("says no number for a form while a failed mark leaves it unknown", async () => {
		const net = world(3, (i) => i !== 1);
		const page = setup(net, { blockId: "a" });
		await page.answerAll();
		const [message] = page.inbox().rows as Rows;
		expect(page.inbox().unreadHere).toBe(1);
		act(() => void page.inbox().mark([message] as Rows, true));
		await page.answerAll();
		act(() => void page.inbox().mark(page.inbox().rows.slice(0, 1) as Rows, false));
		await flush();
		net.see(net.waiting.find(net.isWrite) as Waiting, "refused");
		await page.answerAll();
		expect(page.inbox().rows[0]?.isRead).toBe(true);
		expect(page.inbox().unreadHere).toBeUndefined();
		page.poll();
		await page.answerAll();
		expect(page.inbox().unreadHere).toBe(0);
	});

	it.each([
		["the newest", "m1"],
		["one that is not the newest", "m2"],
	])(
		"brings in an older message that is marked as unread elsewhere, and calls no message new: %s",
		async (_, id) => {
			const net = world(5, (i) => i < 2);
			const page = setup(net, { isRead: false });
			await page.answerAll();
			net.setRead([id], false);
			page.poll();
			await flush();
			while (net.waiting.length > 0) {
				net.release(net.waiting[0] as Waiting);
				await flush();
				expect(page.inbox().hasNew).toBe(false);
			}
			expectFresh(net, page);
			net.arrive();
			page.poll();
			await page.answerAll();
			expect(page.inbox().hasNew).toBe(true);
		},
	);

	// Without this the page hears of an answer after a timer, and 300 sequences take minutes.
	beforeAll(() => notifyManager.setScheduler(queueMicrotask));
	afterAll(() => notifyManager.setScheduler((run) => setTimeout(run)));

	const SEEDS = Number(process.env.INBOX_SEEDS ?? 300);
	const FIRST = Number(process.env.INBOX_SEED ?? 1);
	it(`the screen ends equal to the server (${SEEDS} random sequences)`, {
		timeout: 240_000,
	}, async () => {
		for (let seed = FIRST; seed < FIRST + SEEDS; seed += 1) {
			const log: string[] = [];
			try {
				await play(seed, log);
			} catch (error) {
				throw new Error(`Seed ${seed}: ${log.join(", ")}\n${(error as Error).message}`);
			}
			cleanup();
		}
	});
});
