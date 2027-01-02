"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { Check } from "lucide-react";
import { type AriaAttributes, createContext, type ReactNode, useContext, useId } from "react";
import { cn } from "@/lib/utils";

/** In rem, so large text gets one column before a title breaks inside a word. */
const COLUMNS = {
	1: "grid-cols-1",
	2: "grid-cols-2 @max-[15rem]/choices:grid-cols-1",
	3: "grid-cols-2 @max-[15rem]/choices:grid-cols-1 @lg/choices:grid-cols-3",
	4: "grid-cols-2 @max-[15rem]/choices:grid-cols-1 @lg/choices:grid-cols-4",
} as const;

/** The tiles of an invalid group take the red edge themselves. */
const InvalidContext = createContext(false);

interface ChoiceGroupBaseProps<T extends string>
	extends Pick<
		AriaAttributes,
		"aria-label" | "aria-labelledby" | "aria-describedby" | "aria-invalid"
	> {
	id?: string;
	/** Null or undefined leaves every tile unselected. */
	value: T | null | undefined;
	onValueChange: (value: T) => void;
	/** Focus left the whole group. Moving between its tiles does not call it. */
	onBlur?: () => void;
	/** The most columns to use. Narrow groups show two. */
	columns?: keyof typeof COLUMNS;
	disabled?: boolean;
	className?: string;
	children: ReactNode;
}

/** One name is required. */
type ChoiceGroupProps<T extends string> = ChoiceGroupBaseProps<T> &
	({ "aria-label": string } | { "aria-labelledby": string });

/**
 * Pick one of several pictures or longer choices. A radio group: arrow keys move
 * the choice. Name it with `aria-label`, or `aria-labelledby` and the id of a
 * visible heading; inside `FormField group` the label names it.
 */
function ChoiceGroup<T extends string>({
	"aria-label": ariaLabel,
	"aria-labelledby": ariaLabelledBy,
	"aria-invalid": ariaInvalid,
	value,
	onValueChange,
	onBlur,
	columns = 2,
	className,
	children,
	...props
}: ChoiceGroupProps<T>) {
	return (
		<InvalidContext.Provider value={ariaInvalid === true || ariaInvalid === "true"}>
			<div className="@container/choices min-w-0">
				<RadioGroup<T | null>
					data-slot="choice-group"
					aria-label={ariaLabel}
					aria-labelledby={ariaLabelledBy}
					aria-invalid={ariaInvalid}
					value={value ?? null}
					onValueChange={(next) => next !== null && onValueChange(next)}
					onBlur={(event) => {
						if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.();
					}}
					onKeyDown={(event) => {
						// Locked, the keys of the choice would scroll the page instead.
						if (props.disabled && (event.key === " " || event.key.startsWith("Arrow"))) {
							event.preventDefault();
						}
					}}
					className={cn("grid gap-3", COLUMNS[columns], className)}
					{...props}
				>
					{children}
				</RadioGroup>
			</div>
		</InvalidContext.Provider>
	);
}

interface ChoiceTileProps {
	value: string;
	/** A picture of the choice. Decorative: the title names it. */
	media?: ReactNode;
	/** Names the choice. */
	title: ReactNode;
	description?: ReactNode;
	disabled?: boolean;
	className?: string;
}

function ChoiceTile({ value, media, title, description, disabled, className }: ChoiceTileProps) {
	const id = useId();
	const invalid = useContext(InvalidContext);
	return (
		<Radio.Root
			value={value}
			disabled={disabled}
			data-slot="choice-tile"
			aria-labelledby={`${id}-title`}
			aria-describedby={description ? `${id}-description` : undefined}
			className={cn(
				"group/tile relative flex min-h-11 min-w-0 cursor-pointer flex-col gap-3 rounded-md border bg-card p-3 text-start text-foreground select-none",
				"transition-[background-color,border-color] duration-fast state-layer focus-ring",
				invalid
					? "not-data-disabled:border-destructive"
					: "border-input-border data-unchecked:not-data-disabled:hover:border-muted-foreground data-checked:not-data-disabled:border-accent-foreground",
				"data-checked:not-data-disabled:bg-accent",
				"data-disabled:cursor-not-allowed data-disabled:border-border data-disabled:bg-muted data-disabled:text-muted-foreground",
				className,
			)}
		>
			{media ? (
				<span className="block w-full overflow-hidden rounded-sm" aria-hidden="true">
					{media}
				</span>
			) : null}
			{/* The check has its own room, so nothing moves when it appears: beside the
			    words, or above them in a group under 15rem. */}
			<span
				className={cn(
					"flex min-w-0 flex-col gap-0.5",
					!media && "pe-7 @max-[15rem]/choices:pe-0 @max-[15rem]/choices:pt-6",
				)}
			>
				<span id={`${id}-title`} className="text-ui font-medium">
					{title}
				</span>
				{description ? (
					<span
						id={`${id}-description`}
						className="text-helper text-muted-foreground group-data-checked/tile:not-group-data-disabled/tile:text-foreground"
					>
						{description}
					</span>
				) : null}
			</span>
			{/* Its own fill, because it can lie on the picture. Not a primary fill: only
			    a checked box and a switch thumb have that. */}
			<Radio.Indicator className="absolute end-2 top-2 flex size-5 items-center justify-center rounded-full border border-accent-foreground bg-accent text-accent-foreground group-data-disabled/tile:border-muted-foreground group-data-disabled/tile:bg-muted group-data-disabled/tile:text-muted-foreground">
				<Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
			</Radio.Indicator>
		</Radio.Root>
	);
}

export type { ChoiceGroupProps, ChoiceTileProps };
export { ChoiceGroup, ChoiceTile };
