import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogTitle,
} from "../alert-dialog";
import { BottomSheet } from "../bottom-sheet";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "../dialog";
import { EmptyDescription } from "../empty";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import {
	Sheet,
	SheetBody,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetTitle,
	SheetTrigger,
} from "../sheet";
import { Toaster } from "../sonner";

afterEach(cleanup);

function popupClasses(className?: string) {
	render(
		<Dialog open>
			<DialogContent className={className}>
				<DialogTitle>Adjust image</DialogTitle>
			</DialogContent>
		</Dialog>,
	);
	return screen.getByRole("dialog").className.split(/\s+/);
}

describe("DialogContent width", () => {
	it("defaults to a phone gutter and max-w-md from sm up", () => {
		const classes = popupClasses();
		expect(classes).toContain("max-w-[calc(100%-32px)]");
		expect(classes).toContain("sm:max-w-md");
	});

	it("lets a caller widen the dialog with sm:max-w-* while keeping the phone gutter", () => {
		const classes = popupClasses("sm:max-w-3xl");
		expect(classes).toContain("sm:max-w-3xl");
		expect(classes).not.toContain("sm:max-w-md");
		expect(classes).toContain("max-w-[calc(100%-32px)]");
	});

	it("keeps the gutter in its own width, so no max-w-* reaches the sides of the window", () => {
		for (const className of [undefined, "sm:max-w-3xl", "max-w-3xl"]) {
			const classes = popupClasses(className);
			expect(classes).toContain("w-[calc(100%-32px)]");
			expect(classes).not.toContain("w-full");
			// minmax(0, 1fr): a wide child wraps instead of widening the column.
			expect(classes).toContain("grid-cols-1");
			cleanup();
		}
	});

	it("an alert dialog keeps the same gutter, and its buttons wrap", () => {
		for (const size of ["default", "sm"] as const) {
			render(
				<AlertDialog open>
					<AlertDialogContent size={size}>
						<AlertDialogTitle>Delete this?</AlertDialogTitle>
						<AlertDialogFooter>
							<AlertDialogCancel>Cancel</AlertDialogCancel>
						</AlertDialogFooter>
					</AlertDialogContent>
				</AlertDialog>,
			);
			const classes = screen.getByRole("alertdialog").className.split(/\s+/);
			expect(classes).toEqual(expect.arrayContaining(["w-[calc(100%-32px)]", "grid-cols-1"]));
			expect(classes).not.toContain("w-full");
			const cancel = screen.getByRole("button", { name: "Cancel" });
			expect(cancel.className.split(/\s+/)).toContain("max-w-full");
			expect(cancel.parentElement?.className.split(/\s+/)).toContain("sm:flex-wrap");
			cleanup();
		}
	});

	it("does not treat a bare max-w-* as a desktop width (the sm default still wins there)", () => {
		const classes = popupClasses("max-w-3xl");
		expect(classes).toContain("sm:max-w-md");
		expect(classes).not.toContain("max-w-[calc(100%-32px)]");
	});
});

describe("while a request runs", () => {
	it("a busy dialog ignores Escape and its close button", () => {
		const onOpenChange = vi.fn();
		const dialog = (busy: boolean) => (
			<Dialog open onOpenChange={onOpenChange} busy={busy}>
				<DialogContent>
					<DialogTitle>Adjust image</DialogTitle>
				</DialogContent>
			</Dialog>
		);
		const { rerender } = render(dialog(true));
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		const close = screen.getByRole("button", { name: "Close" }) as HTMLButtonElement;
		expect(close.disabled).toBe(true);
		fireEvent.click(close);
		expect(onOpenChange).not.toHaveBeenCalled();

		rerender(dialog(false));
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(onOpenChange).toHaveBeenCalledWith(false, expect.anything());
	});

	it("a busy alert dialog ignores Escape and Cancel", () => {
		const onOpenChange = vi.fn();
		render(
			<AlertDialog open onOpenChange={onOpenChange} busy>
				<AlertDialogContent>
					<AlertDialogTitle>Delete this?</AlertDialogTitle>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>,
		);
		fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onOpenChange).not.toHaveBeenCalled();
	});
});

it("a dialog's title is a heading", () => {
	popupClasses();
	expect(screen.getByRole("heading", { level: 2, name: "Adjust image" })).toBeTruthy();
});

it("caps a dialog at the viewport height and scrolls the rest", () => {
	const classes = popupClasses("sm:max-w-md");
	// useKeyboardInset measures the dialog in the next frame, so its new size must not animate.
	expect(classes).toContain("transition-none");
	expect(classes).toContain("max-h-[calc(100dvh-32px)]");
	expect(classes).toContain("in-data-keyboard:top-[calc((100dvh-var(--keyboard-inset,0px))/2)]");
	expect(classes).toContain("in-data-keyboard:max-h-[calc(100dvh-var(--keyboard-inset,0px)-32px)]");
	expect(classes).toContain("overflow-y-auto");
});

it("caps an alert dialog at the viewport height and scrolls the rest", () => {
	render(
		<AlertDialog open>
			<AlertDialogContent>
				<AlertDialogTitle>Restore this backup?</AlertDialogTitle>
			</AlertDialogContent>
		</AlertDialog>,
	);
	const classes = screen.getByRole("alertdialog").className.split(/\s+/);
	// useKeyboardInset measures the dialog in the next frame, so its new size must not animate.
	expect(classes).toContain("transition-none");
	expect(classes).toContain("max-h-[calc(100dvh-32px)]");
	expect(classes).toContain("in-data-keyboard:top-[calc((100dvh-var(--keyboard-inset,0px))/2)]");
	expect(classes).toContain("in-data-keyboard:max-h-[calc(100dvh-var(--keyboard-inset,0px)-32px)]");
	expect(classes).toContain("overflow-y-auto");
});

it("keeps the space around the text in px, and wraps footer labels on phones", () => {
	const kinds = {
		dialog: (
			<Dialog open>
				<DialogContent>
					<DialogTitle>Import from LinkStack</DialogTitle>
					<DialogFooter />
				</DialogContent>
			</Dialog>
		),
		"alert-dialog": (
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogTitle>Restore this backup?</AlertDialogTitle>
					<AlertDialogFooter />
				</AlertDialogContent>
			</AlertDialog>
		),
	};
	for (const [kind, element] of Object.entries(kinds)) {
		const { unmount } = render(element);
		const classes = (part: string) =>
			document.querySelector(`[data-slot="${kind}-${part}"]`)?.className.split(/\s+/);
		expect(classes("content"), kind).toEqual(
			expect.arrayContaining(["p-[16px]", "max-w-[calc(100%-32px)]"]),
		);
		expect(classes("footer"), kind).toContain("max-sm:*:[button]:whitespace-normal");
		unmount();
	}
});

it("dims what is under it, also a sheet", () => {
	const onSheet = (content: React.ReactNode) =>
		render(
			<BottomSheet open onOpenChange={() => {}} title="Edit link">
				{content}
			</BottomSheet>,
		);
	onSheet(
		<AlertDialog open>
			<AlertDialogContent>
				<AlertDialogTitle>Delete this?</AlertDialogTitle>
			</AlertDialogContent>
		</AlertDialog>,
	);
	expect(document.querySelectorAll('[data-slot="alert-dialog-overlay"]')).toHaveLength(1);
	cleanup();
	onSheet(
		<Dialog open>
			<DialogContent>
				<DialogTitle>Adjust image</DialogTitle>
			</DialogContent>
		</Dialog>,
	);
	expect(document.querySelectorAll('[data-slot="dialog-overlay"]')).toHaveLength(1);
});

it("an alert dialog's buttons wrap a long label", () => {
	render(
		<AlertDialog open>
			<AlertDialogContent>
				<AlertDialogTitle>Leave this page?</AlertDialogTitle>
				<AlertDialogCancel>Keep editing</AlertDialogCancel>
				<AlertDialogAction>Discard changes</AlertDialogAction>
			</AlertDialogContent>
		</AlertDialog>,
	);
	const buttons = screen.getAllByRole("button");
	expect(buttons).toHaveLength(2);
	for (const button of buttons) {
		const classes = button.className.split(/\s+/);
		expect(classes).toEqual(
			expect.arrayContaining(["whitespace-normal", "h-auto", "min-h-(--control-height)"]),
		);
		expect(classes).not.toContain("whitespace-nowrap");
	}
});

describe("how long a request may hold a dialog", () => {
	const kinds = {
		Dialog: (onOpenChange: (open: boolean) => void) => (
			<Dialog open busy onOpenChange={onOpenChange}>
				<DialogContent>
					<DialogTitle>Rename</DialogTitle>
				</DialogContent>
			</Dialog>
		),
		AlertDialog: (onOpenChange: (open: boolean) => void) => (
			<AlertDialog open busy onOpenChange={onOpenChange}>
				<AlertDialogContent>
					<AlertDialogTitle>Delete this?</AlertDialogTitle>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
				</AlertDialogContent>
			</AlertDialog>
		),
		Sheet: (onOpenChange: (open: boolean) => void) => (
			<Sheet open busy onOpenChange={onOpenChange}>
				<SheetContent>
					<SheetTitle>Edit block</SheetTitle>
				</SheetContent>
			</Sheet>
		),
		BottomSheet: (onOpenChange: (open: boolean) => void) => (
			<BottomSheet open busy onOpenChange={onOpenChange} title="Edit block">
				Body
			</BottomSheet>
		),
	};

	it.each(Object.keys(kinds) as (keyof typeof kinds)[])(
		"%s ignores every way out at 19 seconds and takes them at 21",
		(kind) => {
			vi.useFakeTimers();
			try {
				const onOpenChange = vi.fn();
				render(kinds[kind](onOpenChange));
				const popup = screen.getByRole(kind === "AlertDialog" ? "alertdialog" : "dialog");
				const way = screen.getByRole("button", {
					name: kind === "AlertDialog" ? "Cancel" : "Close",
				});
				const leave = () => {
					fireEvent.keyDown(popup, { key: "Escape" });
					fireEvent.click(way);
				};
				act(() => {
					vi.advanceTimersByTime(19_000);
				});
				leave();
				expect(onOpenChange).not.toHaveBeenCalled();
				act(() => {
					vi.advanceTimersByTime(2_000);
				});
				leave();
				expect(onOpenChange).toHaveBeenCalledTimes(2);
				expect(onOpenChange.mock.calls.every(([open]) => open === false)).toBe(true);
			} finally {
				vi.useRealTimers();
			}
		},
	);

	it("a new request locks it again", () => {
		vi.useFakeTimers();
		try {
			const dialog = (busy: boolean) => (
				<Dialog open busy={busy}>
					<DialogContent>
						<DialogTitle>Rename</DialogTitle>
					</DialogContent>
				</Dialog>
			);
			const { rerender } = render(dialog(true));
			const close = screen.getByRole("button", { name: "Close" }) as HTMLButtonElement;
			act(() => {
				vi.advanceTimersByTime(21_000);
			});
			expect(close.disabled).toBe(false);
			rerender(dialog(false));
			rerender(dialog(true));
			expect(close.disabled).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});
});

it("every Close waits for the request, and works again after 20 seconds", () => {
	vi.useFakeTimers();
	try {
		const disabled = () =>
			screen.getAllByRole("button").map((button) => (button as HTMLButtonElement).disabled);
		const { unmount } = render(
			<Dialog open busy>
				<DialogContent showCloseButton={false}>
					<DialogTitle>Rename</DialogTitle>
					<DialogClose>Not now</DialogClose>
					<DialogFooter showCloseButton />
				</DialogContent>
			</Dialog>,
		);
		expect(disabled()).toEqual([true, true]);
		act(() => {
			vi.advanceTimersByTime(21_000);
		});
		expect(disabled()).toEqual([false, false]);
		unmount();
		render(
			<Sheet open busy>
				<SheetContent showCloseButton={false}>
					<SheetTitle>Edit block</SheetTitle>
					<SheetClose>Not now</SheetClose>
				</SheetContent>
			</Sheet>,
		);
		expect(disabled()).toEqual([true]);
		act(() => {
			vi.advanceTimersByTime(21_000);
		});
		expect(disabled()).toEqual([false]);
	} finally {
		vi.useRealTimers();
	}
});

it("a sheet with only content takes focus itself, shows it, and gives it back", async () => {
	render(
		<Sheet>
			<SheetTrigger>Show help</SheetTrigger>
			<SheetContent showCloseButton={false}>
				<SheetTitle>Help</SheetTitle>
			</SheetContent>
		</Sheet>,
	);
	const trigger = screen.getByRole("button", { name: "Show help" });
	trigger.focus();
	fireEvent.click(trigger);
	const sheet = await screen.findByRole("dialog", { name: "Help" });
	await expect.poll(() => document.activeElement).toBe(sheet);
	const classes = sheet.className.split(/\s+/);
	expect(classes).toContain("focus-ring-inset");
	expect(classes).not.toContain("outline-none");
	fireEvent.keyDown(sheet, { key: "Escape" });
	await expect.poll(() => document.activeElement).toBe(trigger);
});

it("caps a popover at the space it has and scrolls the rest", () => {
	render(
		<Popover defaultOpen>
			<PopoverTrigger>Share</PopoverTrigger>
			<PopoverContent aria-label="Share">x</PopoverContent>
		</Popover>,
	);
	expect(screen.getByRole("dialog", { name: "Share" }).className.split(/\s+/)).toEqual(
		expect.arrayContaining([
			"max-h-(--available-height)",
			"overflow-y-auto",
			"overscroll-contain",
			// Without this the fields are squashed before anything scrolls.
			"*:shrink-0",
		]),
	);
});

it("keeps hidden text inside the part of a sheet that scrolls", () => {
	render(
		<Sheet open>
			<SheetContent>
				<SheetTitle>Edit block</SheetTitle>
				<SheetBody>Body</SheetBody>
			</SheetContent>
		</Sheet>,
	);
	expect(screen.getByText("Body").className.split(/\s+/)).toEqual(
		expect.arrayContaining(["relative", "overflow-y-auto"]),
	);
});

it("links in a description are underlined like other sentence links", () => {
	const kinds = {
		"dialog-description": (
			<Dialog open>
				<DialogContent>
					<DialogTitle>Connect</DialogTitle>
					<DialogDescription>Words</DialogDescription>
				</DialogContent>
			</Dialog>
		),
		"alert-dialog-description": (
			<AlertDialog open>
				<AlertDialogContent>
					<AlertDialogTitle>Delete this?</AlertDialogTitle>
					<AlertDialogDescription>Words</AlertDialogDescription>
				</AlertDialogContent>
			</AlertDialog>
		),
		"sheet-description": (
			<Sheet open>
				<SheetContent>
					<SheetTitle>Edit block</SheetTitle>
					<SheetDescription>Words</SheetDescription>
				</SheetContent>
			</Sheet>
		),
		"empty-description": <EmptyDescription>Words</EmptyDescription>,
	};
	for (const [slot, element] of Object.entries(kinds)) {
		const { unmount } = render(element);
		const classes = document.querySelector(`[data-slot="${slot}"]`)?.className.split(/\s+/);
		expect(classes, slot).toEqual(
			expect.arrayContaining([
				"*:[a]:text-accent-foreground",
				"*:[a]:underline",
				"*:[a]:underline-offset-4",
				"*:[a]:hover:decoration-2",
			]),
		);
		expect(classes, slot).not.toContain("*:[a]:hover:text-foreground");
		unmount();
	}
});

it("opens inside the given container, and in the body without one", () => {
	const dialog = (container?: HTMLElement) => (
		<Dialog open>
			<DialogContent container={container}>
				<DialogTitle>Connect</DialogTitle>
			</DialogContent>
		</Dialog>
	);
	const page = document.createElement("div");
	document.body.appendChild(page);
	const { unmount } = render(dialog(page));
	expect(page.contains(screen.getByRole("dialog"))).toBe(true);
	unmount();
	render(dialog());
	expect(page.contains(screen.getByRole("dialog"))).toBe(false);
	expect(document.body.contains(screen.getByRole("dialog"))).toBe(true);
	page.remove();
});

it("mirrors on a right-to-left page", () => {
	render(
		<Dialog open>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Connect</DialogTitle>
				</DialogHeader>
			</DialogContent>
		</Dialog>,
	);
	const close = screen.getByRole("button", { name: "Close" }).className.split(/\s+/);
	const header = document.querySelector('[data-slot="dialog-header"]')?.className.split(/\s+/);
	expect(close).toEqual(
		// 4px at least, or the dialog's edge cuts the focus ring when large text makes the button bigger.
		expect.arrayContaining([
			expect.stringMatching(/^end-\[max\(4px,/),
			expect.stringMatching(/^top-\[max\(4px,/),
		]),
	);
	expect(header).toEqual(expect.arrayContaining(["pe-10", "text-start"]));
	for (const name of [...close, ...(header ?? [])]) {
		expect(name).not.toMatch(/^(right-|pr-|text-left)/);
	}
});

it("an alert dialog has no Close button", () => {
	render(
		<AlertDialog open>
			<AlertDialogContent>
				<AlertDialogTitle>Delete this?</AlertDialogTitle>
				<AlertDialogCancel>Cancel</AlertDialogCancel>
			</AlertDialogContent>
		</AlertDialog>,
	);
	expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Cancel"]);
});

it("only the parts that need the browser are client files", () => {
	const source = (name: string) => readFileSync(resolve(__dirname, `../${name}.tsx`), "utf8");
	expect(source("dialog")).toMatch(/^"use client";/);
	// not-found.tsx calls buttonVariants on the server; a public heading uses SectionRule.
	for (const name of ["button", "sonner", "section-rule"]) {
		expect(source(name), name).not.toContain('"use client"');
	}
	expect(source("section-rule")).not.toMatch(/\buse[A-Z]\w*\(|lucide-react/);
});

it("a toast takes no focus, and closing a focused one gives focus back", async () => {
	render(
		<>
			<button type="button">Save</button>
			<Toaster theme="light" />
		</>,
	);
	const save = screen.getByRole("button", { name: "Save" });
	save.focus();
	act(() => {
		toast("One", { duration: Number.POSITIVE_INFINITY });
		toast("Two", { duration: Number.POSITIVE_INFINITY });
	});
	const [close] = await screen.findAllByRole("button", { name: "Dismiss" });
	expect(close?.querySelector("svg")?.getAttribute("stroke-width")).toBe("2");
	expect(document.activeElement).toBe(save);
	act(() => close?.focus());
	fireEvent.click(close as HTMLElement);
	// The other toast stays, which is when Sonner itself lets focus drop.
	await waitFor(() => expect(screen.getAllByRole("button", { name: "Dismiss" })).toHaveLength(1));
	await waitFor(() => expect(document.activeElement).toBe(save));
	act(() => {
		toast.dismiss();
	});
});
