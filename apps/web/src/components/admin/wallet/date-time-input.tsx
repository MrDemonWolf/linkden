"use client";

import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Input, type InputProps } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Stands for a date with a part missing. It is no date, so the form's check must refuse it. */
export const UNFINISHED_DATE = "unfinished";
/** What that check says for a date without a time. */
export const UNFINISHED_DAY_TEXT = "Enter the whole date, or clear it";

/**
 * `Input` for a date, with a time or (`type="date"`) without. Every date field uses it. While a
 * part is missing the browser gives "", the same as for a field that was cleared, and only
 * `badInput` tells the two apart. This gives UNFINISHED_DATE then, so that a half-typed date
 * never clears the saved one.
 */
export function DateTimeInput({
	ref,
	type = "datetime-local",
	value,
	onValueChange,
	onBlur,
	className,
	...props
}: Omit<InputProps, "type" | "value" | "onChange" | "onKeyUp" | "ref"> & {
	ref?: Ref<HTMLInputElement>;
	type?: "date" | "datetime-local";
	value: string;
	onValueChange: (value: string) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	useImperativeHandle(ref, () => input.current as HTMLInputElement);
	// React never writes the value itself: it would also write the attribute, and on that Firefox
	// drops the other parts of a half-typed date.
	const [first] = useState(value === UNFINISHED_DATE ? "" : value);
	useLayoutEffect(() => {
		const field = input.current;
		if (!field || value === UNFINISHED_DATE) return;
		// A half-typed date reads "" already, and Safari ignores "" on top of "".
		if (value === "" && field.validity.badInput) {
			field.value = type === "date" ? "2000-01-01" : "2000-01-01T00:00";
		}
		if (field.value !== value) field.value = value;
	}, [value, type]);
	const read = ({ currentTarget }: { currentTarget: HTMLInputElement }) => {
		const next = currentTarget.validity.badInput ? UNFINISHED_DATE : currentTarget.value;
		if (next !== value) onValueChange(next);
	};
	return (
		<Input
			{...props}
			ref={input}
			type={type}
			defaultValue={first}
			// An empty date shows the browser's stand-in, in Safari today's date, as a placeholder.
			// The fill and not `color`: Safari makes the color it is given paler, to under 2:1.
			// Only when empty: that paler color is also how Safari marks the parts not typed yet.
			data-empty={value === "" || undefined}
			className={cn(
				"data-empty:not-focus:[-webkit-text-fill-color:var(--muted-foreground)]",
				className,
			)}
			onChange={read}
			// From "" to a first part, and back, the browser sends no change event.
			onKeyUp={read}
			onBlur={(event) => {
				read(event);
				onBlur?.(event);
			}}
		/>
	);
}
