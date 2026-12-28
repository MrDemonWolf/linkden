import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SwitchRow } from "../switch-row";

afterEach(cleanup);

it("toggles from its label and announces its helper text", () => {
	const onCheckedChange = vi.fn();
	render(
		<SwitchRow
			label="Footer branding"
			description="Shown on your page"
			checked={false}
			onCheckedChange={onCheckedChange}
		/>,
	);
	const toggle = screen.getByRole("switch", { name: "Footer branding" });
	const hint = document.getElementById(toggle.getAttribute("aria-describedby") ?? "");
	expect(hint?.textContent).toBe("Shown on your page");
	fireEvent.click(screen.getByText("Footer branding"));
	expect(onCheckedChange.mock.calls[0]?.[0]).toBe(true);
});

it("needs a handler unless it is always disabled", () => {
	render(<SwitchRow label="Essential" checked disabled />);
	expect(screen.getByRole("switch", { name: "Essential" })).toBeTruthy();
	// @ts-expect-error an enabled switch that does nothing
	const dead = <SwitchRow label="Dead" checked />;
	expect(dead).toBeTruthy();
});
