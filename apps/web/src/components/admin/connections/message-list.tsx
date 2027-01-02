"use client";

import { DEFAULT_RETENTION } from "@linkden/validators/retention";
import { ArrowUp, CircleAlert } from "lucide-react";
import Link from "next/link";
import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useAdminTimeZone } from "@/components/admin/analytics/admin-time-zone";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ConnectionListItem } from "./connection-list-item";
import type { InboxMessage } from "./message";
import { useMinute } from "./received";
import { neighborOf } from "./rows";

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

const LINK =
	"rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75";

/** Above the rows, or above the words of an empty list. */
export function ShowNewButton({
	isLoading,
	onPress,
	onFocusedLeave,
	floats,
}: {
	isLoading: boolean;
	onPress: () => void;
	onFocusedLeave: () => void;
	/** Over the top edge of the list, so no row moves when it comes or goes. */
	floats?: "alone" | "under the select bar";
}) {
	const button = useRef<HTMLButtonElement>(null);
	useFocusedLeave(button, onFocusedLeave);
	return (
		<div
			className={cn(
				"flex justify-center p-2",
				// With very large text on a phone it would cover a whole row, so there it stands above them.
				floats &&
					"@min-[16rem]:pointer-events-none @min-[16rem]:sticky @min-[16rem]:z-10 @min-[16rem]:h-0 @min-[16rem]:items-start @min-[16rem]:p-0",
				floats === "alone" && "top-[calc(var(--shell-header-height,65px)+1rem)]",
				floats === "under the select bar" &&
					"top-[calc(var(--shell-header-height,65px)+8rem)] lg:top-[calc(var(--shell-header-height,65px)+1rem)]",
			)}
		>
			<Button
				ref={button}
				variant="outline"
				size="sm"
				className={cn(
					WRAPS,
					"min-h-(--control-height-compact)",
					floats &&
						"@min-[16rem]:pointer-events-auto @min-[16rem]:-mt-2 @min-[16rem]:shadow-overlay",
				)}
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
	/** Moves focus from the open message's row to the message. */
	onGoToMessage: () => void;
	/** Moves focus from a checkbox to what can be done with the selection. */
	onGoToActions: () => void;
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
	const timeZone = useAdminTimeZone();
	const minute = useMinute();
	const latest = useRef(props);
	useLayoutEffect(() => {
		latest.current = props;
	});
	// The same functions each time, so a row that did not change is not drawn again.
	const open = useCallback((id: string) => latest.current.onOpen(id), []);
	const goToMessage = useCallback(() => latest.current.onGoToMessage(), []);
	const goToActions = useCallback(() => latest.current.onGoToActions(), []);
	/** The row whose checkbox was pressed last has the way back to the actions above the list. */
	const [checkedLast, setCheckedLast] = useState<string | null>(null);
	const check = useCallback((id: string, isChecked: boolean) => {
		setCheckedLast(id);
		latest.current.onCheck(id, isChecked);
	}, []);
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
	if (olderFailed) status = "Couldn't load older messages.";
	else if (!hasOlder) status = `Showing all ${rows.length} message${rows.length === 1 ? "" : "s"}`;
	else if (total === undefined) status = `Showing the newest ${rows.length}`;
	else status = `Showing ${rows.length} of ${Math.max(total, rows.length)}`;

	return (
		<>
			{props.showNew && (
				<ShowNewButton
					isLoading={props.isLoadingNew}
					onPress={props.onShowNew}
					onFocusedLeave={props.onShowNewGone}
					floats={props.isSelecting ? "under the select bar" : "alone"}
				/>
			)}
			<Card className="gap-0 py-0 sm:gap-0 sm:py-0 lg:short:max-h-none lg:max-h-(--inbox-pane)">
				<div data-inbox-scroll="" className="min-h-0 overflow-y-auto overscroll-contain">
					<ul
						ref={list}
						aria-label="Messages"
						className="divide-y divide-border"
						onFocus={(event) => {
							// Also from "Go to message", which stands in the row.
							focusedId.current =
								(event.target as HTMLElement)
									.closest("li")
									?.querySelector<HTMLElement>("[data-message]")?.dataset.message ?? null;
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
								onSelect={open}
								onGoToMessage={goToMessage}
								onGoToActions={goToActions}
								onCheck={check}
								isLastChecked={row.id === checkedLast}
								showCheckbox={props.isSelecting}
								timeZone={timeZone}
								now={minute}
							/>
						))}
					</ul>
					<div className="flex flex-col items-center gap-2 border-t border-border px-4 py-4">
						{props.hasPages && (
							<>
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
									className="flex items-center gap-2 text-helper text-muted-foreground tabular-nums"
								>
									{olderFailed && (
										<CircleAlert
											className="size-3.5 shrink-0 text-destructive"
											aria-hidden="true"
										/>
									)}
									{status}
								</p>
							</>
						)}
						<p className="text-center text-helper text-muted-foreground">
							Messages are deleted after {DEFAULT_RETENTION.contactsDays} days. To keep them,{" "}
							<Link href="/admin/settings/data" className={LINK}>
								download a backup in Settings
							</Link>
							.
						</p>
					</div>
				</div>
			</Card>
		</>
	);
}
