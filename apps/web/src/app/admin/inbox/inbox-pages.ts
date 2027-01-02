"use client";

import {
	focusManager,
	type QueryClient,
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import type { InboxMessage } from "@/components/admin/connections/message";
import { trpc, trpcClient } from "@/utils/trpc";

/** Messages per page. The request asks for one more: a 51st means there are older ones. */
export const INBOX_PAGE_SIZE = 50;
/** forms.setRead and forms.deleteMultiple take at most this many ids. */
export const INBOX_GROUP_SIZE = 100;
/** The API takes no longer message or form id. */
export const INBOX_ID_LENGTH = 100;
/** How often the server is asked for what is new, as the shell does for the unread count. */
const POLL_MS = 30_000;

export interface InboxFilters {
	isRead?: boolean;
	blockId?: string;
}

/** The last message loaded. The next page starts after it, so none is skipped. */
interface Cursor {
	createdAt: string;
	id: string;
}

/** Two numbers of the server, and the time in which it counted, on the clock of this page. */
interface Counts {
	askedAt: number;
	answeredAt: number;
	/** How many match. Undefined when the question failed. */
	total?: number;
	/** How many of the form are unread. */
	unread?: number;
}

/** One answer of the server, as it came. Nothing here ever changes it: see `createLocalChanges`. */
export interface InboxPage<T = InboxMessage> {
	rows: T[];
	next: Cursor | null;
	/** When it was asked for, on the clock of this page. */
	askedAt: number;
	/** The rest only on the first page. The counts are never newer than its rows. */
	counts?: Counts;
	/** The newest message this list knew of: under Unread also one that was read by then. */
	newest?: Cursor | null;
}

type Identified = { id: string };
/** What decides whether a message passes the filters. */
type Row = Identified & { isRead: boolean; blockId?: string | null };

const toCursor = (row: { id: string; createdAt: string | Date } | undefined): Cursor | null =>
	row ? { createdAt: new Date(row.createdAt).toISOString(), id: row.id } : null;

/** The first 50 of up to 51 rows, and where the next page starts. */
export function toPage<T extends Identified & { createdAt: string | Date }>(
	answer: readonly T[],
	askedAt: number,
): InboxPage<T> {
	const rows = answer.slice(0, INBOX_PAGE_SIZE);
	return { rows, askedAt, next: answer.length > INBOX_PAGE_SIZE ? toCursor(rows.at(-1)) : null };
}

/** The loaded pages as one list. A message that is on two of them shows once. */
export function flattenPages<T extends Identified>(
	pages: ReadonlyArray<{ rows: readonly T[] }>,
): T[] {
	const rows = new Map<string, T>();
	for (const page of pages) {
		for (const row of page.rows) if (!rows.has(row.id)) rows.set(row.id, row);
	}
	return [...rows.values()];
}

/** Ids in groups the API accepts. */
export function inGroups<T>(items: readonly T[]): T[][] {
	const groups: T[][] = [];
	for (let i = 0; i < items.length; i += INBOX_GROUP_SIZE) {
		groups.push(items.slice(i, i + INBOX_GROUP_SIZE));
	}
	return groups;
}

const matches = (row: Row, { isRead, blockId }: InboxFilters): boolean =>
	(isRead === undefined || row.isRead === isRead) && (!blockId || row.blockId === blockId);

let ticks = 0;
/** Moments in the order they happened. Two never are the same, as two milliseconds can be. */
const tick = (): number => ++ticks;

/** The last thing asked for one message here. */
interface Change {
	/** When it was asked for, and when it was answered: never, while it is on its way. */
	seq: number;
	at: number;
	/** What it asked for or, when it failed, what the server had before. Undefined: deleted. */
	isRead?: boolean;
	row: Row;
}

/** One write that was answered, for the counts. */
interface Write {
	sentAt: number;
	at: number;
	/** One message, before and after. `after` is null for a delete. */
	before?: Row;
	after?: Row | null;
	/** Mark all as read, of one form or of all. Without this and without `before` it failed. */
	all?: InboxFilters;
}

/** The messages that are done, and why the others are not. */
export interface Outcome {
	done: string[];
	error?: unknown;
}

/**
 * What this browser did to messages, next to the answers of the server. The screen is
 * always "the answer, and on top of it every change it may not know yet". An answer
 * knows a change only when it was ASKED FOR after that change was answered.
 *
 * Writes go to the server one at a time where they touch the same message, in the order
 * they were asked for. "all" waits for every write, and every later one waits for it.
 */
export function createLocalChanges() {
	const changes = new Map<string, Change>();
	/** What the server has for a message while a change to it is on its way. */
	const held = new Map<string, boolean>();
	const writes: Write[] = [];
	let marksOfAll: { seq: number; at: number; filters: InboxFilters }[] = [];
	const last = new Map<string, Promise<unknown>>();
	let lastAll: Promise<unknown> | undefined;
	let open = 0;
	let version = 0;
	const listeners = new Set<() => void>();
	const changed = () => {
		version += 1;
		for (const listener of listeners) listener();
	};

	/** A message as it is now, or null when it was deleted here after `askedAt`. */
	const now = <T extends Row>(row: T, askedAt: number): T | null => {
		const own = changes.get(row.id);
		const isNews = own !== undefined && own.at > askedAt;
		if (isNews && own.isRead === undefined) return null;
		let isRead = isNews ? (own.isRead ?? row.isRead) : row.isRead;
		for (const all of marksOfAll) {
			if (all.at > askedAt && (!isNews || all.seq > own.seq) && matches(row, all.filters)) {
				isRead = true;
			}
		}
		return isRead === row.isRead ? row : { ...row, isRead };
	};

	const queue = async <T>(ids: readonly string[] | "all", run: () => Promise<T>): Promise<T> => {
		const before =
			ids === "all" ? [lastAll, ...last.values()] : [lastAll, ...ids.map((id) => last.get(id))];
		open += 1;
		const answer = Promise.allSettled(before).then(run);
		if (ids === "all") lastAll = answer;
		else for (const id of ids) last.set(id, answer);
		try {
			return await answer;
		} finally {
			open -= 1;
			if (lastAll === answer) lastAll = undefined;
			if (ids !== "all") for (const id of ids) if (last.get(id) === answer) last.delete(id);
			changed();
		}
	};

	const add = (write: Write) => void writes.push(write);

	return {
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		version: () => version,
		isBusy: () => open > 0,
		isTouched: (id: string) => changes.has(id),
		now,

		/**
		 * A count of the server, moved on by the writes it can't know. Undefined when that
		 * is a guess: a write that failed or ran while the server counted, or a mark of all.
		 */
		count(
			value: number | undefined,
			{ askedAt, answeredAt }: Counts,
			filters: InboxFilters,
		): number | undefined {
			let left = value;
			for (const { sentAt, at, before, after, all } of writes) {
				if (at <= askedAt) continue;
				if (all && filters.isRead === false && (!all.blockId || all.blockId === filters.blockId)) {
					left = 0;
				} else if (!before) left = undefined;
				else {
					const by = Number(!!after && matches(after, filters)) - Number(matches(before, filters));
					if (by !== 0 && sentAt < answeredAt) left = undefined;
					else if (left !== undefined) left += by;
				}
			}
			// And what is on its way.
			for (const [id, isRead] of held) {
				const row = changes.get(id)?.row;
				if (!row || left === undefined) continue;
				left += Number(matches(row, filters)) - Number(matches({ ...row, isRead }, filters));
			}
			return left;
		},

		/** The total under the list: down by each deleted message the answer had counted. */
		total(pages: readonly InboxPage<Row>[], filters: InboxFilters): number | undefined {
			const [first] = pages;
			const { counts } = first ?? {};
			if (counts?.total === undefined) return undefined;
			const listed = new Set(pages.flatMap((page) => page.rows.map((row) => row.id)));
			const since = writes.filter((write) => write.at > counts.askedAt);
			const isGuess = filters.isRead !== undefined && since.some((write) => !write.before);
			/** The first write to each message, which has the state the server had counted. */
			const firsts = new Map<string, { before: Row; isCrossed: boolean }>();
			let { total } = counts;
			for (const { before, after, sentAt } of since) {
				if (!before) continue;
				const own = firsts.get(before.id) ?? { before, isCrossed: false };
				own.isCrossed ||= sentAt < counts.answeredAt;
				firsts.set(before.id, own);
				if (after !== null) continue;
				if (own.isCrossed) return undefined;
				if (listed.has(before.id)) total -= 1;
				else if (isGuess) return undefined;
				else if (matches(own.before, filters)) total -= 1;
			}
			return total;
		},

		/** True when the server may have answered `askedAt` without all that was done here. */
		isOlder: (askedAt: number) => open > 0 || writes.some((write) => write.at > askedAt),

		/**
		 * Shows the new state at once and saves it, `INBOX_GROUP_SIZE` at a time. All of
		 * the messages are in the queue from the start: what is asked for later comes later.
		 */
		async mark(
			messages: readonly Row[],
			isRead: boolean,
			save: (ids: string[]) => Promise<unknown>,
			onBack: (count: number) => void,
		): Promise<Outcome> {
			const seq = tick();
			// A row that already says so is saved too while a write to it is open: that one can
			// fail, and Mark all as read turns an unread one to read.
			const isOpen = (id: string) => changes.get(id)?.at === Number.POSITIVE_INFINITY;
			const mayTurnRead = !isRead && lastAll !== undefined;
			const wrong = messages.filter(
				(message) => mayTurnRead || message.isRead !== isRead || isOpen(message.id),
			);
			const left = new Set(wrong.map((message) => message.id));
			const done = () => messages.map((m) => m.id).filter((id) => !left.has(id));
			if (wrong.length === 0) return { done: done() };
			for (const { id, isRead: was, blockId } of wrong) {
				if (!held.has(id)) held.set(id, was);
				changes.set(id, {
					seq,
					at: Number.POSITIVE_INFINITY,
					isRead,
					row: { id, isRead, blockId },
				});
			}
			changed();
			/** Nothing newer was asked for this message. */
			const isLast = (id: string) => changes.get(id)?.seq === seq;
			let sentAt = seq;
			try {
				await queue([...left], async () => {
					for (const group of inGroups(wrong)) {
						const there = group.filter(({ id }) => changes.get(id)?.isRead !== undefined);
						sentAt = tick();
						if (there.length > 0) await save(there.map(({ id }) => id));
						const at = tick();
						for (const { id, blockId } of there) {
							const row = { id, blockId, isRead };
							add({ sentAt, at, before: { ...row, isRead: held.get(id) ?? !isRead }, after: row });
							held.set(id, isRead);
							if (!isLast(id)) continue;
							held.delete(id);
							changes.set(id, { seq, at, isRead, row });
						}
						for (const { id } of group) left.delete(id);
						changed();
					}
				});
				return { done: done() };
			} catch (error) {
				const at = tick();
				// Nobody knows whether it was saved after all.
				add({ sentAt, at });
				let back = 0;
				for (const { id, blockId } of wrong) {
					if (!left.has(id) || !isLast(id)) continue;
					const was = held.get(id) ?? !isRead;
					held.delete(id);
					changes.set(id, { seq, at, isRead: was, row: { id, blockId, isRead: was } });
					if (was !== isRead) back += 1;
				}
				changed();
				if (back > 0) onBack(back);
				// A newer change to all of them says what happened to it itself.
				return { done: done(), ...(back > 0 && { error }) };
			}
		},

		/** Every message that is unread when this is sent, of one form or of all, loaded or not. */
		async markAll(filters: InboxFilters, save: () => Promise<unknown>): Promise<void> {
			const seq = tick();
			let sentAt = seq;
			try {
				await queue("all", async () => {
					sentAt = tick();
					await save();
					const at = tick();
					marksOfAll = [...marksOfAll, { seq, at, filters }];
					add({ sentAt, at, all: filters });
					// What still waits was asked for later. If it fails, "read" comes back.
					for (const id of held.keys()) {
						const row = changes.get(id)?.row;
						if (row && matches(row, filters)) held.set(id, true);
					}
				});
			} catch (error) {
				add({ sentAt, at: tick() });
				changed();
				throw error;
			}
		},

		/** Takes each group away when it is deleted. */
		async remove<T extends Row>(
			messages: readonly T[],
			save: (ids: string[]) => Promise<unknown>,
			onGone: (unread: number) => void,
		): Promise<Outcome> {
			const seq = tick();
			const done: string[] = [];
			let sentAt = seq;
			try {
				await queue(
					messages.map((message) => message.id),
					async () => {
						for (const group of inGroups(messages)) {
							sentAt = tick();
							await save(group.map(({ id }) => id));
							const at = tick();
							let unread = 0;
							for (const message of group) {
								const { id, blockId } = message;
								done.push(id);
								const shown = now(message, seq);
								// Another delete that was asked for before this one took it away.
								if (!shown) continue;
								if (!shown.isRead) unread += 1;
								const before = { id, blockId, isRead: held.get(id) ?? shown.isRead };
								add({ sentAt, at, before, after: null });
								held.delete(id);
								changes.set(id, { seq, at, row: before });
							}
							onGone(unread);
							changed();
						}
					},
				);
				return { done };
			} catch (error) {
				add({ sentAt, at: tick() });
				changed();
				return { done, error };
			}
		},
	};
}

/**
 * Loads one at a time, and none is lost. A refresh that is asked for while something
 * loads runs after it, once for all who asked. An older page waits for a refresh.
 */
export function createLoads() {
	let tail: Promise<unknown> = Promise.resolve();
	let waiting: Promise<boolean> | undefined;
	return {
		refresh(load: () => Promise<boolean>): Promise<boolean> {
			if (!waiting) {
				waiting = tail.then(() => {
					waiting = undefined;
					return load();
				});
				tail = waiting.catch(() => {});
			}
			return waiting;
		},
		older(load: () => Promise<unknown>): Promise<unknown> {
			const answer = tail.then(() => load());
			tail = answer.catch(() => {});
			return answer;
		},
	};
}

type LocalChanges = ReturnType<typeof createLocalChanges> & {
	unread?: number;
	/** Loads the list of the Inbox that is on screen now. Unset while none is. */
	refresh?: () => Promise<boolean>;
};
/** Kept as long as the answers are: a write can still run when the Inbox is opened again. */
const byClient = new WeakMap<QueryClient, LocalChanges>();
const localChangesOf = (client: QueryClient): LocalChanges => {
	const local = byClient.get(client) ?? createLocalChanges();
	byClient.set(client, local);
	return local;
};

/**
 * The loaded messages, the open one, and everything that changes them. The query cache
 * holds only answers of the server; `local` holds what was done here. They meet in one
 * place, when they are shown, so no answer can put an old state back, however late.
 *
 * A read state never loads the list again: under the Unread filter that would take the
 * message away while it is being read.
 */
export function useInboxMessages(filters: InboxFilters, openId: string | null) {
	const qc = useQueryClient();
	const listsKey = trpc.forms.list.pathKey();
	const queryKey = [...listsKey, { inbox: filters }];
	const unreadKey = trpc.forms.unreadCount.queryKey();
	const local = localChangesOf(qc);
	const version = useSyncExternalStore(local.subscribe, local.version, local.version);
	const [loads] = useState(createLoads);
	const unreadFilters: InboxFilters = {
		...(filters.blockId && { blockId: filters.blockId }),
		isRead: false,
	};

	/**
	 * Asked and answered before the rows are asked for. What changes between the two is then
	 * in the rows and not in the counts, so the next poll sees a difference and loads the list.
	 * Asked together, the counts could know a delete that the rows do not: nothing would ever
	 * notice that row. Without the counts the list still shows.
	 */
	const askCounts = async (): Promise<Counts> => {
		const askedAt = tick();
		const ask = (which: InboxFilters) =>
			trpcClient.forms.count.query(which).then(
				(answer) => answer.total,
				() => undefined,
			);
		const [total, unread] = await Promise.all([ask(filters), ask(unreadFilters)]);
		return { askedAt, answeredAt: tick(), total, unread };
	};

	const list = useInfiniteQuery({
		queryKey,
		queryFn: async ({ pageParam, signal }): Promise<InboxPage> => {
			const counts = pageParam ? undefined : await askCounts();
			signal.throwIfAborted();
			const askedAt = tick();
			const request = trpcClient.forms.list.query(
				{ ...filters, limit: INBOX_PAGE_SIZE + 1, ...(pageParam && { before: pageParam }) },
				{ signal },
			);
			if (!counts) return toPage(await request, askedAt);
			// Marked as unread somewhere else, a message this old is not a new one.
			const latest =
				filters.isRead === false
					? trpcClient.forms.list
							.query({ ...(filters.blockId && { blockId: filters.blockId }), limit: 1 }, { signal })
							.then(
								([row]) => row,
								() => undefined,
							)
					: undefined;
			const [rows, newestOfAll] = await Promise.all([request, latest]);
			const known = newestOfAll?.isRead ? newestOfAll : rows[0];
			return { ...toPage(rows, askedAt), counts, newest: toCursor(known) };
		},
		initialPageParam: null as Cursor | null,
		getNextPageParam: (page) => page.next,
		// `refresh` does this below: here it would join an older page that loads, and be lost.
		refetchOnWindowFocus: false,
		// A filter that is chosen again starts at the first 50.
		gcTime: 0,
		meta: {
			/** A failed older page says so under the list, not in the toast for failed refreshes. */
			get skipErrorToast() {
				return Boolean(qc.getQueryState(queryKey)?.fetchMeta?.fetchMore);
			},
		},
	});
	const pages = list.data?.pages;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `version` says when `local` changed
	const rows = useMemo(
		() =>
			flattenPages(
				(pages ?? []).map((page) => ({
					rows: page.rows.flatMap((row) => local.now(row, page.askedAt) ?? []),
				})),
			),
		[pages, local, version],
	);

	// ─── The open message, on any page and under any filter ─────────────
	const listed = rows.find((row) => row.id === openId);
	// A longer id is not one of ours: the message is gone, and the API would refuse to look.
	const canAsk = openId !== null && openId.length <= INBOX_ID_LENGTH;
	const messageKey = [...trpc.forms.get.pathKey(), { inbox: openId }];
	const linked = useQuery({
		queryKey: messageKey,
		queryFn: async ({ signal }) => {
			const askedAt = tick();
			return { row: await trpcClient.forms.get.query({ id: openId ?? "" }, { signal }), askedAt };
		},
		enabled: canAsk && !listed && !list.isPending,
		// `refresh` does this one too: here it would be a second request.
		refetchOnWindowFocus: false,
	});
	// A refresh can take the open message out of the list. It then stays open from here.
	const source = pages?.find((page) => page.rows.some((row) => row.id === openId));
	useEffect(() => {
		const row = source?.rows.find((other) => other.id === openId);
		if (!row || !source) return;
		qc.setQueryData<{ row: InboxMessage | null; askedAt: number }>(
			[...trpc.forms.get.pathKey(), { inbox: openId }],
			(old) => (old && old.askedAt > source.askedAt ? old : { row, askedAt: source.askedAt }),
		);
	}, [qc, source, openId]);
	const answer = linked.data;
	/** Undefined while it loads or after a failure, null when it is gone. */
	const message: InboxMessage | null | undefined = canAsk
		? (listed ?? (answer?.row && local.now(answer.row, answer.askedAt)))
		: null;

	// ─── Loading the list again ─────────────────────────────────────────
	const { refetch, fetchNextPage } = list;
	const refresh = useCallback(
		() =>
			loads.refresh(async () => {
				// Without data yet, asking again would join the first load, which can be from before
				// what this refresh is for. So a first load that still runs is stopped.
				const isFirstLoad = (query: { state: { data: unknown } }) => query.state.data === undefined;
				await Promise.all(
					[trpc.forms.list.pathKey(), trpc.forms.get.pathKey()].map((queryKey) =>
						qc.cancelQueries({ queryKey, type: "active", predicate: isFirstLoad }),
					),
				);
				// Only the one that is open and not in the list asks.
				void qc.invalidateQueries({ queryKey: trpc.forms.get.pathKey() });
				return !(await refetch()).isError;
			}),
		[loads, qc, refetch],
	);
	useLayoutEffect(() => {
		local.refresh = refresh;
		return () => {
			if (local.refresh === refresh) local.refresh = undefined;
		};
	}, [local, refresh]);
	/**
	 * For what comes after a write. The Inbox that sent it can be closed by then, and its own
	 * refresh would stop the first load of the one that is open without asking again.
	 */
	const refreshShown = () => local.refresh?.() ?? Promise.resolve(true);
	const [isLoadingOlder, setIsLoadingOlder] = useState(false);
	const loadOlder = () => {
		setIsLoadingOlder(true);
		void loads.older(() => fetchNextPage()).finally(() => setIsLoadingOlder(false));
	};
	useEffect(() => focusManager.subscribe((isFocused) => void (isFocused && refresh())), [refresh]);

	// ─── What changed on the server ─────────────────────────────────────
	// Asked every 30 seconds: the newest message these filters let through, and the counts.
	const newest = useQuery({
		queryKey: [...listsKey, "newest", filters],
		queryFn: async ({ signal }) => {
			// The counts first here too: a message that comes in between is then offered as new.
			const counts = await askCounts();
			signal.throwIfAborted();
			const [row] = await trpcClient.forms.list.query({ ...filters, limit: 1 }, { signal });
			return { message: toCursor(row), counts };
		},
		enabled: pages !== undefined,
		initialData: null,
		staleTime: POLL_MS,
		refetchInterval: POLL_MS,
		meta: { skipErrorToast: true },
	});
	const first = pages?.[0];
	const poll = newest.data;
	// An answer from before the list was asked for says nothing: the list is newer. And a
	// message that was changed here is known, also when the filter keeps it out of the rows.
	const hasNew =
		!!first &&
		!!poll?.message &&
		poll.counts.askedAt >= first.askedAt &&
		!rows.some((row) => row.id === poll.message?.id) &&
		poll.message.id !== first.newest?.id &&
		!local.isTouched(poll.message.id) &&
		(!first.newest || poll.message.createdAt >= first.newest.createdAt);

	// The counts are not what the list and the changes here make them: something was read,
	// marked or deleted in another tab or on another device. With a new message at the top
	// that waits for "Show new messages", which loads the list too.
	const known = first?.counts;
	const seen = poll?.counts;
	const isBehind =
		!!known &&
		!!seen &&
		!list.isFetching &&
		seen.askedAt > first.askedAt &&
		!local.isOlder(seen.askedAt) &&
		!(hasNew && filters.isRead !== true) &&
		((seen.total !== undefined && seen.total !== local.count(known.total, known, filters)) ||
			(seen.unread !== undefined &&
				seen.unread !== local.count(known.unread, known, unreadFilters)));
	const asked = seen?.askedAt;
	const handled = useRef<number | undefined>(undefined);
	useEffect(() => {
		// Once for each answer, also when the refresh fails.
		if (!isBehind || handled.current === asked) return;
		handled.current = asked;
		void refresh();
	}, [isBehind, asked, refresh]);

	// The badge. The shell asks for this count too, and its answer can cross a change here.
	const { data: unreadAnswer, dataUpdatedAt: countedAt } = useQuery(
		trpc.forms.unreadCount.queryOptions(),
	);
	const unread = unreadAnswer?.count;
	const { refetch: askNewest } = newest;
	const hasList = pages !== undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: an answer with the same number counts too
	useEffect(() => {
		if (unread === undefined || unread === local.unread) return;
		if (local.isBusy() && local.unread !== undefined) {
			qc.setQueryData(trpc.forms.unreadCount.queryKey(), { count: local.unread });
			return;
		}
		const isFirst = local.unread === undefined;
		local.unread = unread;
		// Sooner than the next 30 seconds.
		if (!isFirst && hasList) void askNewest();
	}, [qc, local, unread, countedAt, askNewest, hasList]);

	const setRead = useMutation(trpc.forms.setRead.mutationOptions());
	const deleteOne = useMutation(trpc.forms.delete.mutationOptions());
	const deleteMany = useMutation(trpc.forms.deleteMultiple.mutationOptions());
	const markAll = useMutation(trpc.forms.markAllRead.mutationOptions());

	const setUnread = (next: number) => {
		// An answer that is on its way was counted before this change.
		void qc.cancelQueries({ queryKey: unreadKey });
		qc.setQueryData(unreadKey, (old) => old && { count: Math.max(0, next) });
		local.unread = qc.getQueryData(unreadKey)?.count;
	};
	const moveUnread = (by: number) => setUnread((qc.getQueryData(unreadKey)?.count ?? 0) + by);
	const recount = async () => {
		// The first count of all is not cut off by the next one, so it is cut off here.
		await qc.cancelQueries({ queryKey: unreadKey });
		await qc.invalidateQueries({ queryKey: unreadKey });
	};

	/** Any number of messages. When some can't be saved, what the server has comes back. */
	const mark = async (messages: readonly InboxMessage[], isRead: boolean): Promise<Outcome> => {
		const count = messages.filter((m) => m.isRead !== isRead).length;
		if (count > 0) moveUnread(isRead ? -count : count);
		const outcome = await local.mark(
			messages,
			isRead,
			(ids) => setRead.mutateAsync({ ids, isRead }),
			(back) => moveUnread(isRead ? back : -back),
		);
		void recount();
		return outcome;
	};

	/** Marks every unread message, or those of the form that is chosen, then loads the list again. */
	const markAllRead = async (): Promise<void> => {
		const { blockId } = filters;
		await local
			.markAll(blockId ? { blockId } : {}, () =>
				markAll.mutateAsync(blockId ? { blockId } : undefined),
			)
			.then(() => {
				// A later mark that still waits has moved the count already: then the recount tells.
				if (!blockId && !local.isBusy()) setUnread(0);
			})
			.finally(() => void recount());
		// Not awaited: the messages are marked, and a slow list is not part of that.
		void refreshShown();
	};

	const remove = async (messages: readonly InboxMessage[]): Promise<Outcome> => {
		const outcome = await local.remove(
			messages,
			(ids): Promise<unknown> =>
				ids.length === 1
					? deleteOne.mutateAsync({ id: ids[0] as string })
					: deleteMany.mutateAsync({ ids }),
			(count) => moveUnread(-count),
		);
		void recount();
		return outcome;
	};

	// Everything loaded was deleted and there are older ones: load the list again.
	const isDrained = rows.length === 0 && list.hasNextPage;
	// Not after a failed older page: that one is not a failure of the list.
	const { isRefetchError } = list;
	useEffect(() => {
		if (isDrained && !isRefetchError) void refresh();
	}, [isDrained, isRefetchError, refresh]);

	const isPollNewer = !!seen && seen.askedAt > (first?.askedAt ?? 0) && seen.unread !== undefined;
	const counted = isPollNewer ? seen : known;
	const formUnread = counted && local.count(counted.unread, counted, unreadFilters);

	return {
		list,
		rows,
		total: pages && local.total(pages, filters),
		isDrained,
		message,
		linked,
		hasNew,
		/** Unread messages that Mark all as read would mark. Undefined while that is not known. */
		unreadHere: filters.blockId === undefined ? unread : formUnread && Math.max(0, formUnread),
		refresh: refreshShown,
		loadOlder,
		isLoadingOlder: isLoadingOlder || list.isFetchingNextPage,
		mark,
		markAllRead,
		remove,
	};
}
