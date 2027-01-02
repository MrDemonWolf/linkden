"use client";

import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";

/** Marks a history entry whose Back is the list. It outlives a reload, as the entry does. */
const FROM_LIST = "ldFromInboxList";

/** The same query as Tailwind's `lg:`. In rem, so larger text in the browser counts in both. */
export const TWO_PANES_QUERY = "(min-width: 64rem)";

/** Under 1024px, or 64rem of larger text, the list and the message take turns. */
export const isOnePane = (): boolean => !window.matchMedia(TWO_PANES_QUERY).matches;

const cameFromList = (): boolean =>
	(window.history.state as Record<string, unknown> | null)?.[FROM_LIST] === true;

/** The address with these parameters changed; null takes one out. */
function addressWith(changes: Readonly<Record<string, string | null>>): string {
	const params = new URLSearchParams(window.location.search);
	for (const [key, value] of Object.entries(changes)) {
		if (value === null) params.delete(key);
		else params.set(key, value);
	}
	const query = params.toString();
	return query ? `?${query}` : window.location.pathname;
}

/**
 * The open message and the filters live in the address, so a link, a reload and
 * Back keep the view. The router reads these changes by itself. Never pass it its
 * own `history.state`: it then leaves the address it knows alone.
 */
export function useInboxAddress() {
	const params = useSearchParams();
	const messageId = params.get("message") || null;

	const replace = (changes: Readonly<Record<string, string | null>>, state: unknown = null) =>
		window.history.replaceState(state, "", addressWith(changes));

	return {
		messageId,
		filter: params.get("filter"),
		form: params.get("form"),
		/** With one pane this adds a step, so Back returns to the list. */
		open(id: string) {
			if (isOnePane() && !messageId) {
				window.history.pushState({ [FROM_LIST]: true }, "", addressWith({ message: id }));
			} else {
				replace({ message: id }, cameFromList() ? { [FROM_LIST]: true } : null);
			}
		},
		/** Same as Back for a message opened from the list. */
		close() {
			if (isOnePane() && cameFromList()) window.history.back();
			else replace({ message: null });
		},
		/** A changed filter closes the message: the new list may not hold it. */
		setFilters(changes: { filter?: string | null; form?: string | null }) {
			replace({ ...changes, message: null });
		},
	};
}

/** Select mode. Only loaded rows can be selected, in the order of the list. */
export function useInboxSelection(rowIds: readonly string[]) {
	const [isSelecting, setIsSelecting] = useState(false);
	const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
	/** Goes up with each Done, so a late answer can't touch the next selection. */
	const session = useRef(0);
	const checkedIds = useMemo(() => rowIds.filter((id) => picked.has(id)), [rowIds, picked]);
	// A row that left the list leaves the selection for good: it must not be selected
	// again, unseen, when older messages bring it back.
	if (checkedIds.length !== picked.size) setPicked(new Set(checkedIds));
	const isAll = checkedIds.length > 0 && checkedIds.length === rowIds.length;

	return {
		isSelecting,
		session: () => session.current,
		checkedIds,
		isAll,
		isSome: checkedIds.length > 0 && !isAll,
		isChecked: (id: string) => picked.has(id),
		start: () => setIsSelecting(true),
		stop: () => {
			setIsSelecting(false);
			session.current += 1;
			setPicked(new Set());
		},
		toggle: (id: string, isChecked: boolean) =>
			setPicked((old) => {
				const next = new Set(old);
				if (isChecked) next.add(id);
				else next.delete(id);
				return next;
			}),
		toggleAll: () => setPicked(new Set(isAll ? [] : rowIds)),
		/** Messages that are done leave the selection they were picked in. */
		drop: (ids: readonly string[], from: number) => {
			if (from !== session.current) return;
			setPicked((old) => new Set([...old].filter((id) => !ids.includes(id))));
		},
	};
}
