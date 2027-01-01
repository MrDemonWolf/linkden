import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "../dropdown-menu";

afterEach(cleanup);

function open() {
	render(
		<DropdownMenu defaultOpen>
			<DropdownMenuTrigger>Actions</DropdownMenuTrigger>
			<DropdownMenuContent>
				<DropdownMenuGroup>
					<DropdownMenuItem>Edit</DropdownMenuItem>
					<DropdownMenuItem disabled>Move</DropdownMenuItem>
					<DropdownMenuCheckboxItem checked>Pinned</DropdownMenuCheckboxItem>
				</DropdownMenuGroup>
				<DropdownMenuRadioGroup value="new">
					<DropdownMenuRadioItem value="new">Newest first</DropdownMenuRadioItem>
				</DropdownMenuRadioGroup>
				<DropdownMenuSub>
					<DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
				</DropdownMenuSub>
				<DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>,
	);
	return [...screen.getByRole("menu").querySelectorAll<HTMLElement>('[role^="menuitem"]')];
}
const classes = (element: HTMLElement) => element.className.split(/\s+/);

describe("DropdownMenu items", () => {
	it("are 44px for touch and 36px for a mouse, for every type", () => {
		const items = open();
		expect(items).toHaveLength(6);
		for (const item of items) {
			expect(classes(item), item.textContent ?? "").toEqual(
				expect.arrayContaining(["min-h-11", "md:pointer-fine:min-h-9", "focus-ring-inset"]),
			);
		}
	});

	it("have one text color each when highlighted, so a destructive one stays red", () => {
		const highlighted = /data-highlighted:(bg|text)-/;
		for (const item of open()) {
			const look = classes(item).filter((name) => highlighted.test(name));
			if (item.textContent === "Delete") {
				expect(classes(item)).toContain("text-destructive");
				expect(look).toEqual(["not-data-disabled:data-highlighted:bg-destructive-subtle"]);
				// In dark that fill is as dark as the menu: the edge is what shows the row.
				expect(classes(item)).toContain(
					"dark:not-data-disabled:data-highlighted:shadow-[inset_0_0_0_1px_var(--destructive-border)]",
				);
			} else {
				expect(look).toEqual([
					"not-data-disabled:data-highlighted:bg-accent",
					"not-data-disabled:data-highlighted:text-accent-foreground",
				]);
				expect(classes(item)).toContain(
					"dark:not-data-disabled:data-highlighted:shadow-[inset_0_0_0_1px_var(--info-border)]",
				);
			}
		}
	});

	it("are muted at full opacity when disabled", () => {
		const move = open().find((item) => item.textContent === "Move") as HTMLElement;
		expect(move.getAttribute("aria-disabled")).toBe("true");
		expect(classes(move)).toContain("data-disabled:text-muted-foreground");
		expect(move.className).not.toContain("opacity");
	});

	it("show a check at the end for the chosen one, and no fill", () => {
		const items = open();
		for (const name of ["Pinned", "Newest first"]) {
			const item = items.find((candidate) => candidate.textContent === name) as HTMLElement;
			expect(item.getAttribute("aria-checked")).toBe("true");
			expect(classes(item.querySelector("[data-slot$=indicator]") as HTMLElement)).toContain(
				"end-2.5",
			);
			expect(item.querySelector("svg")).not.toBeNull();
			expect(item.className).not.toMatch(/data-checked:bg/);
		}
	});

	it("is never wider or taller than the window leaves it", () => {
		open();
		const menu = screen.getByRole("menu");
		expect(classes(menu)).toEqual(
			expect.arrayContaining([
				"max-h-(--available-height)",
				"max-w-(--available-width)",
				// A minimum beats a maximum, so it has the same limit.
				"min-w-[min(8rem,var(--available-width))]",
			]),
		);
		expect(menu.innerHTML).not.toContain("whitespace-nowrap");
	});

	it("move with the arrow keys", async () => {
		const [edit] = open();
		const menu = screen.getByRole("menu");
		fireEvent.keyDown(menu, { key: "ArrowDown" });
		await expect.poll(() => document.activeElement).toBe(edit);
		expect(edit?.hasAttribute("data-highlighted")).toBe(true);
	});

	it("Escape closes one level at a time and gives focus back", async () => {
		render(
			<DropdownMenu>
				<DropdownMenuTrigger>Actions</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>Edit</DropdownMenuItem>
					<DropdownMenuSub>
						<DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
						<DropdownMenuSubContent>
							<DropdownMenuItem>Copy</DropdownMenuItem>
						</DropdownMenuSubContent>
					</DropdownMenuSub>
				</DropdownMenuContent>
			</DropdownMenu>,
		);
		const trigger = screen.getByRole("button", { name: "Actions" });
		act(() => trigger.focus());
		const press = async (key: string, focused: string) => {
			fireEvent.keyDown(document.activeElement as Element, { key });
			await expect.poll(() => document.activeElement?.textContent).toBe(focused);
		};
		const menus = () => document.querySelectorAll('[role="menu"]').length;
		await press("ArrowDown", "Edit");
		await press("ArrowDown", "More");
		await press("ArrowRight", "Copy");
		expect(document.querySelector('[data-slot="dropdown-menu-sub-content"]')?.classList).toContain(
			"min-w-24",
		);
		await press("Escape", "More");
		await expect.poll(menus).toBe(1);
		await press("Escape", "Actions");
		expect(document.activeElement).toBe(trigger);
		await expect.poll(menus).toBe(0);
	});
});
