"use client";

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group";
import { cn } from "@/lib/utils";

/** Accepted from older callers and ignored: chips have one look and one size. */
interface LegacyToggleProps {
	variant?: "default" | "outline" | null;
	size?: "default" | "sm" | "lg" | null;
}

/**
 * Filter chips for a list. To pick one of a few settings use SegmentedControl.
 * A count is part of the chip's name: "Drafts, 1".
 */
function ToggleGroup({
	className,
	variant: _variant,
	size: _size,
	spacing,
	required = false,
	style,
	onValueChange,
	...props
}: ToggleGroupPrimitive.Props<string> &
	LegacyToggleProps & {
		/** @deprecated The gap in steps of 4px, in place of `style`. Use a `gap-*` class. */
		spacing?: number;
		/** One chip always stays pressed: pressing it again changes nothing. */
		required?: boolean;
	}) {
	return (
		<ToggleGroupPrimitive
			data-slot="toggle-group"
			style={spacing === undefined ? style : { gap: `${spacing * 0.25}rem` }}
			className={cn(
				"flex w-fit flex-row items-center gap-2 rounded-md data-vertical:flex-col data-vertical:items-stretch",
				className,
			)}
			onValueChange={(value, details) => {
				if (required && value.length === 0) {
					details.cancel();
					return;
				}
				onValueChange?.(value, details);
			}}
			{...props}
		/>
	);
}

function ToggleGroupItem({
	className,
	variant: _variant,
	size: _size,
	...props
}: TogglePrimitive.Props<string> & LegacyToggleProps) {
	return (
		<TogglePrimitive
			data-slot="toggle-group-item"
			className={cn(
				"inline-flex h-(--control-height-compact) min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-input-border px-3 text-ui font-medium whitespace-nowrap text-muted-foreground select-none md:pointer-fine:min-w-8",
				"transition-[background-color,border-color,color] duration-fast state-layer focus-ring hover:text-foreground",
				// Pressed also doubles the border on the inside, so it is not colour alone
				// and no neighbour moves.
				"aria-pressed:not-disabled:border-accent-foreground aria-pressed:not-disabled:bg-accent aria-pressed:not-disabled:text-accent-foreground aria-pressed:not-disabled:shadow-[inset_0_0_0_1px_var(--accent-foreground)]",
				"disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground",
				"aria-pressed:disabled:border-muted-foreground aria-pressed:disabled:shadow-[inset_0_0_0_1px_var(--muted-foreground)]",
				"[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
				className,
			)}
			{...props}
		/>
	);
}

export { ToggleGroup, ToggleGroupItem };
