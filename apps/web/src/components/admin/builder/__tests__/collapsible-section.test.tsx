import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CollapsibleSection } from "../collapsible-section";

afterEach(cleanup);

const header = () => screen.getByRole("button", { name: /^Schedule/ });
const isOpen = () => header().getAttribute("aria-expanded") === "true";
const content = () => document.getElementById(header().getAttribute("aria-controls") ?? "");
const press = () => fireEvent.click(header());

it("keeps its own state, with closed content inert", () => {
	const onOpenChange = vi.fn();
	render(
		<CollapsibleSection label="Schedule" onOpenChange={onOpenChange}>
			<input defaultValue="typed" />
		</CollapsibleSection>,
	);
	expect(isOpen()).toBe(false);
	expect(content()?.hasAttribute("inert")).toBe(true);
	press();
	expect(isOpen()).toBe(true);
	expect(content()?.hasAttribute("inert")).toBe(false);
	expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(true);
});

it("leaves focus where it is while the mouse is down, so a field's error cannot move it away", () => {
	render(
		<CollapsibleSection label="Schedule">
			<input />
		</CollapsibleSection>,
	);
	// False: the press does not move focus.
	expect(fireEvent.mouseDown(header())).toBe(false);
	fireEvent.mouseUp(header());
	expect(document.activeElement).toBe(header());
});

it("has the summary inside its button", () => {
	render(
		<CollapsibleSection label="Schedule" summary="Starts Jan 5" defaultOpen>
			x
		</CollapsibleSection>,
	);
	expect(header().textContent).toBe("Schedule Starts Jan 5");
	expect(isOpen()).toBe(true);
});

it("mounts lazy content on the first opening and keeps it", () => {
	render(
		<CollapsibleSection label="Schedule" lazyMount>
			<input aria-label="Start" />
		</CollapsibleSection>,
	);
	const field = () => document.querySelector("input");
	expect(field()).toBeNull();
	press();
	expect(field()).toBeTruthy();
	press();
	expect(field()).toBeTruthy();
});

describe("a group that can hold an error", () => {
	it("opens on every failed save, also after the person closed it", () => {
		function Form() {
			const [open, setOpen] = useState(false);
			return (
				<>
					<CollapsibleSection label="Schedule" open={open} onOpenChange={setOpen}>
						x
					</CollapsibleSection>
					<button type="button" onClick={() => setOpen(true)}>
						Save
					</button>
				</>
			);
		}
		render(<Form />);
		const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
		save();
		expect(isOpen()).toBe(true);
		press();
		expect(isOpen()).toBe(false);
		save();
		expect(isOpen()).toBe(true);
	});

	it("does only what its parent says when controlled", () => {
		const onOpenChange = vi.fn();
		render(
			<CollapsibleSection label="Schedule" open={false} onOpenChange={onOpenChange}>
				x
			</CollapsibleSection>,
		);
		press();
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(true);
		expect(isOpen()).toBe(false);
	});
});

it("needs a handler with `open`", () => {
	const stuck = (
		// @ts-expect-error a header that could never open
		<CollapsibleSection label="Schedule" open={false}>
			x
		</CollapsibleSection>
	);
	expect(stuck).toBeTruthy();
});

it("takes flush", () => {
	render(
		<CollapsibleSection label="Schedule" defaultOpen lazyMount flush>
			inside
		</CollapsibleSection>,
	);
	expect(isOpen()).toBe(true);
	expect(screen.getByText("inside")).toBeTruthy();
	press();
	expect(isOpen()).toBe(false);
});
