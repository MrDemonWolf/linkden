import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipHint, TooltipProvider } from "../tooltip";

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const shown = () =>
	[...document.querySelectorAll('[data-slot="tooltip-content"]')].map((tip) => tip.textContent);

async function hover(element: Element) {
	fireEvent.pointerEnter(element, { pointerType: "mouse" });
	fireEvent.mouseEnter(element);
	fireEvent.mouseMove(element);
	await wait(0);
}
async function leave(element: Element, relatedTarget: Element) {
	fireEvent.pointerLeave(element, { pointerType: "mouse", relatedTarget });
	fireEvent.mouseLeave(element, { relatedTarget });
	await wait(0);
}

function setup() {
	render(
		<TooltipProvider>
			<TooltipHint content="Archive">
				<button type="button" aria-label="Archive" />
			</TooltipHint>
			<TooltipHint content="Delete">
				<button type="button" aria-label="Delete" />
			</TooltipHint>
		</TooltipProvider>,
	);
	return {
		archive: screen.getByRole("button", { name: "Archive" }),
		remove: screen.getByRole("button", { name: "Delete" }),
	};
}

describe("Tooltip", () => {
	it("waits 400ms, then its neighbours open at once", async () => {
		const { archive, remove } = setup();
		await hover(archive);
		await wait(399);
		expect(shown()).toEqual([]);
		await wait(1);
		expect(shown()).toEqual(["Archive"]);
		await leave(archive, remove);
		await hover(remove);
		await wait(1);
		expect(shown()).toContain("Delete");
	});

	it("stays open while the pointer is on it", async () => {
		const { archive } = setup();
		await hover(archive);
		await wait(400);
		const tip = document.querySelector('[data-slot="tooltip-content"]') as Element;
		await leave(archive, tip);
		await hover(tip);
		await wait(1000);
		expect(shown()).toEqual(["Archive"]);
		await leave(tip, document.body);
		fireEvent.mouseMove(document.body);
		await wait(1000);
		expect(shown()).toEqual([]);
	});

	it("is never wider than the window leaves it", async () => {
		const { archive } = setup();
		await hover(archive);
		await wait(400);
		expect(document.querySelector('[data-slot="tooltip-content"]')?.className).toContain(
			"max-w-[min(20rem,var(--available-width))]",
		);
	});

	it("opens on keyboard focus and closes with Escape", async () => {
		const { archive } = setup();
		fireEvent.keyDown(document.body, { key: "Tab" });
		act(() => archive.focus());
		await wait(400);
		expect(shown()).toEqual(["Archive"]);
		fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
		await wait(200);
		expect(shown()).toEqual([]);
		expect(document.activeElement).toBe(archive);
	});
});
