import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Input } from "@/components/ui/input";
import { DateTimeInput, UNFINISHED_DATE } from "../date-time-input";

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
	});

	it("is marked empty only with no date at all, so a half-typed one never looks like a placeholder", () => {
		const { show } = open("");
		expect(field().hasAttribute("data-empty")).toBe(true);
		show(UNFINISHED_DATE);
		expect(field().hasAttribute("data-empty")).toBe(false);
		show(SAVED);
		expect(field().hasAttribute("data-empty")).toBe(false);
	});

	it("marks an empty plain date field too, and no other kind of field", () => {
		const draw = (type: string, value: string) => (
			<Input aria-label="Ends" type={type} value={value} onChange={() => {}} />
		);
		const { rerender } = render(draw("date", ""));
		expect(field().hasAttribute("data-empty")).toBe(true);
		rerender(draw("date", "2099-03-04"));
		expect(field().hasAttribute("data-empty")).toBe(false);
		rerender(draw("text", ""));
		expect(field().hasAttribute("data-empty")).toBe(false);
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
});
