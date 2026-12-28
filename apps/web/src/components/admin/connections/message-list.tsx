"use client";

import { ArrowUp, CircleAlert } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { neighborOf } from "@/app/admin/inbox/inbox-pages";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ConnectionListItem } from "./connection-list-item";
import type { InboxMessage } from "./message";

/** Draws the list again each minute, so the times stay true while nothing else changes. */
function useMinuteTick() {
	const [, tick] = useState(0);
	useEffect(() => {
		const timer = setInterval(() => tick((count) => count + 1), 60_000);
		return () => clearInterval(timer);
	}, []);
}

/** Calls `onLeave` when this leaves the page while focus is inside it. */
export function useFocusedLeave(ref: RefObject<HTMLElement | null>, onLeave: () => void) {
	const latest = useRef(onLeave);
	useLayoutEffect(() => {
		latest.current = onLeave;
	});
	useLayoutEffect(() => {
		const element = ref.current;
		// Runs while the element is still in the page.
		return () => {
			if (element?.contains(document.activeElement)) latest.current();
		};
	}, [ref]);
}

/** With large text on a phone the words wrap: a list is too narrow for them on one line. */
const WRAPS = "h-auto max-w-full py-1 whitespace-normal";

/** Above the rows, or above the words of an empty list. */
export function ShowNewButton({
	isLoading,
	onPress,
	onFocusedLeave,
	className,
}: {
	isLoading: boolean;
	onPress: () => void;
	onFocusedLeave: () => void;
	className?: string;
}) {
	const button = useRef<HTMLButtonElement>(null);
	useFocusedLeave(button, onFocusedLeave);
	return (
		<div className={cn("flex justify-center p-2", className)}>
			<Button
				ref={button}
				variant="outline"
				size="sm"
				className={cn(WRAPS, "min-h-(--control-height-compact)")}
				loading={isLoading}
				loadingText="Loading…"
				onClick={onPress}
			>
				<ArrowUp aria-hidden="true" />
				Show new messages
			</Button>
		</div>
	);
}

function LoadOlderButton({
	isLoading,
	hasFailed,
	onPress,
	onFocusedLeave,
}: {
	isLoading: boolean;
	hasFailed: boolean;
	onPress: () => void;
	onFocusedLeave: () => void;
}) {
	const button = useRef<HTMLButtonElement>(null);
	useFocusedLeave(button, onFocusedLeave);
	return (
		<Button
			ref={button}
			variant="outline"
			className={cn(WRAPS, "min-h-(--control-height)")}
			loading={isLoading}
			loadingText="Loading…"
			onClick={onPress}
		>
			{hasFailed ? "Try again" : "Load older messages"}
		</Button>
	);
}

interface MessageListProps {
	rows: readonly InboxMessage[];
	openId: string | null;
	onOpen: (id: string) => void;
	isSelecting: boolean;
	isChecked: (id: string) => boolean;
	onCheck: (id: string, isChecked: boolean) => void;
	/** The row with focus went away in a refresh: the one to go to, or null when none is left. */
	onFocusedRowGone: (nextId: string | null) => void;

	showNew: boolean;
	isLoadingNew: boolean;
	onShowNew: () => void;
	onShowNewGone: () => void;

	/** False for a list that had nothing older from the start. */
	hasPages: boolean;
	hasOlder: boolean;
	isLoadingOlder: boolean;
	olderFailed: boolean;
	total: number | undefined;
	onLoadOlder: () => void;
	/** The last page took the button away while it had focus. */
	onLastPage: () => void;
}

/** The loaded messages, with what is newer above them and what is older below. */
export function MessageList(props: MessageListProps) {
	const { rows, hasOlder, olderFailed, total } = props;
	useMinuteTick();
	const list = useRef<HTMLUListElement>(null);
	// With its last row the whole list goes, and nothing below runs any more.
	useFocusedLeave(list, () => props.onFocusedRowGone(null));
	const focusedId = useRef<string | null>(null);
	const lastIds = useRef<string[]>([]);

	useLayoutEffect(() => {
		const before = lastIds.current;
		const ids = rows.map((row) => row.id);
		lastIds.current = ids;
		const id = focusedId.current;
		if (id === null || ids.includes(id)) return;
		focusedId.current = null;
		// A removed element gives no blur, and leaves focus on the body.
		if (document.activeElement !== document.body) return;
		const stay = new Set(ids);
		props.onFocusedRowGone(
			neighborOf(before, id, new Set(before.filter((other) => !stay.has(other)))),
		);
	});

	let status = "";
	if (olderFailed) status = "Couldn't load older messages";
	else if (!hasOlder) status = `Showing all ${rows.length} message${rows.length === 1 ? "" : "s"}`;
	else if (total === undefined) status = `Showing the newest ${rows.length}`;
	else status = `Showing ${rows.length} of ${Math.max(total, rows.length)}`;

	return (
		<Card className="gap-0 py-0 sm:gap-0 sm:py-0 lg:short:max-h-none lg:max-h-(--inbox-pane)">
			{props.showNew && (
				<ShowNewButton
					isLoading={props.isLoadingNew}
					onPress={props.onShowNew}
					onFocusedLeave={props.onShowNewGone}
					className="border-b border-border"
				/>
			)}
			<div data-inbox-scroll="" className="min-h-0 overflow-y-auto overscroll-contain">
				<ul
					ref={list}
					aria-label="Messages"
					className="divide-y divide-border"
					onFocus={(event) => {
						focusedId.current = (event.target as HTMLElement).dataset.message ?? null;
					}}
					onBlur={() => {
						focusedId.current = null;
					}}
				>
					{rows.map((row) => (
						<ConnectionListItem
							key={row.id}
							connection={row}
							isSelected={props.openId === row.id}
							isChecked={props.isChecked(row.id)}
							onSelect={() => props.onOpen(row.id)}
							onCheck={(checked) => props.onCheck(row.id, checked)}
							showCheckbox={props.isSelecting}
						/>
					))}
				</ul>
				{props.hasPages && (
					<div className="flex flex-col items-center gap-2 border-t border-border px-4 py-4">
						{hasOlder && (
							<LoadOlderButton
								isLoading={props.isLoadingOlder}
								hasFailed={olderFailed}
								onPress={props.onLoadOlder}
								onFocusedLeave={props.onLastPage}
							/>
						)}
						<p
							role="status"
							className="flex items-center gap-1.5 text-helper text-muted-foreground tabular-nums"
						>
							{olderFailed && (
								<CircleAlert className="size-3.5 shrink-0 text-destructive" aria-hidden="true" />
							)}
							{status}
						</p>
					</div>
				)}
			</div>
		</Card>
	);
}
