import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemePicker } from "../theme-picker";

vi.mock("../captures", () => ({
	themeCaptures: ["Classic", "Ocean", "Forest"].map((name) => ({
		name,
		primary: ["#111111", "#eeeeee"],
		page: {
			light: { src: `/${name}-light.webp`, width: 10, height: 20 },
			dark: { src: `/${name}-dark.webp`, width: 10, height: 20 },
		},
	})),
}));

/** Pictures that were asked for and wait until the test loads or fails them. */
let waiting: { src: string; onload: () => void; onerror: (reason: unknown) => void }[];
const settle = (name: string, how: "onload" | "onerror") =>
	act(async () => {
		const asked = waiting.filter(({ src }) => src.includes(name));
		waiting = waiting.filter(({ src }) => !src.includes(name));
		expect(asked.length).toBeGreaterThan(0);
		for (const picture of asked) picture[how](undefined);
	});
const shown = () => screen.queryAllByRole("img").map((image) => image.getAttribute("alt"));
const chip = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });
const both = (name: string) =>
	["light", "dark"].map((palette) => expect.stringContaining(`${name} theme, ${palette} palette`));

beforeEach(() => {
	waiting = [];
	vi.stubGlobal(
		"Image",
		class {
			src = "";
			constructor() {
				waiting.push(this as never);
			}
		},
	);
	render(<ThemePicker />);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("theme picker", () => {
	it("selects the theme at once and changes both doorways together", async () => {
		fireEvent.click(chip("Ocean"));
		expect(chip("Ocean").checked).toBe(true);
		expect(shown()).toEqual(both("Classic"));
		await settle("Ocean-light", "onload");
		expect(shown()).toEqual(both("Classic"));
		await settle("Ocean-dark", "onload");
		expect(shown()).toEqual(both("Ocean"));
	});

	it("names the colors of each doorway", () => {
		const captions = [...document.querySelectorAll("figcaption")].map((one) => one.textContent);
		expect(captions).toEqual(["Light colors", "Dark colors"]);
	});

	it.each(["light", "dark"])(
		"offers Try again when the first %s picture is broken",
		async (side) => {
			fireEvent.error(screen.getByAltText(new RegExp(`Classic theme, ${side} palette`)));
			expect(shown()).toEqual([]);
			expect(screen.getByRole("status").textContent).toContain("Couldn't load this theme.");
			fireEvent.click(screen.getByRole("button", { name: "Try again" }));
			await settle("Classic", "onload");
			expect(shown()).toEqual(both("Classic"));
		},
	);

	it("leaves a broken old picture to the choice that is still loading", async () => {
		fireEvent.click(chip("Ocean"));
		fireEvent.error(screen.getByAltText(/Classic theme, light palette/));
		expect(screen.getByRole("status").textContent).toBe("");
		await settle("Ocean", "onload");
		expect(shown()).toEqual(both("Ocean"));
	});

	it("leaves the focus alone when the person has moved on", async () => {
		fireEvent.click(chip("Ocean"));
		await settle("Ocean", "onerror");
		const retry = screen.getByRole("button", { name: "Try again" });
		retry.focus();
		fireEvent.click(retry);
		chip("Forest").focus();
		await settle("Ocean", "onload");
		expect(document.activeElement).toBe(chip("Forest"));
	});

	it.each(["failed", "retrying"])(
		"drops the message of a %s theme when another is chosen",
		async (state) => {
			fireEvent.click(chip("Ocean"));
			await settle("Ocean", "onerror");
			if (state === "retrying") fireEvent.click(screen.getByRole("button", { name: "Try again" }));
			fireEvent.click(chip("Forest"));
			expect(screen.getByRole("status").textContent).toBe("");
			if (state === "retrying") await settle("Ocean", "onerror");
			expect(screen.getByRole("status").textContent).toBe("");
			await settle("Forest", "onerror");
			expect(screen.getByRole("button", { name: "Try again" }).getAttribute("aria-busy")).toBe(
				"false",
			);
		},
	);

	it("ignores a picture that arrives late for an earlier choice", async () => {
		fireEvent.click(chip("Ocean"));
		fireEvent.click(chip("Forest"));
		await settle("Forest", "onload");
		await settle("Ocean", "onload");
		expect(chip("Forest").checked).toBe(true);
		expect(shown()).toEqual(both("Forest"));
	});

	it("ignores a late failure of an earlier choice", async () => {
		fireEvent.click(chip("Ocean"));
		fireEvent.click(chip("Forest"));
		await settle("Forest", "onload");
		await settle("Ocean", "onerror");
		expect(shown()).toEqual(both("Forest"));
		expect(screen.getByRole("status").textContent).toBe("");
	});

	it("removes the old pictures after a failure, and loads both again", async () => {
		const line = screen.getByRole("status");
		expect(line.textContent).toBe("");
		fireEvent.click(chip("Ocean"));
		await settle("Ocean-light", "onload");
		await settle("Ocean-dark", "onerror");
		expect(shown()).toEqual([]);
		expect(screen.getByRole("status")).toBe(line);
		expect(line.textContent).toContain("Couldn't load this theme.");
		// Above the empty doorways, so it is in view after the tap.
		expect(line.nextElementSibling?.className).toBe("ld-picker-stage");

		const retry = screen.getByRole("button", { name: "Try again" });
		retry.focus();
		fireEvent.click(retry);
		expect(waiting.map(({ src }) => src)).toEqual(["/Ocean-light.webp", "/Ocean-dark.webp"]);
		await settle("Ocean", "onload");
		expect(shown()).toEqual(both("Ocean"));
		expect(line.textContent).toBe("");
		expect(document.activeElement).toBe(chip("Ocean"));
	});
});
