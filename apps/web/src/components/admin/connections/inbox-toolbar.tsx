"use client";

import { Checkbox } from "@linkden/ui";
import { type ReactNode, type RefObject, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useFocusedLeave } from "./message-list";

export type ReadFilter = "all" | "unread" | "read";

const FILTERS: readonly { value: ReadFilter; label: string }[] = [
	{ value: "all", label: "All" },
	{ value: "unread", label: "Unread" },
	{ value: "read", label: "Read" },
];

/** Never a stored id: `Select` needs a value for "no form filter". */
const ALL_FORMS = "all";
const ALL_FORMS_LABEL = "All forms";

/** The two toolbars share one place, as tall as the taller one, so the rows never move. */
function Bar({ isShown, children }: { isShown: boolean; children: ReactNode }) {
	return (
		<div
			inert={!isShown}
			aria-hidden={!isShown || undefined}
			className={cn(
				"flex min-w-0 flex-wrap content-start items-center gap-2 [grid-area:1/1]",
				!isShown && "invisible",
			)}
		>
			{children}
		</div>
	);
}

function MarkAllButton({
	isLoading,
	onPress,
	onFocusedLeave,
}: {
	isLoading: boolean;
	onPress: () => void;
	onFocusedLeave: () => void;
}) {
	const button = useRef<HTMLButtonElement>(null);
	useFocusedLeave(button, onFocusedLeave);
	return (
		<Button
			ref={button}
			data-mark-all=""
			variant="outline"
			size="sm"
			loading={isLoading}
			loadingText="Marking…"
			onClick={onPress}
		>
			Mark all as read
		</Button>
	);
}

interface InboxToolbarProps {
	filter: ReadFilter;
	onFilter: (filter: ReadFilter) => void;
	/** Unread messages of the form that is chosen, else of all of them. 0 leaves the number out. */
	unread?: number;
	forms: readonly { id: string; title: string | null }[];
	formId: string | null;
	onForm: (id: string | null) => void;
	hasRows: boolean;
	/** The list has nothing in it, or did not load. While it loads, the select bar keeps its room. */
	isEmpty: boolean;
	canMarkAll: boolean;
	isMarkingAll: boolean;
	onMarkAll: () => void;
	/** The button left, with the last unread message or with the rows, while it had focus. */
	onMarkAllGone: () => void;

	isSelecting: boolean;
	onStart: () => void;
	onStop: () => void;
	selectRef: RefObject<HTMLButtonElement | null>;
	selectAllRef: RefObject<HTMLSpanElement | null>;
	selected: number;
	/** Loaded rows: what "Select all shown" covers. */
	shown: number;
	isAll: boolean;
	isSome: boolean;
	onToggleAll: () => void;
	/** The read state a running bulk request sets, or null. */
	marking: boolean | null;
	onMark: (isRead: boolean) => void;
	onDelete: () => void;
}

/**
 * Two forms can have one title, the title of the first choice, or a title that ends like the
 * words added here: those say which form on the page they are.
 */
function formItems(forms: InboxToolbarProps["forms"]) {
	const titles = forms.map((form) => form.title?.trim() || "Untitled form");
	return forms.map((form, index) => {
		const title = titles[index] as string;
		const isShared =
			title === ALL_FORMS_LABEL ||
			/\(form \d+\)$/.test(title) ||
			titles.indexOf(title) !== titles.lastIndexOf(title);
		return { value: form.id, label: isShared ? `${title} (form ${index + 1})` : title };
	});
}

/** Filters and list actions, or in select mode what to do with the selected messages. */
export function InboxToolbar(props: InboxToolbarProps) {
	const { filter, forms, formId, isSelecting, selected, marking } = props;
	const id = useId();
	const isIdle = selected === 0;
	return (
		<div className="grid">
			<Bar isShown={!isSelecting}>
				<ToggleGroup
					aria-label="Filter messages"
					required
					value={[filter]}
					onValueChange={([next]) => next && props.onFilter(next as ReadFilter)}
					className="flex-wrap"
				>
					{FILTERS.map(({ value, label }) => (
						<ToggleGroupItem key={value} value={value} data-filter={value}>
							{value === "unread" && props.unread ? (
								<>
									<span>
										{label}
										<span className="sr-only">, </span>
									</span>
									<span className="text-caption tabular-nums">{props.unread}</span>
								</>
							) : (
								label
							)}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				{forms.length > 1 && (
					<Select
						aria-label="Filter by form"
						value={formId ?? ALL_FORMS}
						onValueChange={(next) => props.onForm(next === ALL_FORMS ? null : next)}
						items={[{ value: ALL_FORMS, label: ALL_FORMS_LABEL }, ...formItems(forms)]}
						className="w-full sm:w-56"
					/>
				)}
				{props.hasRows && (
					<div className="flex flex-wrap items-center gap-2 sm:ms-auto lg:ms-2">
						<Button
							ref={props.selectRef}
							variant="outline"
							size="sm"
							aria-label="Select messages"
							onClick={props.onStart}
						>
							Select
						</Button>
						{props.canMarkAll && (
							<MarkAllButton
								isLoading={props.isMarkingAll}
								onPress={props.onMarkAll}
								onFocusedLeave={props.onMarkAllGone}
							/>
						)}
					</div>
				)}
			</Bar>

			{(!props.isEmpty || isSelecting) && (
				<Bar isShown={isSelecting}>
					<label
						htmlFor={`${id}-all`}
						// As in a row: its border, its side padding, the 2rem of the circle, and 12px to the name.
						className="me-1 flex h-(--control-height-compact) shrink-0 cursor-pointer items-center ps-[calc(min(1rem,6%)+1px)]"
					>
						<span className="flex w-8 justify-center">
							<Checkbox
								ref={props.selectAllRef}
								id={`${id}-all`}
								checked={props.isAll}
								indeterminate={props.isSome}
								onCheckedChange={props.onToggleAll}
								aria-labelledby={`${id}-all-text`}
							/>
						</span>
					</label>
					<div className="me-auto flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-3 lg:me-2">
						<label
							id={`${id}-all-text`}
							htmlFor={`${id}-all`}
							className="cursor-pointer text-ui font-medium"
						>
							Select all shown
						</label>
						{/* Keeps room for the longest count, so the rows stay where they are. */}
						<div
							data-longest={`${props.shown} of ${props.shown} selected`}
							className="grid text-caption tabular-nums before:invisible before:[grid-area:1/1] before:content-[attr(data-longest)]"
						>
							<p role="status" className="text-muted-foreground [grid-area:1/1]">
								{isSelecting ? `${selected} of ${props.shown} selected` : ""}
							</p>
						</div>
					</div>
					<Button variant="outline" size="sm" className="sm:order-last" onClick={props.onStop}>
						Done
					</Button>
					{/* On a phone the actions have a row of their own. */}
					<div
						data-select-actions=""
						className="flex w-full flex-wrap gap-2 sm:w-auto max-[24rem]:gap-1"
					>
						{[true, false].map((isRead) => (
							<Button
								key={String(isRead)}
								variant="outline"
								size="sm"
								disabled={isIdle || (marking !== null && marking !== isRead)}
								focusableWhenDisabled
								loading={marking === isRead}
								loadingText="Marking…"
								onClick={() => props.onMark(isRead)}
								className="max-[24rem]:px-2"
							>
								{isRead ? "Mark as read" : "Mark as unread"}
							</Button>
						))}
						<Button
							variant="destructive"
							size="sm"
							disabled={isIdle || marking !== null}
							focusableWhenDisabled
							onClick={props.onDelete}
							className="max-[24rem]:px-2"
						>
							Delete
						</Button>
					</div>
				</Bar>
			)}
		</div>
	);
}
