"use client";

import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { Input, type InputProps } from "@/components/ui/input";

/** Stands for a date with a part missing. It is no date, so the form's check must refuse it. */
export const UNFINISHED_DATE = "unfinished";

/**
 * `Input` for a `datetime-local` value. While a part is missing the browser gives "", the same
 * as for a field that was cleared, and only `badInput` tells the two apart. This gives
 * UNFINISHED_DATE then, so that a half-typed date never clears the saved one.
 */
export function DateTimeInput({
	ref,
	value,
	onValueChange,
	onBlur,
	...props
}: Omit<InputProps, "type" | "value" | "onChange" | "onKeyUp" | "ref"> & {
	ref?: Ref<HTMLInputElement>;
	value: string;
	onValueChange: (value: string) => void;
}) {
	const input = useRef<HTMLInputElement>(null);
	useImperativeHandle(ref, () => input.current as HTMLInputElement);
	useEffect(() => {
		// Cleared from outside, such as by Discard. The browser's value was "" already, so without
		// this it keeps the parts that were typed on screen.
		if (value === "" && input.current?.validity.badInput) input.current.value = "";
	}, [value]);
	const read = ({ currentTarget }: { currentTarget: HTMLInputElement }) => {
		const next = currentTarget.validity.badInput ? UNFINISHED_DATE : currentTarget.value;
		if (next !== value) onValueChange(next);
	};
	return (
		<Input
			{...props}
			ref={input}
			type="datetime-local"
			value={value === UNFINISHED_DATE ? "" : value}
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
