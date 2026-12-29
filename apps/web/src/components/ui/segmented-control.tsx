"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import type { LucideIcon } from "lucide-react";
import type { AriaAttributes } from "react";
import { TooltipHint } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface SegmentedOption<T extends string> {
	value: T;
	/** The visible text, or the name and tooltip of an icon-only item. */
	label: string;
	icon?: LucideIcon;
}

type SegmentedControlProps<T extends string> = Pick<
	AriaAttributes,
	"aria-describedby" | "aria-invalid"
> & {
	/** Null or undefined leaves every item unselected. */
	value: T | null | undefined;
	onValueChange: (value: T) => void;
	options: readonly SegmentedOption<T>[];
	size?: "default" | "sm";
	iconOnly?: boolean;
	disabled?: boolean;
	id?: string;
	/** Focus left the whole group. Moving between its options does not call it. */
	onBlur?: () => void;
	className?: string;
} & (
		| { "aria-label": string; "aria-labelledby"?: string }
		| { "aria-label"?: string; "aria-labelledby": string }
	);

/**
 * Pick one of two to four short options. It is a radio group: Tab reaches it
 * once, arrow keys move the choice. The track is as tall as a field, so the two
 * line up. The items are equally wide and share the width of a narrow container.
 * In a group `FormField` under 15rem wide, which means large text, they stand
 * under each other. A label is never cut: when the longest does not fit at 320px, use shorter
 * words, `Select` or `ChoiceGroup`.
 */
function SegmentedControl<T extends string>({
	value,
	onValueChange,
	options,
	size = "default",
	iconOnly = false,
	onBlur,
	className,
	...props
}: SegmentedControlProps<T>) {
	return (
		<RadioGroup<T | null>
			data-slot="segmented-control"
			value={value ?? null}
			onValueChange={(next) => next !== null && onValueChange(next)}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.();
			}}
			className={cn(
				"inline-grid w-fit max-w-full auto-cols-fr grid-flow-col gap-0.5 rounded-md bg-surface-2 p-0.5",
				// Inside the track's own padding, so no segment changes.
				"aria-invalid:shadow-[inset_0_0_0_1px_var(--destructive)]",
				size === "sm" ? "h-(--control-height-compact)" : "h-(--control-height)",
				// In rem, so large text gets one column before two labels run into each other.
				"@max-[15rem]/field:h-auto @max-[15rem]/field:auto-rows-(--control-height) @max-[15rem]/field:grid-flow-row",
				className,
			)}
			{...props}
		>
			{options.map(({ value: option, label, icon: Icon }) => {
				// Without an icon the label shows, or the item would be empty.
				const showsIconOnly = iconOnly && Icon !== undefined;
				const item = (
					<Radio.Root
						key={option}
						value={option}
						data-slot="segmented-control-item"
						aria-label={showsIconOnly ? label : undefined}
						className={cn(
							"relative inline-flex h-full min-w-11 cursor-pointer items-center justify-center gap-2 rounded-sm border border-transparent text-ui font-medium whitespace-nowrap text-muted-foreground select-none",
							"transition-[background-color,border-color,color] duration-fast state-layer focus-ring focus-visible:z-10",
							// Past the item's own border, to the edge of the track and half the gap.
							"after:absolute after:-inset-x-0.5 after:-inset-y-[3px] after:content-['']",
							showsIconOnly ? "md:pointer-fine:min-w-8" : "px-3",
							"not-data-disabled:hover:text-foreground not-data-disabled:active:text-foreground",
							"data-checked:not-data-disabled:border-primary data-checked:not-data-disabled:bg-card data-checked:not-data-disabled:text-accent-foreground",
							"data-disabled:cursor-not-allowed data-checked:data-disabled:border-input-border data-checked:data-disabled:bg-muted",
							"[&_svg]:size-4 [&_svg]:shrink-0",
						)}
					>
						{Icon ? <Icon aria-hidden="true" /> : null}
						{showsIconOnly ? null : label}
					</Radio.Root>
				);
				return showsIconOnly ? (
					<TooltipHint key={option} content={label}>
						{item}
					</TooltipHint>
				) : (
					item
				);
			})}
		</RadioGroup>
	);
}

export type { SegmentedControlProps, SegmentedOption };
export { SegmentedControl };
