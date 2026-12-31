"use client";

import { Checkbox } from "@linkden/ui";
import { memo, useId } from "react";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { GoTo } from "./go-to";
import { type InboxMessage, senderName } from "./message";
import { receivedLabel } from "./received";

const PREVIEW_LENGTH = 160;

/** Cutting at a word may cost this much of the text. A long link or Japanese has no space for longer. */
const LAST_WORD_LENGTH = 40;

/** The start of a message on one line, cut at a word: a screen reader reads all of it on every row. */
export function preview(message: string): string {
	const text = message.replace(/\s+/g, " ").trim();
	if (!text) return "No message";
	if (text.length <= PREVIEW_LENGTH) return text;
	const start = text.slice(0, PREVIEW_LENGTH);
	const space = start.lastIndexOf(" ");
	const cut = space > PREVIEW_LENGTH - LAST_WORD_LENGTH ? start.slice(0, space) : start;
	// Without a space near the end the cut is anywhere, but never inside a character.
	return `${cut.replace(/[\uD800-\uDBFF]$/, "")}…`;
}

interface ConnectionListItemProps {
	connection: Pick<InboxMessage, "id" | "name" | "message" | "isRead"> & {
		createdAt: string | Date;
	};
	isSelected: boolean;
	isChecked: boolean;
	onSelect: (id: string) => void;
	onGoToMessage: () => void;
	onGoToActions: () => void;
	onCheck: (id: string, isChecked: boolean) => void;
	/** Its checkbox was pressed last. */
	isLastChecked: boolean;
	/** Select mode: the row's one control is its checkbox, and nothing opens. */
	showCheckbox: boolean;
	timeZone: string | undefined;
	/** The minute the time is worked out for. Read from the clock in here, the compiler would keep it. */
	now: number;
}

/** Drawn again only when something of its own changed: a list can hold hundreds. */
export const ConnectionListItem = memo(function ConnectionListItem({
	connection,
	isSelected,
	isChecked,
	onSelect,
	onGoToMessage,
	onGoToActions,
	isLastChecked,
	onCheck,
	showCheckbox,
	timeZone,
	now,
}: ConnectionListItemProps) {
	const id = useId();
	const isMarked = showCheckbox ? isChecked : isSelected;
	const name = senderName(connection);
	// On the accent fill muted text is too faint.
	const quiet = isMarked ? "text-foreground" : "text-muted-foreground";
	const details = `${id}-time ${id}-text`;

	return (
		<li
			data-selected={isMarked || undefined}
			className={cn(
				"relative",
				isMarked &&
					"bg-accent before:absolute before:inset-y-0 before:start-0 before:w-[3px] before:bg-accent-foreground",
			)}
		>
			{/* Covers the row. What is on top of it is beside it in the page, so the tint shows once. */}
			{showCheckbox ? (
				// biome-ignore lint/a11y/noLabelWithoutControl: it names nothing; the checkbox has its own label
				<label htmlFor={`${id}-box`} className="absolute inset-0 cursor-pointer state-layer" />
			) : (
				<>
					<button
						type="button"
						data-message={connection.id}
						aria-current={isSelected ? "true" : undefined}
						aria-labelledby={connection.isRead ? `${id}-name` : `${id}-name ${id}-unread`}
						aria-describedby={details}
						onClick={() => onSelect(connection.id)}
						// Focus arrives here after a delete: Enter still held on the dialog must not open this one.
						onKeyDown={(event) => {
							if (event.repeat && event.key === "Enter") event.preventDefault();
						}}
						className="absolute inset-0 cursor-pointer state-layer focus-ring-inset"
					/>
					{isSelected && (
						<GoTo onPress={onGoToMessage} className="focus:inset-y-2 focus:end-2 focus:h-auto">
							Go to message
						</GoTo>
					)}
				</>
			)}
			<div className="pointer-events-none flex min-h-16 items-center gap-[min(0.75rem,5%)] px-[min(1rem,6%)] py-2.5 pointer-coarse:min-h-18">
				{/* The checkbox takes the place of the circle, so nothing in the row moves. */}
				<span className="relative flex size-8 shrink-0 items-center justify-center">
					{showCheckbox ? (
						<Checkbox
							id={`${id}-box`}
							data-message={connection.id}
							checked={isChecked}
							onCheckedChange={(checked) => onCheck(connection.id, checked)}
							aria-label={`Select message from ${name}`}
							aria-describedby={connection.isRead ? details : `${id}-unread ${details}`}
							className={cn(
								// Focus never lands behind the select bar, which stays at the top under 1024px.
								"pointer-events-auto max-lg:scroll-mt-32",
								isChecked &&
									"border-accent-foreground! data-checked:not-data-disabled:hover:border-accent-foreground",
							)}
						/>
					) : (
						<span
							aria-hidden="true"
							className={cn(
								"flex size-8 items-center justify-center overflow-hidden rounded-full text-caption whitespace-nowrap text-muted-foreground",
								// On the accent fill the muted circle can't be seen.
								isSelected ? "bg-card" : "bg-muted",
							)}
						>
							{initials(connection.name)}
						</span>
					)}
				</span>
				{/* The row's one control says all of this, so a screen reader meets it once. */}
				<div aria-hidden="true" className="min-w-0 flex-1">
					{/* When 6rem for the name and the whole time don't fit one line, the time goes under it. */}
					<div className="flex flex-wrap items-baseline gap-x-2">
						<span className="flex min-w-0 flex-[1_1_6rem] items-baseline gap-x-2">
							<span
								id={`${id}-name`}
								dir="auto"
								className={cn(
									"line-clamp-2 min-w-0 wrap-anywhere text-ui",
									connection.isRead ? "font-normal" : "font-semibold",
								)}
							>
								{name}
							</span>
							{!connection.isRead && (
								<span className="flex shrink-0 self-center">
									<span className="size-2 rounded-full bg-accent-foreground" aria-hidden="true" />
									<span id={`${id}-unread`} className="sr-only">
										unread
									</span>
								</span>
							)}
						</span>
						<time
							id={`${id}-time`}
							dateTime={new Date(connection.createdAt).toISOString()}
							className={cn("min-w-0 text-caption font-normal tabular-nums", quiet)}
						>
							{receivedLabel(connection.createdAt, timeZone, new Date(now))}
						</time>
					</div>
					{/* dir orders the words. The line starts under the name in every language. */}
					<p id={`${id}-text`} dir="auto" className={cn("truncate text-left text-helper", quiet)}>
						{preview(connection.message)}
					</p>
				</div>
			</div>
			{showCheckbox && isLastChecked && (
				<GoTo onPress={onGoToActions} className="focus:inset-y-2 focus:end-2 focus:h-auto">
					Go to the actions
				</GoTo>
			)}
		</li>
	);
});
