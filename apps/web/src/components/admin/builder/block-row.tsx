"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
	ArrowDown,
	ArrowDownToLine,
	ArrowUp,
	ArrowUpToLine,
	CirclePlus,
	Copy,
	Ellipsis,
	GripVertical,
	Pencil,
	Trash2,
	TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { memo, type ReactNode, useId } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { FULL_PAGE } from "./block-messages";
import { type BlockChip, blockDetail, blockName, blockStatus, type Settings } from "./block-status";
import { type Block, blockTypeIcon, blockTypeLabel, TYPE_CHIP } from "./builder-constants";

export type BlockMove = "up" | "down" | "top" | "bottom";

const MOVES: ReadonlyArray<{ to: BlockMove; label: string; icon: typeof ArrowUp }> = [
	{ to: "up", label: "Move up", icon: ArrowUp },
	{ to: "down", label: "Move down", icon: ArrowDown },
	{ to: "top", label: "Move to top", icon: ArrowUpToLine },
	{ to: "bottom", label: "Move to bottom", icon: ArrowDownToLine },
];

/** What was pressed in a row. */
export type BlockRowAction =
	| { kind: "edit" | "add" | "duplicate" | "delete" }
	| { kind: "toggle"; isEnabled: boolean }
	| { kind: "move"; to: BlockMove };

interface BlockRowProps {
	block: Block;
	settings: Settings | undefined;
	/** The time its schedule is read at. */
	now?: Date;
	isFirst?: boolean;
	isLast?: boolean;
	/** The list shows only some of the blocks, so the order can't be changed. */
	isFiltered?: boolean;
	/** The page can't hold another block. */
	isFull?: boolean;
	/** It is on its way to the page. */
	isAdding?: boolean;
	/** A copy of it is being made. */
	isCopying?: boolean;
}

const QUIET = "text-muted-foreground";

const joinIds = (...ids: Array<string | false | null>) =>
	ids.filter(Boolean).join(" ") || undefined;

/**
 * One row of the list. Put it in its own `<li>`. `onAction` gets the block's id, so one
 * function serves every row and a row is drawn again only when something in it changes.
 */
export const BlockRow = memo(function BlockRow({
	onAction,
	...row
}: BlockRowProps & { onAction: (id: string, action: BlockRowAction) => void }) {
	const { block, isFiltered } = row;
	const act = (action: BlockRowAction) => onAction(block.id, action);
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
		id: block.id,
		disabled: isFiltered,
		transition: { duration: 180, easing: "cubic-bezier(0, 0, 0.2, 1)" },
	});
	return (
		<div
			ref={setNodeRef}
			style={{
				transform: transform ? CSS.Translate.toString({ ...transform, x: 0 }) : undefined,
				transition,
			}}
			className={cn(isDragging && "opacity-40")}
		>
			<BlockRowView
				{...row}
				act={act}
				handle={
					isFiltered ? null : (
						<button
							type="button"
							{...attributes}
							{...listeners}
							data-block-handle=""
							aria-label={`Reorder ${blockName(block)}`}
							// A key still held from the control that sent focus here must not pick the row up.
							onKeyDown={(event) => {
								if (!event.repeat) listeners?.onKeyDown?.(event);
							}}
							// The touch size grows with the text. In the narrowest rows it stays 44px.
							className="relative z-10 flex h-full min-h-11 w-full cursor-grab touch-none items-center justify-center rounded-md transition-colors duration-fast select-none state-layer focus-ring-inset active:cursor-grabbing @max-[16rem]/block-row:min-w-[44px]!"
						>
							<GripVertical className="size-4" aria-hidden="true" />
						</button>
					)
				}
			/>
		</div>
	);
});

/** The copy that follows the pointer. The row in the list is the one that is read out. */
export function BlockRowCopy(row: Pick<BlockRowProps, "block" | "settings" | "now">) {
	return (
		<div inert aria-hidden="true" data-drag-copy="">
			<BlockRowView
				{...row}
				isFirst
				handle={
					<span className="flex h-full items-center justify-center">
						<GripVertical className="size-4" />
					</span>
				}
			/>
		</div>
	);
}

function BlockRowView({
	block,
	settings,
	now,
	isFirst = false,
	isLast = false,
	isFiltered = false,
	isFull = false,
	isAdding = false,
	isCopying = false,
	handle,
	act,
}: BlockRowProps & { handle: ReactNode; act?: (action: BlockRowAction) => void }) {
	const id = useId();
	const Icon = blockTypeIcon(block.type);
	const name = blockName(block);
	const isHeading = block.type === "header";
	const { chip, states, needs } = blockStatus(block, settings, now);
	const detail = blockDetail(block);
	const typeLabel = blockTypeLabel(block.type);
	/** Only the icon says what kind of block it is. */
	const hidesType = isHeading || (name !== typeLabel && detail !== typeLabel);
	const hasLine = states.length > 0 || detail !== null;
	const startsSection = isHeading && !isFirst && !isFiltered;

	return (
		<div
			className={cn(
				"@container/block-row relative",
				!isFirst && "border-t",
				startsSection ? "border-input-border" : "border-border",
			)}
		>
			{/* Covers the row. The controls are beside it, so pointing at one tints only that one. */}
			<button
				type="button"
				data-edit-block=""
				aria-labelledby={`${id}-edit ${id}-title`}
				aria-describedby={joinIds(
					hidesType && `${id}-type`,
					chip && `${id}-chip`,
					hasLine && `${id}-line`,
				)}
				onClick={() => act?.({ kind: "edit" })}
				// Focus arrives here after a delete: Enter still held on the dialog must not open this block.
				onKeyDown={(event) => {
					if (event.repeat && event.key === "Enter") event.preventDefault();
				}}
				className="absolute inset-0 cursor-pointer state-layer focus-ring-inset"
			>
				<span id={`${id}-edit`} className="sr-only">
					Edit
				</span>
			</button>

			{/* What gives way in a narrow row, in this order: the chip goes to its own line, the icon
			    hides, the switch and the menu go under the text. In rem, so large text counts too. */}
			<div
				className={cn(
					"pointer-events-none flex min-h-16 items-center gap-x-2 py-2 pe-3 pointer-coarse:min-h-18 @max-[16rem]/block-row:flex-wrap",
					handle ? "ps-2 pointer-coarse:ps-1" : "ps-3",
					// A Heading starts a section: 12px above it, inside the row.
					startsSection && "min-h-19 pt-5 pointer-coarse:min-h-21",
				)}
			>
				{handle && (
					<div
						className={cn(
							"pointer-events-auto w-7 shrink-0 self-stretch pointer-coarse:w-11 @max-[16rem]/block-row:w-[44px]!",
							QUIET,
						)}
					>
						{handle}
					</div>
				)}

				<span
					className={cn(
						// In the narrowest rows the words need its room.
						"flex size-8 shrink-0 items-center justify-center rounded-md @max-[20rem]/block-row:hidden",
						isHeading ? QUIET : TYPE_CHIP,
					)}
					aria-hidden="true"
				>
					<Icon className="size-4" />
				</span>

				{/* Title, chip, second line. The chip goes beside them from 30rem. */}
				<div
					className={cn(
						"grid min-w-0 flex-1 grid-cols-1 items-center gap-x-3 gap-y-1 ps-1 @min-[30rem]/block-row:grid-cols-[minmax(0,1fr)_auto] @min-[30rem]/block-row:gap-y-0",
						// Beside the handle this fills the line.
						handle
							? "@max-[16rem]/block-row:basis-[calc(100%-44px-0.5rem)]"
							: "@max-[16rem]/block-row:basis-full",
					)}
				>
					<span
						id={`${id}-title`}
						dir="auto"
						className={cn(
							"line-clamp-2 break-words @min-[30rem]/block-row:line-clamp-1",
							isHeading ? "font-display text-heading" : "text-ui font-medium",
							(!block.isEnabled || !block.title?.trim()) && QUIET,
						)}
					>
						{name}
					</span>
					{hidesType && (
						<span id={`${id}-type`} hidden>
							{typeLabel}
						</span>
					)}
					{chip && (
						<Chip
							id={`${id}-chip`}
							chip={chip}
							className="@min-[30rem]/block-row:col-start-2 @min-[30rem]/block-row:row-span-2 @min-[30rem]/block-row:row-start-1"
						/>
					)}
					{hasLine && (
						<span
							id={`${id}-line`}
							className={cn(
								"flex min-w-0 flex-wrap text-helper @min-[30rem]/block-row:col-start-1",
								QUIET,
							)}
						>
							{states.length > 0 && (
								<span className="min-w-0 text-foreground">
									{states.join(" · ")}
									{detail && <span className="whitespace-pre"> · </span>}
								</span>
							)}
							{hidesType && detail && block.type !== "link" && (
								// For the narrowest rows, which have no icon. The description says it already.
								<span aria-hidden="true" className="hidden @max-[20rem]/block-row:block">
									{typeLabel}
									<span className="whitespace-pre"> · </span>
								</span>
							)}
							{detail && (
								<span dir="auto" className="max-w-full min-w-0 truncate">
									{detail}
								</span>
							)}
						</span>
					)}
				</div>

				<Switch
					checked={block.isEnabled}
					onCheckedChange={(isEnabled) => act?.({ kind: "toggle", isEnabled })}
					// Its name stays; the state says on or off. The chip says why "on" isn't enough.
					aria-label={`Show ${name} on page`}
					aria-describedby={chip ? `${id}-chip` : undefined}
					className="pointer-events-auto z-10 me-2 shrink-0 @max-[16rem]/block-row:ms-auto"
				/>

				{act ? (
					<RowMenu
						isDraft={block.status === "draft"}
						needs={needs}
						name={name}
						act={act}
						isFirst={isFirst}
						isLast={isLast}
						isFiltered={isFiltered}
						isFull={isFull}
						isAdding={isAdding}
						isCopying={isCopying}
					/>
				) : (
					<span className="size-(--control-height-compact) shrink-0" />
				)}
			</div>
		</div>
	);
}

/** Status in words. A feature that is off links to its switch. */
function Chip({ id, chip, className }: { id: string; chip: BlockChip; className: string }) {
	const isWarning = chip.kind === "needs" || chip.kind === "feature";
	const badge = (
		<Badge
			tone={isWarning ? "warning" : "neutral"}
			icon={isWarning ? TriangleAlert : undefined}
			// It wraps in a narrow row and is never cut.
			className={cn(
				"py-0.5 whitespace-normal",
				chip.kind === "feature" && "underline underline-offset-2",
			)}
		>
			{chip.text}
		</Badge>
	);
	if (chip.kind !== "feature") {
		return (
			<span id={id} className={cn("flex", className)}>
				{badge}
			</span>
		);
	}
	return (
		<Link
			id={id}
			href={chip.href}
			aria-label={chip.name}
			className={cn(
				"pointer-events-auto relative z-10 flex w-fit rounded-full state-layer focus-ring",
				// 44px on touch and 28px with a mouse, around the 20px chip. On touch the row makes
				// room for it, so that it never lies over the title or the second line.
				"after:absolute after:-inset-x-1 after:-inset-y-1 pointer-coarse:my-3 pointer-coarse:after:-inset-y-3",
				className,
			)}
		>
			{badge}
		</Link>
	);
}

function RowMenu({
	isDraft,
	needs,
	name,
	act,
	isFirst,
	isLast,
	isFiltered,
	isFull,
	isAdding,
	isCopying,
}: Required<Omit<BlockRowProps, "block" | "settings" | "now">> & {
	isDraft: boolean;
	needs: string | null;
	name: string;
	act: (action: BlockRowAction) => void;
}) {
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={<Button variant="ghost" size="icon-sm" />}
				data-block-menu=""
				aria-label={`More actions for ${name}`}
				className={cn("pointer-events-auto relative z-10", QUIET)}
			>
				<Ellipsis aria-hidden="true" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-60">
				<DropdownMenuItem onClick={() => act({ kind: "edit" })}>
					<Pencil aria-hidden="true" />
					Edit
				</DropdownMenuItem>
				{isDraft && (
					<DropdownMenuItem
						disabled={needs !== null || isAdding}
						onClick={() => act({ kind: "add" })}
					>
						<CirclePlus aria-hidden="true" />
						<ItemText note={isAdding ? "Adding…" : needs}>Add to page</ItemText>
					</DropdownMenuItem>
				)}
				<DropdownMenuItem disabled={isFull || isCopying} onClick={() => act({ kind: "duplicate" })}>
					<Copy aria-hidden="true" />
					<ItemText note={isCopying ? "Adding…" : isFull ? FULL_PAGE : null}>Duplicate</ItemText>
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					{isFiltered && (
						<DropdownMenuLabel>Show all blocks to change the order.</DropdownMenuLabel>
					)}
					{MOVES.map(({ to, label, icon: Icon }) => (
						<DropdownMenuItem
							key={to}
							disabled={isFiltered || (to === "up" || to === "top" ? isFirst : isLast)}
							onClick={() => act({ kind: "move", to })}
						>
							<Icon aria-hidden="true" />
							{label}
						</DropdownMenuItem>
					))}
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuItem variant="destructive" onClick={() => act({ kind: "delete" })}>
					<Trash2 aria-hidden="true" />
					Delete
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** An item's words, with the reason it is off on a second line. */
function ItemText({ note, children }: { note: string | null; children: ReactNode }) {
	return (
		<span className="min-w-0">
			{children}
			{note && <span className="block text-caption text-muted-foreground">{note}</span>}
		</span>
	);
}
