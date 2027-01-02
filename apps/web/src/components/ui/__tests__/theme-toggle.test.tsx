import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ThemeToggle } from "../theme-toggle";

const setTheme = vi.hoisted(() => vi.fn());
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "dark", setTheme }) }));

afterEach(cleanup);

it("is named for the editor, not the page, and keeps the stored values", () => {
	render(<ThemeToggle />);
	expect(screen.getByRole("radiogroup", { name: "Editor theme" })).toBeTruthy();
	expect(screen.getAllByRole("radio").map((radio) => [radio.ariaLabel, radio.ariaChecked])).toEqual(
		[
			["Light", "false"],
			["Dark", "true"],
			["Match device", "false"],
		],
	);
	fireEvent.click(screen.getByRole("radio", { name: "Match device" }));
	fireEvent.click(screen.getByRole("radio", { name: "Light" }));
	expect(setTheme.mock.calls.map(([value]) => value)).toEqual(["system", "light"]);
});
