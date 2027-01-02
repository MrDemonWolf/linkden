import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ColorField } from "./color-field";

afterEach(cleanup);

const ERROR = "Enter a color code, like #0FACED, or pick a color with the square.";
const LIGHT = { hex: "#FFFFFF", label: "your light background" };
const DARK = { hex: "#000000", label: "your dark background" };

type Props = Partial<Parameters<typeof ColorField>[0]>;
function Field({ value: initial = "", ...props }: Props) {
	const [value, setValue] = useState(initial);
	return <ColorField id="primary" label="Primary" {...props} value={value} onChange={setValue} />;
}
const hex = () => screen.getByRole("textbox", { name: "Primary" }) as HTMLInputElement;
const swatch = () => screen.getByLabelText("Primary color picker") as HTMLInputElement;
const description = () =>
	(hex().getAttribute("aria-describedby") ?? "")
		.split(" ")
		.map((id) => document.getElementById(id)?.textContent);

it("drops its error when the value is replaced from outside", async () => {
	const props = { id: "primary", label: "Primary", onChange: () => {} };
	const { rerender } = render(<ColorField {...props} value="blue" />);
	const input = screen.getByRole("textbox", { name: "Primary" });
	expect(input.getAttribute("aria-invalid")).toBeNull();
	fireEvent.blur(input);
	expect(input.getAttribute("aria-invalid")).toBe("true");
	expect(await screen.findByText(ERROR)).toBeTruthy();

	rerender(<ColorField {...props} value="#0FACED" />);
	expect(input.getAttribute("aria-invalid")).toBeNull();
	expect(screen.queryByText(ERROR)).toBeNull();
});

describe("the value", () => {
	it("goes on a line of its own when large text leaves it no room", () => {
		render(<Field value="#112233" />);
		// jsdom has no layout: these classes are the rule, measured in a browser.
		const group = hex().closest("[data-slot=input-group]");
		expect(group?.closest(".\\@container\\/color-field")).toBeTruthy();
		expect(group?.classList).toContain("@max-[12rem]/color-field:flex-wrap");
		expect(hex().classList).toContain("@max-[12rem]/color-field:basis-full");
		expect(hex().classList).toContain("@max-[12rem]/color-field:order-last");
	});

	it.each([
		["abc", "#AABBCC"],
		["#abc", "#AABBCC"],
		["aabbcc", "#AABBCC"],
		["blue", "blue"],
		["", ""],
	])("turns %j into %j when the field is left", (typed, expected) => {
		const onBlur = vi.fn();
		render(<Field onBlur={onBlur} />);
		fireEvent.change(hex(), { target: { value: typed } });
		expect(hex().value).toBe(typed);
		fireEvent.blur(hex());
		expect(hex().value).toBe(expected);
		expect(onBlur).toHaveBeenCalledOnce();
	});

	it("shows the theme's color while empty, and Reset goes back to it", () => {
		render(<Field value="#112233" presetValue="#0FACED" />);
		expect(swatch().value).toBe("#112233");
		fireEvent.click(screen.getByRole("button", { name: "Reset Primary to the theme color" }));
		expect(hex().value).toBe("");
		expect(document.activeElement).toBe(hex());
		expect(swatch().value).toBe("#0faced");
		expect(screen.queryByRole("button")).toBeNull();
	});

	it("shows an empty square when no color is known", () => {
		const EMPTY = "[&::-webkit-color-swatch]:bg-transparent!";
		const { unmount } = render(<Field value="" />);
		expect(swatch().classList).toContain(EMPTY);
		// Firefox paints the color as a picture.
		expect(swatch().classList).toContain("[&::-moz-color-swatch]:bg-none!");
		fireEvent.change(hex(), { target: { value: "#112233" } });
		expect(swatch().classList).not.toContain(EMPTY);
		unmount();
		render(<Field value="" presetValue="#0FACED" />);
		expect(swatch().classList).not.toContain(EMPTY);
	});

	it("names the pass default where that is what an empty field stands for", () => {
		const { unmount } = render(<Field />);
		expect(hex().placeholder).toBe("Theme color");
		unmount();
		render(<Field value="#112233" presetName="pass default" />);
		fireEvent.click(screen.getByRole("button", { name: "Reset Primary to the pass default" }));
		expect(hex().placeholder).toBe("Pass default");
	});

	it("takes a color from the picker", () => {
		render(<Field />);
		fireEvent.change(swatch(), { target: { value: "#a1b2c3" } });
		expect(hex().value).toBe("#A1B2C3");
	});
});

describe("the field", () => {
	it("doesn't say color twice in the name of the swatch", () => {
		render(<Field label="Text color" />);
		expect(screen.getByLabelText("Text color picker")).toBeTruthy();
	});

	it("ties hint, error and contrast lines to the hex input, and leaves the error to the form", () => {
		const { rerender } = render(<Field value="blue" hint="Used for links" onBlur={vi.fn()} />);
		fireEvent.blur(hex());
		expect(hex().getAttribute("aria-invalid")).toBeNull();
		rerender(<Field value="blue" hint="Used for links" error={ERROR} onBlur={vi.fn()} />);
		expect(hex().getAttribute("aria-invalid")).toBe("true");
		expect(description()).toEqual(["Used for links", ERROR]);
		fireEvent.change(hex(), { target: { value: "#777777" } });
		rerender(<Field hint="Used for links" onBlur={vi.fn()} contrastChecks={[LIGHT]} />);
		expect(description()).toEqual([
			"Used for links",
			"Hard to read on your light background (4.4:1, needs 4.5:1).",
		]);
	});
});

describe("contrast help", () => {
	it("says nothing about an empty field or a value that is not a color", () => {
		render(<Field contrastChecks={[LIGHT, DARK]} />);
		expect(screen.queryByText(/to read on/)).toBeNull();
		fireEvent.change(hex(), { target: { value: "blue" } });
		expect(screen.queryByText(/to read on/)).toBeNull();
	});

	it("has one line for each check, and one for both when both pass", () => {
		const { unmount } = render(<Field value="#000000" contrastChecks={[LIGHT, DARK]} />);
		expect(description()).toEqual([
			"Easy to read on your light background.",
			"Hard to read on your dark background (1.0:1, needs 4.5:1).",
		]);
		unmount();
		render(<Field value="#757575" contrastChecks={[LIGHT, DARK]} />);
		expect(description()).toEqual(["Easy to read on your light and dark backgrounds."]);
	});

	it.each([
		["black", "#FFFFFF", "#000000"],
		["white", "#112233", "#FFFFFF"],
	])("offers %s when it passes, sets it and focuses the field", (name, background, expected) => {
		render(
			<Field
				value={background}
				contrastChecks={[{ hex: background, label: "the pass background" }]}
			/>,
		);
		const fix = screen.getByRole("button", { name: `Use ${name} for Primary` });
		expect(fix.textContent).toBe(`Use ${name}`);
		fireEvent.click(fix);
		expect(hex().value).toBe(expected);
		expect(document.activeElement).toBe(hex());
		expect(screen.getByText("Easy to read on the pass background.")).toBeTruthy();
	});

	it("for a fill asks 3:1, says what the page does and offers no button", () => {
		const themeChecks = [
			{ hex: "#F6F6F7", label: "your light background" },
			{ hex: "#101012", label: "your dark background" },
		];
		const page =
			"Buttons keep this color and get a thin edge. Text and small marks change so people can still read them. To make the buttons stand out, pick a lighter color.";
		render(<Field value="#777777" contrastFor="fill" contrastChecks={themeChecks} />);
		expect(description()).toEqual(["Easy to see on your light and dark backgrounds."]);
		expect(screen.queryByText(page)).toBeNull();

		fireEvent.change(hex(), { target: { value: "#0B5394" } });
		expect(description()).toEqual([
			"Easy to see on your light background.",
			"Hard to see on your dark background.",
			// The advice belongs to the field too, so a screen reader says it there.
			page,
		]);
		expect(screen.queryByRole("button", { name: /^Use/ })).toBeNull();
		// Help only: the field itself is not wrong.
		expect(hex().getAttribute("aria-invalid")).toBeNull();
	});

	it.each([
		["#FFEE00", "#AABBCC", "a darker"],
		["#808080", "#767676", "a lighter or darker"],
	])("names the way that can work for a fill of %s on %s", (value, background, way) => {
		render(
			<Field
				value={value}
				contrastFor="fill"
				contrastChecks={[{ hex: background, label: "your background" }]}
			/>,
		);
		expect(screen.getByText(/^Buttons keep this color/).textContent).toBe(
			`Buttons keep this color and get a thin edge. Text and small marks change so people can still read them. To make the buttons stand out, pick ${way} color.`,
		);
	});
});
