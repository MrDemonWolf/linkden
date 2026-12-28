import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Checkbox } from "../components/checkbox";

afterEach(cleanup);

describe("Checkbox", () => {
	it("reports a partly selected list as mixed, with a bar instead of a check", () => {
		const { container, rerender } = render(
			<Checkbox aria-label="Select all" checked={false} indeterminate />,
		);
		const box = screen.getByRole("checkbox", { name: "Select all" });
		expect(box.getAttribute("aria-checked")).toBe("mixed");
		const bar = container.querySelector("path")?.getAttribute("d");
		rerender(<Checkbox aria-label="Select all" checked onCheckedChange={vi.fn()} />);
		expect(box.getAttribute("aria-checked")).toBe("true");
		expect(container.querySelector("path")?.getAttribute("d")).not.toBe(bar);
	});

	it("is named by a label around it, and the label toggles it", () => {
		const onCheckedChange = vi.fn();
		render(
			<label htmlFor="trust">
				<Checkbox id="trust" onCheckedChange={onCheckedChange} />
				Trust this device
			</label>,
		);
		const box = screen.getByRole("checkbox", { name: "Trust this device" });
		expect(box.getAttribute("aria-checked")).toBe("false");
		fireEvent.click(screen.getByText("Trust this device"));
		expect(box.getAttribute("aria-checked")).toBe("true");
		expect(onCheckedChange).toHaveBeenCalledTimes(1);
	});

	it("the older label prop names and toggles the box", () => {
		const onCheckedChange = vi.fn();
		render(<Checkbox label="Remember me" onCheckedChange={onCheckedChange} />);
		expect(screen.getByRole("checkbox", { name: "Remember me" })).toBeTruthy();
		const label = screen.getByText("Remember me");
		fireEvent.click(label);
		expect(onCheckedChange).toHaveBeenCalledTimes(1);
		expect(label.className.split(/\s+/)).toEqual(
			expect.arrayContaining(["leading-none", "text-foreground"]),
		);
		expect(label.className).not.toContain("text-muted-foreground");
	});

	it("does nothing while disabled", () => {
		const onCheckedChange = vi.fn();
		render(<Checkbox aria-label="Select" disabled onCheckedChange={onCheckedChange} />);
		fireEvent.click(screen.getByRole("checkbox", { name: "Select" }));
		expect(onCheckedChange).not.toHaveBeenCalled();
	});
});
