import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormField } from "../form-field";
import { Select } from "../select";

const positioner = vi.hoisted(() => ({ props: vi.fn() }));

// The real positioner, with its props noted: jsdom has no layout to measure.
vi.mock("@base-ui/react/select", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@base-ui/react/select")>();
	const { Positioner } = actual.Select;
	return {
		...actual,
		Select: {
			...actual.Select,
			Positioner: (props: React.ComponentProps<typeof Positioner>) => {
				positioner.props(props);
				return <Positioner {...props} />;
			},
		},
	};
});

afterEach(() => {
	cleanup();
	positioner.props.mockClear();
});

describe("Select field feedback", () => {
	it("keeps a control's label, helper and validation error attached to the trigger", () => {
		render(
			<>
				<span id="delivery-label">Deliver messages to</span>
				<Select
					value="email"
					onValueChange={vi.fn()}
					items={[{ value: "email", label: "Email only" }]}
					aria-labelledby="delivery-label"
					aria-describedby="delivery-hint delivery-error"
					aria-invalid={true}
				/>
				<p id="delivery-hint">Email uses the configured provider.</p>
				<p id="delivery-error">Set an API key first.</p>
			</>,
		);
		const field = screen.getByRole("combobox", { name: "Deliver messages to" });
		expect(field.getAttribute("aria-invalid")).toBe("true");
		expect(field.getAttribute("aria-describedby")).toBe("delivery-hint delivery-error");
		for (const id of field.getAttribute("aria-describedby")?.split(" ") ?? []) {
			expect(document.getElementById(id)?.textContent).toBeTruthy();
		}
	});

	it("names the open list after its field", async () => {
		render(
			<FormField id="lang" label="Language">
				{(control) => (
					<Select
						{...control}
						value="en"
						onValueChange={vi.fn()}
						items={[{ value: "en", label: "English" }]}
					/>
				)}
			</FormField>,
		);
		const field = screen.getByRole("combobox", { name: "Language" });
		act(() => field.focus());
		fireEvent.keyDown(field, { key: "ArrowDown" });
		expect(await screen.findByRole("listbox", { name: "Language" })).toBeTruthy();
		// In dark the highlighted fill is as dark as the list: the edge is what shows the option.
		expect(screen.getByRole("option", { name: "English" }).className.split(" ")).toContain(
			"dark:data-highlighted:shadow-[inset_0_0_0_1px_var(--info-border)]",
		);
	});

	it("names the open list after its aria-label when there is no label on screen", async () => {
		render(
			<Select
				id="form-filter"
				value="all"
				onValueChange={vi.fn()}
				items={[{ value: "all", label: "All forms" }]}
				aria-label="Filter by form"
			/>,
		);
		const field = screen.getByRole("combobox", { name: "Filter by form" });
		act(() => field.focus());
		fireEvent.keyDown(field, { key: "ArrowDown" });
		const list = await screen.findByRole("listbox", { name: "Filter by form" });
		// An id alone does not mean that a label with that id exists.
		expect(list.hasAttribute("aria-labelledby")).toBe(false);
	});

	it("still selects an option by keyboard when helper metadata is supplied", async () => {
		const onValueChange = vi.fn();
		render(
			<>
				<Select
					value="database"
					onValueChange={onValueChange}
					items={[
						{ value: "database", label: "Inbox only" },
						{ value: "both", label: "Inbox and email" },
					]}
					aria-label="Deliver messages to"
					aria-describedby="delivery-hint"
				/>
				<p id="delivery-hint">Choose where messages are delivered.</p>
			</>,
		);
		const field = screen.getByRole("combobox", { name: "Deliver messages to" });
		field.focus();
		fireEvent.keyDown(field, { key: "ArrowDown" });
		const option = await screen.findByRole("option", { name: "Inbox and email" });
		fireEvent.keyDown(option, { key: "Enter" });
		expect(onValueChange).toHaveBeenCalledWith("both");
	});

	it("holds toasts back only while its list is open", async () => {
		const css = readFileSync(resolve(__dirname, "../../../index.css"), "utf8");
		const open = css.match(/\[data-slot="select-content"\][^,)]*/)?.[0] ?? "";
		render(
			<Select
				value="a"
				onValueChange={vi.fn()}
				items={[{ value: "a", label: "Option A" }]}
				aria-label="Choice"
			/>,
		);
		const field = screen.getByRole("combobox", { name: "Choice" });
		act(() => field.focus());
		// Base UI keeps the closed list in the page, hidden, from the first focus on.
		await waitFor(() =>
			expect(document.querySelector('[data-slot="select-content"]')).not.toBeNull(),
		);
		expect(document.querySelector(open)).toBeNull();
		fireEvent.keyDown(field, { key: "ArrowDown" });
		await screen.findByRole("option", { name: "Option A" });
		expect(document.querySelector(open)).not.toBeNull();
	});

	it("does not count opening the list as leaving the field", async () => {
		const onBlur = vi.fn();
		render(
			<Select
				value="a"
				onValueChange={vi.fn()}
				items={[{ value: "a", label: "Option A" }]}
				aria-label="Choice"
				onBlur={onBlur}
			/>,
		);
		const field = screen.getByRole("combobox", { name: "Choice" });
		field.focus();
		fireEvent.keyDown(field, { key: "ArrowDown" });
		await screen.findByRole("option", { name: "Option A" });
		fireEvent.blur(field);
		expect(onBlur).not.toHaveBeenCalled();
	});

	it("reports leaving a closed field", () => {
		const onBlur = vi.fn();
		render(
			<Select value="a" onValueChange={vi.fn()} items={[]} aria-label="Choice" onBlur={onBlur} />,
		);
		fireEvent.blur(screen.getByRole("combobox", { name: "Choice" }));
		expect(onBlur).toHaveBeenCalledTimes(1);
	});

	it("gives a value more lines when the text is larger than normal, and one line otherwise", () => {
		render(
			<Select
				value=""
				onValueChange={vi.fn()}
				items={[{ value: "", label: "Not set (UTC)" }]}
				aria-label="Time zone"
			/>,
		);
		const field = screen.getByRole("combobox", { name: "Time zone" });
		// 0px at a 16px root, 1000px at 17px: wider than any select, so a small step up counts.
		const large = "@max-[calc(1000rem-16000px)]/select-value:";
		const value = screen.getByText("Not set (UTC)");
		expect(value.className.split(" ")).toEqual(
			expect.arrayContaining(["truncate", `${large}break-words`, `${large}whitespace-normal`]),
		);
		// The whole value shows, however many lines it takes.
		expect(value.className).not.toContain("line-clamp");
		expect(value.parentElement?.className).toContain("@container/select-value");
		// The box grows with the lines, and its padding does not grow with the text.
		const box = field.className.split(" ");
		expect(box).toEqual(expect.arrayContaining(["min-h-(--control-height)", "px-[12px]"]));
		expect(box).not.toContain("h-(--control-height)");
		expect(box).not.toContain("px-3");
	});

	it("opens its list beside the field, not over it", async () => {
		render(
			<Select
				value="a"
				onValueChange={vi.fn()}
				items={[{ value: "a", label: "Option A" }]}
				aria-label="Choice"
			/>,
		);
		const field = screen.getByRole("combobox", { name: "Choice" });
		field.focus();
		fireEvent.keyDown(field, { key: "ArrowDown" });
		await screen.findByRole("option", { name: "Option A" });
		expect(positioner.props).toHaveBeenLastCalledWith(
			expect.objectContaining({ alignItemWithTrigger: false, align: "start", sideOffset: 4 }),
		);
	});

	it("says so when there is nothing to choose, instead of opening an empty box", async () => {
		render(<Select value="" onValueChange={vi.fn()} items={[]} aria-label="Choice" />);
		const field = screen.getByRole("combobox", { name: "Choice" });
		field.focus();
		fireEvent.keyDown(field, { key: "ArrowDown" });
		expect(await screen.findByText("Nothing to choose yet")).toBeTruthy();
	});
});

describe("Select inside a form", () => {
	const ITEMS = [
		{ value: "a", label: "Option A" },
		{ value: "b", label: "Option B" },
	];

	it("sends its value under its own name", () => {
		render(
			<form aria-label="Page">
				<Select
					name="theme"
					required
					value="b"
					onValueChange={vi.fn()}
					items={ITEMS}
					aria-label="Theme"
				/>
			</form>,
		);
		const form = screen.getByRole("form") as HTMLFormElement;
		expect(new FormData(form).get("theme")).toBe("b");
		expect(form.querySelector<HTMLInputElement>('input[name="theme"]')?.required).toBe(true);
		expect(screen.getByRole("combobox").getAttribute("aria-required")).toBe("true");
	});

	async function openList(onBlur: () => void) {
		const onValueChange = vi.fn();
		render(
			<>
				<Select
					value="a"
					onValueChange={onValueChange}
					items={ITEMS}
					aria-label="Choice"
					onBlur={onBlur}
				/>
				<button type="button">Next</button>
			</>,
		);
		const field = screen.getByRole("combobox", { name: "Choice" });
		act(() => field.focus());
		fireEvent.keyDown(field, { key: "ArrowDown" });
		await screen.findByRole("option", { name: "Option A" });
		return { field, onValueChange };
	}
	const settle = () => act(() => new Promise((done) => setTimeout(done, 150)));

	it("choosing an option is not leaving the field", async () => {
		const onBlur = vi.fn();
		const { field, onValueChange } = await openList(onBlur);
		fireEvent.keyDown(screen.getByRole("option", { name: "Option B" }), { key: "Enter" });
		await settle();
		expect(onValueChange).toHaveBeenCalledWith("b");
		expect(document.activeElement).toBe(field);
		expect(onBlur).not.toHaveBeenCalled();
	});

	it("closing the list with focus somewhere else is leaving it, once", async () => {
		const onBlur = vi.fn();
		await openList(onBlur);
		fireEvent.keyDown(screen.getByRole("option", { name: "Option A" }), { key: "Tab" });
		act(() => screen.getByRole("button", { name: "Next", hidden: true }).focus());
		await settle();
		expect(document.activeElement?.textContent).toBe("Next");
		expect(onBlur).toHaveBeenCalledTimes(1);
	});
});
