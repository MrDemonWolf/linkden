"use client";

import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Input, type InputProps } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Stands for a date with a part missing. It is no date, so the form's check must refuse it. */
export const UNFINISHED_DATE = "unfinished";

/** Null for a day that can be saved, and for the stored one: it stays as it is. */
export function dayError(day: unknown, saved: unknown): string | null {
	if (day === UNFINISHED_DATE) return "Enter the whole date, or clear it.";
	if (typeof day !== "string" || day === saved) return null;
	// The browser takes years of up to six digits, and of fewer than four.
	const year = /^(\d+)-\d\d-\d\d$/.exec(day)?.[1];
	return year && !/^[1-9]\d{3}$/.test(year) ? "Enter a year with four digits." : null;
}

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
	/** The value is no date, so the control can't show it and reads "". */
	const isUnshown = useRef(false);
	useLayoutEffect(() => {
		const field = input.current;
		if (!field) return;
		if (value !== UNFINISHED_DATE) {
			// A half-typed date reads "" already, and Safari ignores "" on top of "". A value
			// that is no date becomes "" too.
			if (field.validity.badInput) {
				field.value = type === "date" ? "2000-01-01" : "2000-01-01T00:00";
			}
			if (field.value !== value) field.value = value;
		}
		isUnshown.current = value !== UNFINISHED_DATE && value !== "" && field.value === "";
	}, [value, type]);
	const read = ({ currentTarget }: { currentTarget: HTMLInputElement }) => {
		const next = currentTarget.validity.badInput ? UNFINISHED_DATE : currentTarget.value;
		// Nothing was cleared: the field never showed that value.
		if (next === "" && isUnshown.current) return;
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
