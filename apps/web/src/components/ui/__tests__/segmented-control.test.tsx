import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormField } from "../form-field";
import { SegmentedControl } from "../segmented-control";
import { ToggleGroup, ToggleGroupItem } from "../toggle-group";

afterEach(cleanup);

const OPTIONS = [
	{ value: "light", label: "Light", icon: Sun },
	{ value: "dark", label: "Dark", icon: Moon },
	{ value: "system", label: "System", icon: Monitor },
] as const;
type Mode = (typeof OPTIONS)[number]["value"];

function Example({ onChange, iconOnly }: { onChange?: (v: Mode) => void; iconOnly?: boolean }) {
	const [value, setValue] = useState<Mode>("light");
	return (
		<SegmentedControl<Mode>
			aria-label="Color mode"
			value={value}
			onValueChange={(next) => {
				setValue(next);
				onChange?.(next);
			}}
			options={OPTIONS}
			iconOnly={iconOnly}
		/>
	);
}

const checked = () =>
	screen.getAllByRole("radio").map((radio) => radio.getAttribute("aria-checked"));

async function press(key: string) {
	await act(async () => {
		fireEvent.keyDown(document.activeElement as Element, { key });
	});
}

describe("SegmentedControl", () => {
	it("is a named radio group with one item checked", () => {
		render(<Example />);
		expect(screen.getByRole("radiogroup", { name: "Color mode" })).toBeTruthy();
		expect(checked()).toEqual(["true", "false", "false"]);
	});

	it("moves with the arrow keys, wraps, and is one Tab stop", async () => {
		const onChange = vi.fn();
		render(<Example onChange={onChange} />);
		const [first, , last] = screen.getAllByRole("radio") as HTMLElement[];
		expect(screen.getAllByRole("radio").map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);
		act(() => first?.focus());
		await press("ArrowRight");
		expect(checked()).toEqual(["false", "true", "false"]);
		await press("ArrowRight");
		expect(document.activeElement).toBe(last);
		expect(checked()).toEqual(["false", "false", "true"]);
		await press("ArrowRight");
		expect(document.activeElement).toBe(first);
		await press("ArrowLeft");
		expect(onChange.mock.calls.map(([value]) => value)).toEqual([
			"dark",
			"system",
			"light",
			"system",
		]);
	});

	it("names icon-only items", () => {
		render(<Example iconOnly />);
		fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
		expect(checked()).toEqual(["false", "true", "false"]);
	});

	it("shows the label of an icon-only item that has no icon", () => {
		render(
			<SegmentedControl
				aria-label="Color mode"
				iconOnly
				value="light"
				onValueChange={vi.fn()}
				options={[
					{ value: "light", label: "Light", icon: Sun },
					{ value: "dark", label: "Dark" },
				]}
			/>,
		);
		const light = screen.getByRole("radio", { name: "Light" });
		expect(light.textContent).toBe("");
		expect(light.querySelector("svg")).not.toBeNull();
		expect(screen.getByRole("radio", { name: "Dark" }).textContent).toBe("Dark");
	});

	it("can show that nothing is chosen, and can be off", () => {
		const onValueChange = vi.fn();
		render(
			<SegmentedControl
				aria-label="Color mode"
				value={undefined}
				onValueChange={onValueChange}
				options={OPTIONS}
				disabled
			/>,
		);
		expect(checked()).toEqual(["false", "false", "false"]);
		fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
		expect(onValueChange).not.toHaveBeenCalled();
	});
});

it("takes a field's props, and draws its error around the track only", () => {
	render(
		<SegmentedControl
			id="mode"
			aria-labelledby="mode-label"
			aria-describedby="mode-hint"
			aria-invalid
			value="light"
			onValueChange={vi.fn()}
			options={OPTIONS}
		/>,
	);
	const group = screen.getByRole("radiogroup");
	expect(group.id).toBe("mode");
	expect(group.getAttribute("aria-labelledby")).toBe("mode-label");
	expect(group.getAttribute("aria-describedby")).toBe("mode-hint");
	expect(group.getAttribute("aria-invalid")).toBe("true");
	expect(group.className).toContain("aria-invalid:shadow-[inset_0_0_0_1px_var(--destructive)]");
	for (const item of screen.getAllByRole("radio")) {
		expect(item.className).not.toContain("destructive");
		expect(item.className).toContain("data-checked:not-data-disabled:border-primary");
		// A label is never cut.
		expect(item.className).not.toContain("truncate");
	}
});

it("chips are a toolbar with one Tab stop", () => {
	render(
		<ToggleGroup aria-label="Filter blocks" defaultValue={["all"]}>
			<ToggleGroupItem value="all">All</ToggleGroupItem>
			<ToggleGroupItem value="drafts">Drafts</ToggleGroupItem>
		</ToggleGroup>,
	);
	const chips = within(screen.getByRole("toolbar", { name: "Filter blocks" }));
	expect(chips.getAllByRole("button").filter((chip) => chip.tabIndex === 0)).toHaveLength(1);
});

it("a disabled chip still shows that it is pressed", () => {
	render(
		<ToggleGroup defaultValue={["all"]} disabled>
			<ToggleGroupItem value="all">All</ToggleGroupItem>
			<ToggleGroupItem value="drafts">Drafts</ToggleGroupItem>
		</ToggleGroup>,
	);
	const all = screen.getByRole("button", { name: "All" }) as HTMLButtonElement;
	expect(all.getAttribute("aria-pressed")).toBe("true");
	expect(all.disabled).toBe(true);
	expect(all.className.split(/\s+/)).toEqual(
		expect.arrayContaining([
			"aria-pressed:disabled:border-muted-foreground",
			"aria-pressed:disabled:shadow-[inset_0_0_0_1px_var(--muted-foreground)]",
		]),
	);
	expect(screen.getByRole("button", { name: "Drafts" }).getAttribute("aria-pressed")).toBe("false");
});

it("segments and chips keep 8px between icon and word", () => {
	render(
		<>
			<Example />
			<ToggleGroup defaultValue={["all"]}>
				<ToggleGroupItem value="all">All</ToggleGroupItem>
			</ToggleGroup>
		</>,
	);
	expect(screen.getByRole("radio", { name: "Light" }).classList).toContain("gap-2");
	expect(screen.getByRole("button", { name: "All" }).classList).toContain("gap-2");
});

it("stands in one column in a group field with little room for large text", () => {
	render(
		<FormField id="mode" label="Mode" group>
			{(control) => (
				<SegmentedControl {...control} value="light" onValueChange={vi.fn()} options={OPTIONS} />
			)}
		</FormField>,
	);
	const track = screen.getByRole("radiogroup", { name: "Mode" });
	expect(track.closest('[data-slot="form-field"]')?.classList).toContain("@container/field");
	expect(track.className.split(/\s+/)).toEqual(
		expect.arrayContaining([
			"@max-[15rem]/field:grid-flow-row",
			"@max-[15rem]/field:h-auto",
			"@max-[15rem]/field:auto-rows-(--control-height)",
		]),
	);
});

it("cannot be left without a name", () => {
	const props = { value: "light", onValueChange: vi.fn(), options: OPTIONS } as const;
	// @ts-expect-error `aria-label` or `aria-labelledby` is required.
	render(<SegmentedControl<Mode> {...props} />);
});
