import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DateTimeInput, dayError, UNFINISHED_DATE } from "../date-time-input";

const SAVED = "2099-03-04T10:30";
const field = () => screen.getByLabelText("Ends") as HTMLInputElement;
/** jsdom has no `badInput`. */
const setBadInput = (badInput: boolean) =>
	Object.defineProperty(field(), "validity", { configurable: true, value: { badInput } });

function open(value: string) {
	const onValueChange = vi.fn();
	const draw = (next: string) => (
		<DateTimeInput aria-label="Ends" value={next} onValueChange={onValueChange} />
	);
	const { rerender } = render(draw(value));
	return { onValueChange, show: (next: string) => rerender(draw(next)) };
}

afterEach(cleanup);

describe("DateTimeInput", () => {
	it("leaves the field alone while a part is missing: Firefox drops the rest otherwise", () => {
		const { onValueChange, show } = open(SAVED);
		const attribute = field().getAttribute("value");
		setBadInput(true);
		fireEvent.change(field(), { target: { value: "" } });
		expect(onValueChange).toHaveBeenLastCalledWith(UNFINISHED_DATE);
		const written = vi.spyOn(field(), "value", "set");
		show(UNFINISHED_DATE);
		expect(field().getAttribute("value")).toBe(attribute);
		expect(written).not.toHaveBeenCalled();
	});

	it("writes a whole date before it clears a half-typed one: Safari ignores the clear otherwise", () => {
		const { show } = open("");
		setBadInput(true);
		show(UNFINISHED_DATE);
		const written = vi.spyOn(field(), "value", "set");
		show("");
		expect(written.mock.calls).toEqual([["2000-01-01T00:00"], [""]]);
		// The same before a value that is no date, which the field turns into "".
		setBadInput(true);
		show(UNFINISHED_DATE);
		written.mockClear();
		show("12.05.1990");
		expect(written.mock.calls).toEqual([["2000-01-01T00:00"], ["12.05.1990"]]);
	});

	it("is marked empty only with no date at all, so a half-typed one never looks like a placeholder", () => {
		const { show } = open("");
		expect(field().hasAttribute("data-empty")).toBe(true);
		show(UNFINISHED_DATE);
		expect(field().hasAttribute("data-empty")).toBe(false);
		show(SAVED);
		expect(field().hasAttribute("data-empty")).toBe(false);
	});

	it("does the same for a date without a time", () => {
		const onValueChange = vi.fn();
		const draw = (value: string) => (
			<DateTimeInput aria-label="Ends" type="date" value={value} onValueChange={onValueChange} />
		);
		const { rerender } = render(draw("1990-05-12"));
		expect(field().type).toBe("date");
		setBadInput(true);
		fireEvent.change(field(), { target: { value: "" } });
		expect(onValueChange).toHaveBeenLastCalledWith(UNFINISHED_DATE);
		rerender(draw(UNFINISHED_DATE));
		const written = vi.spyOn(field(), "value", "set");
		rerender(draw(""));
		expect(written.mock.calls).toEqual([["2000-01-01"], [""]]);
	});

	it("shows every value that comes from outside", () => {
		const { show } = open(SAVED);
		expect(field().value).toBe(SAVED);
		for (const next of ["2099-05-06T07:08", "", SAVED]) {
			show(next);
			expect(field().value).toBe(next);
		}
		show(UNFINISHED_DATE);
		fireEvent.change(field(), { target: { value: "" } });
		show(SAVED);
		expect(field().value).toBe(SAVED);
	});

	it("does not clear a value it cannot show when the field is only left", () => {
		const onValueChange = vi.fn();
		const draw = (value: string) => (
			<DateTimeInput aria-label="Ends" type="date" value={value} onValueChange={onValueChange} />
		);
		const { rerender } = render(draw("12.05.1990"));
		expect(field().value).toBe("");
		fireEvent.keyUp(field());
		fireEvent.blur(field());
		expect(onValueChange).not.toHaveBeenCalled();

		// A date typed over it is taken, and that one can be cleared.
		fireEvent.change(field(), { target: { value: "1990-05-12" } });
		expect(onValueChange).toHaveBeenLastCalledWith("1990-05-12");
		rerender(draw("1990-05-12"));
		fireEvent.change(field(), { target: { value: "" } });
		expect(onValueChange).toHaveBeenLastCalledWith("");
	});

	it("takes a clearing after a part was typed over a value it could not show", () => {
		const { onValueChange, show } = open("12.05.1990");
		setBadInput(true);
		fireEvent.keyUp(field());
		expect(onValueChange).toHaveBeenLastCalledWith(UNFINISHED_DATE);
		show(UNFINISHED_DATE);
		setBadInput(false);
		fireEvent.keyUp(field());
		expect(onValueChange).toHaveBeenLastCalledWith("");
	});
});

describe("dayError", () => {
	it("asks for a year of four digits, and leaves the stored day alone", () => {
		expect(dayError("1990-05-12", "")).toBeNull();
		expect(dayError("", "1990-05-12")).toBeNull();
		expect(dayError(undefined, undefined)).toBeNull();
		expect(dayError(UNFINISHED_DATE, UNFINISHED_DATE)).toBe("Enter the whole date, or clear it.");
		for (const day of ["0090-05-12", "12345-05-12", "0000-01-01"]) {
			expect(dayError(day, "")).toBe("Enter a year with four digits.");
			expect(dayError(day, day)).toBeNull();
		}
		// Not from the date field: the schema has the word on it.
		expect(dayError("12.05.1990", "")).toBeNull();
	});
});
