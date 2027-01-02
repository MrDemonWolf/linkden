"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { type Ref, useEffect, useId, useRef } from "react";
import { fieldControl } from "@/components/ui/field-control";
import { cn } from "@/lib/utils";

export interface SelectItem {
	value: string;
	label: string;
}

export interface SelectProps
	extends Pick<SelectPrimitive.Root.Props<string>, "name" | "required" | "readOnly">,
		Omit<
			SelectPrimitive.Trigger.Props,
			| "name"
			| "value"
			| "defaultValue"
			| "className"
			| "children"
			| "render"
			| "nativeButton"
			| "onBlur"
		> {
	value: string;
	onValueChange: (value: string) => void;
	items: readonly SelectItem[];
	/** Shown while nothing is chosen, such as "Choose a theme". */
	placeholder?: string;
	className?: string;
	/** Focus left both the trigger and the list. Opening the list does not call it. */
	onBlur?: () => void;
	/** The trigger button. */
	ref?: Ref<HTMLButtonElement>;
}

/** Base UI gives focus back to the trigger just after the list has gone. */
const FOCUS_SETTLES_MS = 50;

const scrollArrow =
	"z-10 flex h-6 w-full cursor-default items-center justify-center bg-popover text-muted-foreground";

/**
 * With text larger than normal, a value that does not fit takes more lines
 * instead of being cut. The limit is 0px at a 16px root and 1000px at 17px, so
 * nothing changes at the normal size.
 */
const wrapsWhenLarge =
	"@max-[calc(1000rem-16000px)]/select-value:break-words @max-[calc(1000rem-16000px)]/select-value:whitespace-normal";

/**
 * Single-value select built on Base UI. It wears the same `fieldControl` look as
 * `Input`, so a select sits flush next to a text field. Items are a flat
 * `{ value, label }` list with no groups. From md up the trigger stops at 384px,
 * because one short choice does not need a whole card's width.
 *
 * `name`, `required`, `readOnly` and `disabled` go to the root; `id`, `ref` and
 * every `aria-*` go to the trigger, which is the combobox people focus. The open
 * list takes the same name.
 */
export function Select({
	value,
	onValueChange,
	items,
	placeholder,
	className,
	disabled,
	name,
	required,
	readOnly,
	onBlur,
	onFocus,
	id,
	...props
}: SelectProps) {
	const ownId = useId();
	const triggerId = id ?? ownId;
	// The open list has its field's name. In a FormField the label is `${id}-label`.
	const listLabelId =
		props["aria-labelledby"] ?? (id && !props["aria-label"] ? `${id}-label` : undefined);
	const open = useRef(false);
	// Whether someone is in the field, so leaving it is reported once.
	const inside = useRef(true);
	const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(settle.current), []);

	const leave = () => {
		if (!inside.current) return;
		inside.current = false;
		onBlur?.();
	};

	return (
		<SelectPrimitive.Root
			value={value}
			// Null only arrives from a cleared multi-select, which we never render.
			onValueChange={(v) => v !== null && onValueChange(v)}
			onOpenChange={(next) => {
				open.current = next;
				if (next) inside.current = true;
			}}
			// A list can close because focus went elsewhere, and then the trigger never
			// has a blur of its own to report.
			onOpenChangeComplete={(next) => {
				clearTimeout(settle.current);
				if (next) return;
				settle.current = setTimeout(() => {
					if (!open.current && document.activeElement?.id !== triggerId) leave();
				}, FOCUS_SETTLES_MS);
			}}
			items={items}
			name={name}
			required={required}
			readOnly={readOnly}
			disabled={disabled}
		>
			<SelectPrimitive.Trigger
				data-slot="select-trigger"
				id={triggerId}
				className={cn(
					fieldControl,
					// Padding and gap are in px, so large text gets the room.
					"flex min-h-(--control-height) cursor-pointer items-center gap-[8px] px-[12px] py-1 text-start select-none data-popup-open:border-ring data-readonly:cursor-default data-readonly:bg-muted md:max-w-96",
					className,
				)}
				onFocus={(event) => {
					inside.current = true;
					onFocus?.(event);
				}}
				onBlur={() => {
					// Opening the list moves focus into it. That is not leaving the field.
					if (!open.current) leave();
				}}
				{...props}
			>
				<span className="@container/select-value min-w-0 flex-1">
					<SelectPrimitive.Value
						placeholder={placeholder}
						className={cn(
							"block truncate data-[placeholder]:text-muted-foreground",
							wrapsWhenLarge,
						)}
					/>
				</span>
				<SelectPrimitive.Icon className="shrink-0 text-muted-foreground">
					<ChevronDown className="size-4" aria-hidden="true" />
				</SelectPrimitive.Icon>
			</SelectPrimitive.Trigger>
			<SelectPrimitive.Portal>
				{/* Beside the field, not over it: a finger, a mouse and the keyboard get the same list. */}
				<SelectPrimitive.Positioner
					alignItemWithTrigger={false}
					// Scrolling to the chosen option would scroll the page too, and the release then picks another.
					positionMethod="fixed"
					align="start"
					sideOffset={4}
					className="z-50"
				>
					<SelectPrimitive.Popup
						data-slot="select-content"
						// `relative` keeps the scroll arrows inside the border and its round corners.
						className="relative max-w-(--available-width) min-w-[var(--anchor-width)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-overlay focus-ring-inset duration-base ease-out data-open:animate-in data-open:fade-in-0 data-open:zoom-in-97 data-closed:animate-out data-closed:fade-out-0 data-closed:duration-fast data-instant:duration-0 dark:border-input-border"
					>
						<SelectPrimitive.ScrollUpArrow className={cn(scrollArrow, "top-0")}>
							<ChevronUp className="size-4" aria-hidden="true" />
						</SelectPrimitive.ScrollUpArrow>
						<SelectPrimitive.List
							aria-label={props["aria-label"]}
							aria-labelledby={listLabelId}
							className="relative max-h-[var(--available-height)] scroll-py-6 overflow-y-auto overscroll-contain p-1.5"
						>
							{items.map((item) => (
								<SelectPrimitive.Item
									key={item.value}
									value={item.value}
									data-slot="select-item"
									// The highlighted option has DOM focus: the fill is for the mouse,
									// the outline for the keyboard. In dark the fill is about as dark as
									// the list, so a 3:1 edge shows the option as well.
									className="relative flex min-h-11 cursor-default items-center gap-2 rounded-sm py-1.5 ps-8 pe-2.5 text-[length:var(--field-font-size)] select-none focus-ring-inset data-highlighted:bg-accent data-highlighted:text-accent-foreground md:pointer-fine:min-h-9 dark:data-highlighted:shadow-[inset_0_0_0_1px_var(--info-border)]"
								>
									<SelectPrimitive.ItemIndicator className="absolute start-2 flex items-center">
										<Check className="size-4" aria-hidden="true" />
									</SelectPrimitive.ItemIndicator>
									<SelectPrimitive.ItemText className="min-w-0">
										{item.label}
									</SelectPrimitive.ItemText>
								</SelectPrimitive.Item>
							))}
							{items.length === 0 && (
								<div className="flex min-h-11 items-center px-2.5 text-ui text-muted-foreground md:pointer-fine:min-h-9">
									Nothing to choose yet
								</div>
							)}
						</SelectPrimitive.List>
						<SelectPrimitive.ScrollDownArrow className={cn(scrollArrow, "bottom-0")}>
							<ChevronDown className="size-4" aria-hidden="true" />
						</SelectPrimitive.ScrollDownArrow>
					</SelectPrimitive.Popup>
				</SelectPrimitive.Positioner>
			</SelectPrimitive.Portal>
		</SelectPrimitive.Root>
	);
}
