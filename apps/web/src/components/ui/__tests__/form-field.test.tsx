import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChoiceGroup, ChoiceTile } from "../choice-group";
import { fieldFrame } from "../field-control";
import { FormField, SettingList } from "../form-field";
import { Input } from "../input";
import { InputGroup, InputGroupInput } from "../input-group";
import { Label } from "../label";
import { SegmentedControl } from "../segmented-control";
import { Select } from "../select";
import { Switch } from "../switch";
import { Textarea } from "../textarea";

afterEach(cleanup);

const describedBy = (el: HTMLElement) =>
	(el.getAttribute("aria-describedby") ?? "")
		.split(" ")
		.map((id) => document.getElementById(id)?.textContent);

it("a group and a plain field have the same frame", () => {
	render(
		<>
			<Input aria-label="Plain" />
			<InputGroup data-testid="group">
				<InputGroupInput aria-label="Inside" />
			</InputGroup>
		</>,
	);
	const plain = screen.getByRole("textbox", { name: "Plain" });
	const inside = screen.getByRole("textbox", { name: "Inside" });
	for (const name of fieldFrame.split(" ")) {
		expect(plain.classList.contains(name), name).toBe(true);
		expect(screen.getByTestId("group").classList.contains(name), name).toBe(true);
	}
	for (const name of ["border", "bg-card", "hover:border-muted-foreground"]) {
		expect(inside.classList.contains(name), name).toBe(false);
	}
});

it("a label beside a disabled switch shows it cannot be pressed", () => {
	render(<Label htmlFor="x">Name</Label>);
	const classes = screen.getByText("Name").className.split(/\s+/);
	expect(classes).toContain("peer-data-disabled:cursor-not-allowed");
	expect(classes).not.toContain("peer-disabled:cursor-not-allowed");
});

describe("FormField", () => {
	it.each(["stack", "row", "switch"] as const)(
		"names the control and always describes it with the hint (%s)",
		(layout) => {
			const field = (error?: string) => (
				<FormField id="name" label="Name" hint="Shown on your page." error={error} layout={layout}>
					{(control) => <Input {...control} />}
				</FormField>
			);
			const { rerender } = render(field());
			const input = screen.getByRole("textbox", { name: "Name" });
			expect(describedBy(input)).toEqual(["Shown on your page."]);
			expect(input.getAttribute("aria-invalid")).toBeNull();

			rerender(field("Enter a name."));
			expect(input.getAttribute("aria-invalid")).toBe("true");
			expect(describedBy(input)).toEqual(["Shown on your page.", "Enter a name."]);
		},
	);

	it("describes nothing when there is no hint or error", () => {
		render(
			<FormField id="name" label="Name">
				{(control) => <Input {...control} />}
			</FormField>,
		);
		expect(screen.getByRole("textbox").hasAttribute("aria-describedby")).toBe(false);
	});

	it("says a field is optional in its label", () => {
		render(
			<FormField id="bio" label="Bio" optional>
				{(control) => <Input {...control} />}
			</FormField>,
		);
		expect(screen.getByRole("textbox", { name: "Bio (optional)" })).toBeTruthy();
	});

	it("shows the counter from 80% of the limit", () => {
		const field = (value: string) => (
			<FormField id="bio" label="Bio" counter={{ value, max: 10 }}>
				{(control) => <Input {...control} value={value} readOnly />}
			</FormField>
		);
		const { rerender } = render(field("1234567"));
		expect(screen.queryByText("7/10")).toBeNull();
		rerender(field("12345678"));
		expect(screen.getByText("8/10")).toBeTruthy();
		rerender(field("12345678901"));
		expect(screen.getByText("11/10").className).toContain("text-destructive");
	});

	it("reports leaving the field", () => {
		const onBlur = vi.fn();
		render(
			<FormField id="name" label="Name" onBlur={onBlur}>
				{(control) => <Input {...control} />}
			</FormField>,
		);
		fireEvent.blur(screen.getByRole("textbox"));
		expect(onBlur).toHaveBeenCalledTimes(1);
	});

	it("connects a Select and a Switch the same way", () => {
		render(
			<SettingList>
				<FormField id="deliver" label="Deliver to" hint="Where messages go.">
					{(control) => (
						<Select
							{...control}
							value="inbox"
							onValueChange={vi.fn()}
							items={[{ value: "inbox", label: "Inbox" }]}
						/>
					)}
				</FormField>
				<FormField id="accept" label="Accept messages" hint="Shows the form." layout="switch">
					{(control) => <Switch {...control} />}
				</FormField>
			</SettingList>,
		);
		expect(describedBy(screen.getByRole("combobox", { name: "Deliver to" }))).toEqual([
			"Where messages go.",
		]);
		expect(describedBy(screen.getByRole("switch", { name: "Accept messages" }))).toEqual([
			"Shows the form.",
		]);
	});
});

it("a switch row can stack, so large text on a phone keeps room for the label", () => {
	render(
		<FormField id="accept" label="Accept messages" hint="Shows the form." layout="switch">
			{(control) => <Switch {...control} />}
		</FormField>,
	);
	const row = document.querySelector('[data-slot="form-field"]');
	expect(row?.className.split(/\s+/)).toContain("flex-wrap");
	expect(row?.firstElementChild?.className.split(/\s+/)).toEqual(
		expect.arrayContaining(["grow", "basis-36"]),
	);
});

it("keeps label, control and hint 8px apart, and setting rows 16px from their line", () => {
	render(
		<SettingList>
			{(["stack", "row"] as const).map((layout) => (
				<FormField key={layout} id={layout} label="Name" error="Enter a name." layout={layout}>
					{(control) => <Input {...control} />}
				</FormField>
			))}
		</SettingList>,
	);
	const [stack, row] = document.querySelectorAll('[data-slot="form-field"]');
	const error = document.querySelector('[data-slot="field-error"]');
	for (const box of [stack, row?.firstElementChild, row?.querySelector("input")?.parentElement]) {
		expect(box?.className.split(/\s+/)).toContain("gap-2");
	}
	expect(error?.className.split(/\s+/)).toContain("gap-2");
	expect(document.querySelector('[data-slot="setting-list"]')?.classList).toContain("*:py-4");
});

describe("Textarea focus", () => {
	function setup() {
		const onFocus = vi.fn();
		const onBlur = vi.fn();
		render(<Textarea aria-label="Bio" onFocus={onFocus} onBlur={onBlur} />);
		const field = screen.getByRole("textbox", { name: "Bio" });
		// jsdom has no scrollIntoView.
		const scroll = vi.fn();
		field.scrollIntoView = scroll;
		return { field, scroll, onFocus, onBlur };
	}

	it("from the keyboard moves the field clear of the save bar", () => {
		const { field, scroll, onFocus, onBlur } = setup();
		act(() => field.focus());
		expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
		expect(onFocus).toHaveBeenCalledTimes(1);
		act(() => field.blur());
		expect(onBlur).toHaveBeenCalledTimes(1);
		act(() => field.focus());
		expect(scroll).toHaveBeenCalledTimes(2);
	});

	it("from a press leaves the field where it is", () => {
		const { field, scroll, onFocus } = setup();
		// jsdom never sets :active; a browser does while the pointer is down.
		vi.spyOn(field, "matches").mockImplementation((selector) => selector === ":active");
		act(() => field.focus());
		expect(onFocus).toHaveBeenCalledTimes(1);
		expect(scroll).not.toHaveBeenCalled();
	});

	it("leaves the field where it is when the window gets focus back", () => {
		const { field, scroll } = setup();
		act(() => field.focus());
		scroll.mockClear();
		// The field stays the active element while another window has focus.
		fireEvent.blur(field);
		fireEvent.focus(field);
		expect(scroll).not.toHaveBeenCalled();
	});
});

describe("FormField group", () => {
	const OPTIONS = [
		{ value: "both", label: "Both" },
		{ value: "inbox", label: "Inbox" },
	] as const;
	function Groups({ onBlur }: { onBlur: () => void }) {
		return (
			<>
				<FormField
					group
					id="send"
					label="Deliver to"
					hint="Where messages go."
					error="Choose one."
					onBlur={onBlur}
				>
					{(control) => (
						<SegmentedControl {...control} value="both" onValueChange={vi.fn()} options={OPTIONS} />
					)}
				</FormField>
				<FormField
					group
					id="layout"
					label="Layout"
					hint="How it looks."
					error="Pick a layout."
					onBlur={onBlur}
				>
					{(control) => (
						<ChoiceGroup {...control} value="a" onValueChange={vi.fn()}>
							<ChoiceTile value="a" title="Split" />
							<ChoiceTile value="b" title="Stacked" />
						</ChoiceGroup>
					)}
				</FormField>
			</>
		);
	}

	it("names and describes the group, with a label that is not a <label>", () => {
		render(<Groups onBlur={vi.fn()} />);
		const send = screen.getByRole("radiogroup", { name: "Deliver to" });
		expect(describedBy(send)).toEqual(["Where messages go.", "Choose one."]);
		expect(send.getAttribute("aria-invalid")).toBe("true");
		const layout = screen.getByRole("radiogroup", { name: "Layout" });
		expect(describedBy(layout)).toEqual(["How it looks.", "Pick a layout."]);
		const label = document.getElementById("send-label");
		expect(label?.tagName).toBe("SPAN");
		expect(label?.hasAttribute("for")).toBe(false);
	});

	it("gives the label the same id without a group", () => {
		render(
			<FormField id="name" label="Name">
				{(control) => <Input {...control} />}
			</FormField>,
		);
		const label = document.getElementById("name-label") as HTMLLabelElement;
		expect(label.tagName).toBe("LABEL");
		expect(label.htmlFor).toBe("name");
	});

	it("reports leaving the group, not moving inside it", () => {
		const onBlur = vi.fn();
		render(<Groups onBlur={onBlur} />);
		for (const name of ["Deliver to", "Layout"]) {
			onBlur.mockClear();
			const [first, second] = within(screen.getByRole("radiogroup", { name })).getAllByRole(
				"radio",
			) as [HTMLElement, HTMLElement];
			fireEvent.blur(first, { relatedTarget: second });
			expect(onBlur).not.toHaveBeenCalled();
			fireEvent.blur(second, { relatedTarget: document.body });
			expect(onBlur).toHaveBeenCalledTimes(1);
		}
	});

	it("does the same for a group that passes its own blur event on", () => {
		const onBlur = vi.fn();
		render(
			<FormField group id="days" label="Days" onBlur={onBlur}>
				{(control) => (
					<fieldset {...control}>
						<input type="checkbox" aria-label="Monday" />
						<input type="checkbox" aria-label="Tuesday" />
					</fieldset>
				)}
			</FormField>,
		);
		expect(screen.getByRole("group", { name: "Days" })).toBeTruthy();
		const [monday, tuesday] = screen.getAllByRole("checkbox") as [HTMLElement, HTMLElement];
		fireEvent.blur(monday, { relatedTarget: tuesday });
		expect(onBlur).not.toHaveBeenCalled();
		fireEvent.blur(tuesday);
		expect(onBlur).toHaveBeenCalledTimes(1);
	});
});
