import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChoiceGroup, ChoiceTile } from "../choice-group";

afterEach(cleanup);

type Layout = "split" | "stacked" | "wide";

function Example({ onChange }: { onChange?: (value: Layout) => void }) {
	const [value, setValue] = useState<Layout>("split");
	return (
		<ChoiceGroup<Layout>
			aria-label="Page layout"
			value={value}
			onValueChange={(next) => {
				setValue(next);
				onChange?.(next);
			}}
		>
			<ChoiceTile
				value="split"
				title="Split"
				description="Profile on the left"
				media={<img src="data:," alt="Two columns" />}
			/>
			<ChoiceTile value="stacked" title="Stacked" />
			<ChoiceTile value="wide" title="Wide" disabled />
		</ChoiceGroup>
	);
}

describe("ChoiceGroup", () => {
	it("is a named radio group whose tiles are named by their title only", () => {
		render(<Example />);
		expect(screen.getByRole("radiogroup", { name: "Page layout" })).toBeTruthy();
		const split = screen.getByRole("radio", { name: "Split" });
		expect(split.getAttribute("aria-checked")).toBe("true");
		const description = document.getElementById(split.getAttribute("aria-describedby") ?? "");
		expect(description?.textContent).toBe("Profile on the left");
		// The picture is decorative.
		expect(screen.queryByRole("img")).toBeNull();
	});

	it("keeps the page still under the keys of the choice while it is locked", () => {
		const group = (disabled: boolean) => (
			<ChoiceGroup aria-label="Layout" value="split" onValueChange={() => {}} disabled={disabled}>
				<ChoiceTile value="split" title="Split" />
			</ChoiceGroup>
		);
		const { rerender } = render(group(true));
		// False once the browser's own answer to the key, a scroll, is stopped.
		const press = (key: string) => fireEvent.keyDown(screen.getByRole("radio"), { key });
		for (const key of ["ArrowDown", "ArrowUp", " "]) expect(press(key)).toBe(false);
		expect(press("Tab")).toBe(true);
		expect(press("PageDown")).toBe(true);
		rerender(group(false));
		expect(press("PageDown")).toBe(true);
	});

	it("moves with the arrow keys and skips a disabled tile", async () => {
		const onChange = vi.fn();
		render(<Example onChange={onChange} />);
		const split = screen.getByRole("radio", { name: "Split" });
		const stacked = screen.getByRole("radio", { name: "Stacked" });
		act(() => split.focus());
		await act(async () => {
			fireEvent.keyDown(split, { key: "ArrowDown" });
		});
		expect(document.activeElement).toBe(stacked);
		expect(stacked.getAttribute("aria-checked")).toBe("true");
		expect(split.getAttribute("aria-checked")).toBe("false");
		await act(async () => {
			fireEvent.keyDown(stacked, { key: "ArrowDown" });
		});
		expect(split.getAttribute("aria-checked")).toBe("true");
		expect(onChange.mock.calls.map(([value]) => value)).toEqual(["stacked", "split"]);
	});

	it("shows the check on the chosen tile only", () => {
		render(<Example />);
		fireEvent.click(screen.getByRole("radio", { name: "Stacked" }));
		expect(screen.getByRole("radio", { name: "Stacked" }).querySelector("svg")).not.toBeNull();
		expect(screen.getByRole("radio", { name: "Split" }).querySelector("svg")).toBeNull();
	});
});

it("a group under 15rem shows one column, with the check above the words", () => {
	const narrow = "@max-[15rem]/choices:";
	for (const columns of [2, 3, 4] as const) {
		const { unmount } = render(
			<ChoiceGroup aria-label="Layout" columns={columns} value="split" onValueChange={vi.fn()}>
				<ChoiceTile value="split" title="Split" />
				<ChoiceTile value="wide" title="Wide" media={<span />} />
			</ChoiceGroup>,
		);
		expect(screen.getByRole("radiogroup").classList).toContain(`${narrow}grid-cols-1`);
		const words = (title: string) => screen.getByText(title).parentElement?.className.split(/\s+/);
		expect(words("Split")).toEqual(
			expect.arrayContaining(["pe-7", `${narrow}pe-0`, `${narrow}pt-6`]),
		);
		// On a picture the check lies on the picture.
		expect(words("Wide")).not.toContain(`${narrow}pt-6`);
		unmount();
	}
});

describe("ChoiceGroup as a field", () => {
	const tiles = (
		<>
			<ChoiceTile value="split" title="Split" media={<span>Left and right</span>} />
			<ChoiceTile value="stacked" title="Stacked" />
			<ChoiceTile value="wide" title="Wide" disabled />
		</>
	);
	const classes = (name: string) => screen.getByRole("radio", { name }).className.split(/\s+/);

	it("takes a field's props, and still takes the older name", () => {
		const { rerender } = render(
			<ChoiceGroup
				id="layout"
				aria-label="Layout"
				aria-describedby="layout-hint"
				value="split"
				onValueChange={vi.fn()}
			>
				{tiles}
			</ChoiceGroup>,
		);
		const group = screen.getByRole("radiogroup", { name: "Layout" });
		expect(group.id).toBe("layout");
		expect(group.getAttribute("aria-describedby")).toBe("layout-hint");
		rerender(
			<>
				<h3 id="heading">Page layout</h3>
				<ChoiceGroup aria-labelledby="heading" value="split" onValueChange={vi.fn()}>
					{tiles}
				</ChoiceGroup>
			</>,
		);
		expect(screen.getByRole("radiogroup", { name: "Page layout" })).toBeTruthy();
	});

	it("needs a name", () => {
		const props = { value: "split", onValueChange: vi.fn(), children: tiles };
		// @ts-expect-error a group needs a name
		const nameless = <ChoiceGroup {...props} />;
		expect(nameless).toBeTruthy();
	});

	it("a picture adds nothing to the name", () => {
		render(
			<ChoiceGroup aria-label="Layout" value="split" onValueChange={vi.fn()}>
				{tiles}
			</ChoiceGroup>,
		);
		expect(screen.getByRole("radio", { name: "Split" })).toBeTruthy();
	});

	it("marks the choice with the accent-foreground edge", () => {
		render(
			<ChoiceGroup aria-label="Layout" value="split" onValueChange={vi.fn()}>
				{tiles}
			</ChoiceGroup>,
		);
		expect(classes("Split")).toEqual(
			expect.arrayContaining([
				"border-input-border",
				"data-checked:not-data-disabled:border-accent-foreground",
				"data-checked:not-data-disabled:bg-accent",
			]),
		);
		expect(classes("Split").join(" ")).not.toContain("border-primary");
	});

	it("an error turns the edge of every enabled tile, and keeps the fill and check", () => {
		render(
			<ChoiceGroup aria-label="Layout" aria-invalid value="split" onValueChange={vi.fn()}>
				{tiles}
			</ChoiceGroup>,
		);
		expect(screen.getByRole("radiogroup").getAttribute("aria-invalid")).toBe("true");
		for (const name of ["Split", "Stacked"]) {
			expect(classes(name)).toContain("not-data-disabled:border-destructive");
			expect(classes(name).join(" ")).not.toMatch(/shadow-\[inset/);
		}
		expect(classes("Split")).toContain("data-checked:not-data-disabled:bg-accent");
		expect(screen.getByRole("radio", { name: "Split" }).querySelector("svg")).not.toBeNull();
	});
});
