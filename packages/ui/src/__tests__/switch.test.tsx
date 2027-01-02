import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Switch } from "../components/switch";

afterEach(cleanup);

const classes = (element: Element | null | undefined) => element?.className.split(/\s+/) ?? [];

describe("Switch", () => {
	it("says whether it is on and changes with a click", () => {
		const onCheckedChange = vi.fn();
		render(<Switch aria-label="Accept messages" onCheckedChange={onCheckedChange} />);
		const control = screen.getByRole("switch", { name: "Accept messages" });
		expect(control.getAttribute("aria-checked")).toBe("false");
		fireEvent.click(control);
		expect(control.getAttribute("aria-checked")).toBe("true");
		expect(onCheckedChange.mock.calls[0]?.[0]).toBe(true);
	});

	it("is on with a primary edge and thumb on the accent fill, never a primary track", () => {
		render(<Switch aria-label="On" defaultChecked />);
		const track = screen.getByRole("switch");
		expect(classes(track)).toEqual(
			expect.arrayContaining([
				"data-checked:bg-accent",
				"data-checked:border-primary",
				"data-unchecked:bg-card",
				"data-unchecked:border-input-border",
			]),
		);
		expect(track.className).not.toMatch(/bg-primary|state-layer/);
		expect(classes(track.firstElementChild)).toEqual(
			expect.arrayContaining([
				"data-checked:bg-primary",
				"data-checked:text-primary-foreground",
				"data-unchecked:bg-input-border",
			]),
		);
		// The check is a second sign beside colour and position.
		expect(track.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
	});

	it("keeps its thumb visible in forced colours", () => {
		render(<Switch aria-label="Off" />);
		expect(classes(screen.getByRole("switch").firstElementChild)).toContain(
			"forced-colors:border-2",
		);
	});

	it("is taller to touch than to see", () => {
		render(<Switch aria-label="On" />);
		// 20px less the 2px borders, plus 14px each way: 44px. A mouse gets 32px.
		expect(classes(screen.getByRole("switch"))).toEqual(
			expect.arrayContaining([
				"h-5",
				"after:-inset-y-3.5",
				"after:-inset-x-1.5",
				"md:pointer-fine:after:-inset-y-2",
			]),
		);
	});

	it("does nothing while disabled, and does not fade", () => {
		const onCheckedChange = vi.fn();
		render(<Switch aria-label="Off" disabled onCheckedChange={onCheckedChange} />);
		const control = screen.getByRole("switch");
		fireEvent.click(control);
		expect(onCheckedChange).not.toHaveBeenCalled();
		expect(control.className).not.toContain("disabled:opacity");
	});
});
