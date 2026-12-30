import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BottomSheet } from "../bottom-sheet";

afterEach(cleanup);

function Example({ busy }: { busy?: boolean }) {
	const [open, setOpen] = useState(false);
	const first = useRef<HTMLInputElement>(null);
	const back = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open
			</button>
			<button type="button" ref={back}>
				List
			</button>
			<BottomSheet
				open={open}
				onOpenChange={setOpen}
				title="Edit block"
				busy={busy}
				initialFocus={first}
				finalFocus={back}
			>
				<input aria-label="Title" ref={first} />
			</BottomSheet>
		</>
	);
}

describe("BottomSheet", () => {
	it("puts focus where it is told, on the way in and on the way out", async () => {
		render(<Example />);
		fireEvent.click(screen.getByRole("button", { name: "Open" }));
		const title = await screen.findByRole("textbox", { name: "Title" });
		await expect.poll(() => document.activeElement).toBe(title);
		fireEvent.click(screen.getByRole("button", { name: "Close" }));
		await expect.poll(() => document.activeElement?.textContent).toBe("List");
	});

	it("says that Escape closed it", () => {
		const onOpenChange = vi.fn();
		render(
			<BottomSheet open onOpenChange={onOpenChange} title="Edit block">
				Body
			</BottomSheet>,
		);
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(onOpenChange).toHaveBeenCalledWith(false, "escape-key");
	});

	it("needs a title or an ariaLabel", () => {
		// @ts-expect-error a dialog needs a name
		const nameless = <BottomSheet open onOpenChange={vi.fn()} children="Body" />;
		expect(nameless).toBeTruthy();
	});

	it("is named by ariaLabel when the caller draws the header", () => {
		render(
			<BottomSheet open onOpenChange={vi.fn()} ariaLabel="Preview">
				Body
			</BottomSheet>,
		);
		expect(screen.getByRole("dialog", { name: "Preview" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
	});

	it("scrolls as a whole when the header leaves no room", () => {
		render(
			<BottomSheet open onOpenChange={vi.fn()} title="Edit block">
				Body
			</BottomSheet>,
		);
		const sheet = screen.getByRole("dialog", { name: "Edit block" });
		expect(sheet.classList.contains("overflow-y-auto")).toBe(true);
		expect(sheet.classList.contains("overflow-hidden")).toBe(false);
		expect(sheet.lastElementChild?.classList.contains("min-h-24")).toBe(true);
		expect(sheet.lastElementChild?.classList.contains("min-h-0")).toBe(false);
		// Holds sr-only text, which would otherwise make the panel scroll to a blank area.
		expect(sheet.lastElementChild?.classList.contains("relative")).toBe(true);
	});

	it("follows the on-screen keyboard and stays 8px under the top", () => {
		render(
			<BottomSheet open onOpenChange={vi.fn()} title="Edit block">
				Body
			</BottomSheet>,
		);
		const classes = screen.getByRole("dialog", { name: "Edit block" }).className.split(/\s+/);
		expect(classes).toContain("in-data-keyboard:bottom-(--keyboard-inset,0px)");
		expect(classes).toContain(
			"in-data-keyboard:max-h-[calc(100dvh-var(--keyboard-inset,0px)-8px)]",
		);
	});
});
