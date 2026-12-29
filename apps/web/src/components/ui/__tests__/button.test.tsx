import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, buttonVariants } from "../button";

afterEach(cleanup);

describe("Button loading", () => {
	it("keeps focus, says it is busy and ignores presses", () => {
		const onClick = vi.fn();
		const { rerender } = render(
			<Button loading={false} loadingText="Saving…" onClick={onClick}>
				Save
			</Button>,
		);
		const button = screen.getByRole("button", { name: "Save" });
		expect(button.getAttribute("aria-busy")).toBeNull();
		button.focus();
		fireEvent.click(button);
		expect(onClick).toHaveBeenCalledTimes(1);

		rerender(
			<Button loading loadingText="Saving…" onClick={onClick}>
				Save
			</Button>,
		);
		expect(document.activeElement).toBe(button);
		expect(button.getAttribute("aria-busy")).toBe("true");
		expect(button.getAttribute("aria-disabled")).toBe("true");
		// The native attribute would drop focus to the page.
		expect(button.hasAttribute("disabled")).toBe(false);
		expect(screen.getByRole("button", { name: "Saving…" })).toBe(button);
		onClick.mockClear();
		fireEvent.click(button);
		fireEvent.keyDown(button, { key: "Enter" });
		fireEvent.keyDown(button, { key: " " });
		fireEvent.keyUp(button, { key: " " });
		expect(onClick).toHaveBeenCalledTimes(0);
	});

	it("does not submit its form again", () => {
		const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
		render(
			<form onSubmit={onSubmit}>
				<Button type="submit" loading>
					Send
				</Button>
			</form>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Send" }));
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it("keeps its width: both labels are laid out, one of them hidden", () => {
		const { container, rerender } = render(
			<Button loading={false} loadingText="Saving changes…">
				Save
			</Button>,
		);
		const before = container.textContent;
		rerender(
			<Button loading loadingText="Saving changes…">
				Save
			</Button>,
		);
		expect(container.textContent).toBe(before);
		expect(container.querySelectorAll("[aria-hidden=true].invisible")).toHaveLength(1);
	});

	it("adds nothing to a button that never loads", () => {
		render(<Button>Add</Button>);
		expect(screen.getByRole("button", { name: "Add" }).innerHTML).toBe("Add");
	});
});

describe("Button disabled", () => {
	it("is off for people and for assistive tech", () => {
		const onClick = vi.fn();
		render(
			<Button disabled onClick={onClick}>
				Save
			</Button>,
		);
		const button = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
		expect(button.disabled).toBe(true);
		fireEvent.click(button);
		expect(onClick).not.toHaveBeenCalled();
	});
});

it("takes its height from the size tokens, so touch and the public page set their own", () => {
	expect(buttonVariants({ size: "default" })).toContain("h-(--control-height)");
	expect(buttonVariants({ size: "sm" })).toContain("h-(--control-height-compact)");
	expect(buttonVariants({ size: "lg" })).toContain("h-(--control-height-large)");
	expect(buttonVariants({ size: "xs" })).toBe(buttonVariants({ size: "sm" }));
});

describe("Button looks", () => {
	it("a link is the accent-foreground color, underlined harder when pressed", () => {
		const link = buttonVariants({ variant: "link" }).split(" ");
		expect(link).toContain("text-accent-foreground");
		expect(link.filter((name) => /(^|:)text-primary$/.test(name))).toEqual([]);
		expect(link.join(" ")).toMatch(/active:[\w:-]*text-foreground/);
		expect(link.join(" ")).toMatch(/active:[\w:-]*decoration-2/);
	});

	it("a compact button has the same icon and gap as the default one", () => {
		for (const size of ["default", "sm", "xs"] as const) {
			const look = buttonVariants({ size });
			expect(look.split(" "), size).toContain("gap-2");
			expect(look, size).not.toContain("size-3.5");
		}
	});

	it("disabled links and ghosts stay clear, with muted text", () => {
		for (const variant of ["link", "ghost"] as const) {
			render(
				<Button variant={variant} disabled>
					{variant}
				</Button>,
			);
			const look = screen.getByRole("button", { name: variant }).className.split(" ");
			expect(look).toEqual(
				expect.arrayContaining([
					"disabled:bg-transparent",
					"disabled:border-transparent",
					"disabled:text-muted-foreground",
					"aria-disabled:not-aria-busy:bg-transparent",
				]),
			);
			expect(look).not.toContain("disabled:bg-muted");
			expect(look).not.toContain("disabled:border-border");
		}
	});
});

describe("a mouse press on a submit button", () => {
	it("leaves the field on release, so its error can't move the button before", () => {
		const onBlur = vi.fn();
		render(
			<>
				<input aria-label="Email" onBlur={onBlur} />
				<Button type="submit">Sign in</Button>
				<Button>Cancel</Button>
			</>,
		);
		const button = screen.getByRole("button", { name: "Sign in" });
		screen.getByLabelText("Email").focus();
		// False: the press does not move focus.
		expect(fireEvent.mouseDown(button)).toBe(false);
		expect(onBlur).not.toHaveBeenCalled();
		fireEvent.mouseUp(button);
		expect(onBlur).toHaveBeenCalledOnce();
		expect(document.activeElement).toBe(button);
		expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Cancel" }))).toBe(true);
	});

	it("keeps the field when the press began or ended somewhere else", () => {
		const onBlur = vi.fn();
		render(
			<>
				<input aria-label="Email" onBlur={onBlur} />
				<Button type="submit">Sign in</Button>
			</>,
		);
		const field = screen.getByLabelText("Email");
		const button = screen.getByRole("button", { name: "Sign in" });
		field.focus();
		// A text selection let go over the button.
		fireEvent.mouseDown(field);
		fireEvent.mouseUp(button);
		// A press that slides off the button.
		fireEvent.mouseDown(button);
		fireEvent.mouseUp(document.body);
		// The right button.
		fireEvent.mouseDown(button, { button: 2 });
		fireEvent.mouseUp(button, { button: 2 });
		// A press whose release never came, then a new selection.
		fireEvent.mouseDown(button);
		fireEvent.mouseDown(field);
		fireEvent.mouseUp(button);
		expect(onBlur).not.toHaveBeenCalled();
		expect(document.activeElement).toBe(field);
	});
});
