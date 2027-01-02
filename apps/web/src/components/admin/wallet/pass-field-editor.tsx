"use client";

import {
	type Announcements,
	closestCenter,
	DndContext,
	type DragEndEvent,
	KeyboardSensor,
	PointerSensor,
	type UniqueIdentifier,
	useSensor,
	useSensors,
} from "@dnd-kit/core";
import {
	arrayMove,
	SortableContext,
	sortableKeyboardCoordinates,
	useSortable,
	verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { PASS_FIELD_LIMITS } from "@linkden/validators/wallet";
import {
	ArrowDown,
	ArrowDownToLine,
	ArrowUp,
	ArrowUpToLine,
	CircleAlert,
	Ellipsis,
	GripVertical,
	Plus,
	Trash2,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { PassZone } from "@/components/admin/wallet-pass-preview";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { newRow, orderName, type PassRow, rowName, ZONE_NAMES } from "./wallet-form";
import { PASS_FIELD_LABEL_MAX, PASS_FIELD_VALUE_MAX } from "./wallet-validation";

const SCREEN_READER_INSTRUCTIONS = {
	draggable:
		"To reorder a field, press Space or Enter to pick it up. Use the up and down arrow keys to move it, then press Space or Enter to drop it, or Escape to cancel. The More actions menu can move it too.",
};

interface FieldEditorProps {
	zone: PassZone;
	rows: PassRow[];
	onChange: (rows: PassRow[]) => void;
	/** The messages to show now, by form field. */
	errors?: Partial<Record<string, string>>;
	touch?: (name: string, label: string) => void;
	onZoneFocus?: (zone: PassZone | null) => void;
	/** What the pass shows while the group is empty. */
	emptyNote?: string;
}

/** One group of pass fields. A field can be dragged, or moved from its menu, inside its group. */
export function PassFieldEditor({
	zone,
	rows,
	onChange,
	errors = {},
	touch,
	onZoneFocus,
	emptyNote,
}: FieldEditorProps) {
	const group = useRef<HTMLFieldSetElement>(null);
	const addButton = useRef<HTMLButtonElement>(null);
	const id = useId();
	/** The count makes the same words a new element, so they are read out again. */
	const [status, setStatus] = useState({ text: "", count: 0 });
	const say = (text: string) => setStatus(({ count }) => ({ text, count: count + 1 }));
	const name = ZONE_NAMES[zone];
	const total = rows.length;
	const max = PASS_FIELD_LIMITS[zone];
	const isFull = total >= max;
	const groupError = errors[orderName(zone)];

	/** Where focus goes once the changed rows are on screen. */
	const nextFocus = useRef<{ id: string; part: "menu" | "label" } | "add" | null>(null);
	const frame = useRef(0);
	useEffect(() => () => cancelAnimationFrame(frame.current), []);
	useEffect(() => {
		const target = nextFocus.current;
		if (!target) return;
		nextFocus.current = null;
		// A frame later, so that a closing menu has let go of focus.
		cancelAnimationFrame(frame.current);
		frame.current = requestAnimationFrame(() => {
			if (target === "add") return addButton.current?.focus();
			const row = [...(group.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].find(
				(element) => element.dataset.row === target.id,
			);
			row?.querySelector<HTMLElement>(`[data-part="${target.part}"]`)?.focus();
		});
	});

	const sensors = useSensors(
		useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
		useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
	);

	const indexOf = (row: UniqueIdentifier) => rows.findIndex((other) => other.id === row);
	const nameAt = (index: number) => rows[index]?.label.trim() || `${name} field ${index + 1}`;
	const nameOf = (row: UniqueIdentifier) => nameAt(indexOf(row));
	const placeOf = (row: UniqueIdentifier) => `position ${indexOf(row) + 1} of ${total}`;
	const announcements: Announcements = {
		onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}, ${placeOf(active.id)}.`,
		onDragOver: ({ active, over }) =>
			over
				? `${nameOf(active.id)} moved to ${placeOf(over.id)}.`
				: `${nameOf(active.id)} is no longer over the list.`,
		onDragEnd: ({ active, over }) =>
			over
				? `${nameOf(active.id)} dropped at ${placeOf(over.id)}.`
				: `${nameOf(active.id)} dropped. The order is unchanged.`,
		onDragCancel: ({ active }) =>
			`Reordering canceled. ${nameOf(active.id)} stays at ${placeOf(active.id)}.`,
	};

	const handleDragEnd = ({ active, over }: DragEndEvent) => {
		if (!over || active.id === over.id) return;
		const from = indexOf(active.id);
		const to = indexOf(over.id);
		if (from >= 0 && to >= 0) onChange(arrayMove(rows, from, to));
	};

	const move = (from: number, to: number) => {
		say(`${nameAt(from)} moved to position ${to + 1} of ${total}.`);
		onChange(arrayMove(rows, from, to));
	};

	const remove = (index: number) => {
		const neighbor = rows[index + 1] ?? rows[index - 1];
		nextFocus.current = neighbor ? { id: neighbor.id, part: "menu" } : "add";
		say(`${nameAt(index)} deleted.`);
		onChange(rows.filter((_, i) => i !== index));
	};

	const add = () => {
		const row = newRow(total);
		nextFocus.current = { id: row.id, part: "label" };
		onChange([...rows, row]);
	};

	return (
		<fieldset
			ref={group}
			data-field={orderName(zone)}
			aria-label={`${name} fields`}
			aria-describedby={groupError ? `${id}-error` : undefined}
			className="@container/wallet-fields min-w-0"
			onFocus={() => onZoneFocus?.(zone)}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) onZoneFocus?.(null);
			}}
		>
			<div className="flex items-center justify-between gap-4 @max-[15rem]/wallet-fields:flex-wrap @max-[15rem]/wallet-fields:gap-y-1">
				<h4 className="text-ui font-medium @max-[15rem]/wallet-fields:basis-full">
					{name}{" "}
					<span
						id={`${id}-count`}
						className="ms-1 text-caption font-normal text-muted-foreground tabular-nums"
					>
						{total} of {max}
						{isFull && ", full"}
					</span>
				</h4>
				<Button
					ref={addButton}
					variant="outline"
					size="sm"
					disabled={isFull}
					focusableWhenDisabled
					aria-label={`Add ${name} field`}
					aria-describedby={isFull ? `${id}-count` : undefined}
					onClick={add}
				>
					<Plus aria-hidden="true" />
					Add
				</Button>
			</div>
			{groupError && (
				<p
					id={`${id}-error`}
					data-slot="field-error"
					className="mt-2 flex gap-2 text-helper text-destructive"
				>
					<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
					{groupError}
				</p>
			)}
			<p role="status" className="sr-only">
				<span key={status.count}>{status.text}</span>
			</p>

			{total === 0 ? (
				<p className="mt-2 text-helper text-muted-foreground">
					No fields yet. Use Add to make one.{emptyNote && ` ${emptyNote}`}
				</p>
			) : (
				<DndContext
					sensors={sensors}
					collisionDetection={closestCenter}
					onDragEnd={handleDragEnd}
					accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
				>
					<SortableContext items={rows.map((row) => row.id)} strategy={verticalListSortingStrategy}>
						<ul className="divide-y divide-border">
							{rows.map((row, index) => (
								<FieldRow
									key={row.id}
									zone={zone}
									row={row}
									name={nameAt(index)}
									index={index}
									total={total}
									errors={errors}
									touch={touch}
									onUpdate={(patch) =>
										onChange(rows.map((other) => (other === row ? { ...row, ...patch } : other)))
									}
									onMove={(to) => move(index, to)}
									onRemove={() => remove(index)}
								/>
							))}
						</ul>
					</SortableContext>
				</DndContext>
			)}
		</fieldset>
	);
}

function FieldRow({
	zone,
	row,
	name,
	index,
	total,
	errors,
	touch,
	onUpdate,
	onMove,
	onRemove,
}: {
	zone: PassZone;
	row: PassRow;
	/** The label, or the group and number while there is none. */
	name: string;
	index: number;
	total: number;
	errors: Partial<Record<string, string>>;
	touch?: (name: string, label: string) => void;
	onUpdate: (patch: Partial<PassRow>) => void;
	onMove: (to: number) => void;
	onRemove: () => void;
}) {
	const id = useId();
	const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
		id: row.id,
	});
	const labelName = rowName(zone, row.id, "label");
	const valueName = rowName(zone, row.id, "value");
	const last = total - 1;
	const moves = [
		{ text: "Move up", icon: ArrowUp, to: index - 1, isOff: index === 0 },
		{ text: "Move down", icon: ArrowDown, to: index + 1, isOff: index === last },
		{ text: "Move to top", icon: ArrowUpToLine, to: 0, isOff: index === 0 },
		{ text: "Move to bottom", icon: ArrowDownToLine, to: last, isOff: index === last },
	];

	return (
		<li
			ref={setNodeRef}
			data-row={row.id}
			style={{ transform: CSS.Translate.toString(transform), transition }}
			className={cn("relative py-4 last:pb-0", isDragging && "z-10 rounded-md bg-accent")}
		>
			{/* biome-ignore lint/a11y/useSemanticElements: the group's fieldset is around all rows; this only names one */}
			<div
				role="group"
				aria-label={name}
				className="flex items-start gap-2 @max-[15rem]/wallet-fields:flex-wrap"
			>
				{/* Both buttons stand beside the fields, below the 20px label and its 8px gap. Under 15rem,
				    such as with text at 200% on a phone, the fields get the row, with the handle above them
				    and the menu below: Tab goes in the order of the page, so no `order` here. */}
				<button
					type="button"
					className="mt-7 -ms-1 pointer-coarse:-ms-2 @max-[15rem]/wallet-fields:mt-0 flex h-(--control-height) w-7 pointer-coarse:w-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground state-layer focus-ring active:cursor-grabbing"
					{...attributes}
					{...listeners}
					aria-label={`Reorder ${name}`}
				>
					<GripVertical className="size-4" aria-hidden="true" />
				</button>

				<div className="grid min-w-0 flex-1 gap-3 @max-[15rem]/wallet-fields:basis-full @min-[27.5rem]/wallet-fields:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
					<FormField
						id={`${id}-label`}
						label="Label"
						error={errors[labelName]}
						counter={{ value: row.label, max: PASS_FIELD_LABEL_MAX }}
						onBlur={() => touch?.(labelName, `${name}, Label`)}
					>
						{(control) => (
							<Input
								{...control}
								data-field={labelName}
								data-part="label"
								dir="auto"
								autoComplete="off"
								value={row.label}
								onChange={(event) => onUpdate({ label: event.target.value })}
							/>
						)}
					</FormField>
					<FormField
						id={`${id}-text`}
						label="Text"
						error={errors[valueName]}
						counter={{ value: row.value, max: PASS_FIELD_VALUE_MAX }}
						onBlur={() => touch?.(valueName, `${name}, Text`)}
					>
						{(control) => (
							<Input
								{...control}
								data-field={valueName}
								dir="auto"
								autoComplete="off"
								value={row.value}
								onChange={(event) => onUpdate({ value: event.target.value })}
							/>
						)}
					</FormField>
				</div>

				<DropdownMenu>
					<DropdownMenuTrigger
						render={
							<Button
								variant="ghost"
								size="icon"
								data-part="menu"
								className="mt-7 -me-2 text-muted-foreground @max-[15rem]/wallet-fields:ms-auto @max-[15rem]/wallet-fields:mt-0"
								aria-label={`More actions for ${name}`}
							/>
						}
					>
						<Ellipsis aria-hidden="true" />
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" className="w-48">
						{moves.map(({ text, icon: Icon, to, isOff }) => (
							<DropdownMenuItem key={text} disabled={isOff} onClick={() => onMove(to)}>
								<Icon aria-hidden="true" />
								{text}
							</DropdownMenuItem>
						))}
						<DropdownMenuSeparator />
						<DropdownMenuItem variant="destructive" onClick={onRemove}>
							<Trash2 aria-hidden="true" />
							Delete
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</li>
	);
}
