import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, dismiss: vi.fn() } }));

import { ConfirmDialog } from "../confirm-dialog";

type Props = Partial<Parameters<typeof ConfirmDialog>[0]>;

function Page(props: Props) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open
			</button>
			<button type="button">Next row</button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title="Delete “Shop”?"
				description="Visitors stop seeing it."
				confirmLabel="Delete block"
				pendingLabel="Deleting…"
				variant="destructive"
				onConfirm={() => {}}
				{...props}
			/>
		</>
	);
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) =>
	act(async () => {
		fireEvent.click(button(name));
	});
const dialog = () => screen.queryByRole("alertdialog");
const pressEscape = () =>
	fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

async function open(props: Props = {}) {
	render(<Page {...props} />);
	button("Open").focus();
	await press("Open");
}

beforeEach(() => {
	toastError.mockReset();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

describe("ConfirmDialog", () => {
	it("starts on Cancel and gives focus back", async () => {
		await open();
		await waitFor(() => expect(document.activeElement).toBe(button("Cancel")));
		await press("Cancel");
		await waitFor(() => expect(document.activeElement).toBe(button("Open")));
	});

	it("starts a paragraph at a blank line", async () => {
		await open({ description: "One.\n\nTwo." });
		const box = screen.getByRole("alertdialog", { description: "One. Two." });
		const parts = [...box.querySelectorAll("p")].map((part) => part.textContent).filter(Boolean);
		expect(parts).toEqual(["One.", "Two."]);
	});

	it("puts focus where finalFocus says when it closes", async () => {
		await open({ finalFocus: () => screen.getByText("Next row") });
		await press("Delete block");
		await waitFor(() => expect(document.activeElement).toBe(button("Next row")));
	});

	it("closes at once when onConfirm returns nothing", async () => {
		await open();
		await press("Delete block");
		await waitFor(() => expect(dialog()).toBeNull());
	});

	it("stays open and busy until the promise answers", async () => {
		let done: (value?: unknown) => void = () => {};
		const onConfirm = vi.fn(
			() =>
				new Promise((resolve) => {
					done = resolve;
				}),
		);
		await open({ onConfirm });
		await press("Delete block");
		await press("Deleting…");
		pressEscape();
		expect(onConfirm).toHaveBeenCalledOnce();
		expect(dialog()).toBeTruthy();
		await act(async () => done());
		await waitFor(() => expect(dialog()).toBeNull());
	});

	it("shows why it failed, works again, and keeps focus on the button", async () => {
		const onConfirm = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValue({});
		await open({ onConfirm, errorMessage: (e) => `It said ${(e as Error).message}.` });
		button("Delete block").focus();
		await press("Delete block");
		expect(screen.getByRole("alert").textContent).toBe("It said no.");
		expect(screen.getByRole("alert").querySelector("svg")).toHaveAttribute("aria-hidden", "true");
		expect(document.activeElement).toBe(button("Delete block"));
		await press("Delete block");
		await waitFor(() => expect(dialog()).toBeNull());
	});

	it("counts false as a failure, with the words for one without a reason", async () => {
		await open({ onConfirm: async () => false });
		await press("Delete block");
		expect(screen.getByRole("alert").textContent).toBe("Couldn't finish this. Try again.");
		await press("Cancel");
		await waitFor(() => expect(dialog()).toBeNull());
		await press("Open");
		expect(screen.getByRole("alert").textContent).toBe("");
		expect(toastError).not.toHaveBeenCalled();
	});

	it("has its alert in the page before the failure, and keeps the same one", async () => {
		await open({ onConfirm: async () => false });
		const alert = screen.getByRole("alert");
		expect(alert.textContent).toBe("");
		await press("Delete block");
		expect(alert.textContent).toBe("Couldn't finish this. Try again.");
		await press("Delete block");
		expect(screen.getByRole("alert")).toBe(alert);
		expect(alert.textContent).toBe("Couldn't finish this. Try again.");
	});

	it("says how far a request is in a status line that was there before it started", async () => {
		const props = { onConfirm: () => new Promise<void>(() => {}), progress: "" };
		const { rerender } = render(<Page {...props} />);
		await press("Open");
		const before = screen.getAllByRole("status");
		await press("Delete block");
		rerender(<Page {...props} progress="500 of 1,200 messages restored" />);
		const line = screen.getByText("500 of 1,200 messages restored");
		expect(line.getAttribute("role")).toBe("status");
		expect(before).toContain(line);
	});

	it("can be left after 20 seconds; a failure after that is one toast", async () => {
		vi.useFakeTimers();
		let fail: (error: Error) => void = () => {};
		const onConfirm = vi.fn(
			() =>
				new Promise((_resolve, reject) => {
					fail = reject;
				}),
		);
		await open({ onConfirm, errorMessage: () => "Couldn't delete it." });
		await press("Delete block");
		await act(() => vi.advanceTimersByTimeAsync(19_000));
		expect(screen.queryByText(/longer than usual/)).toBeNull();
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		expect(screen.getByRole("status").textContent).toBe(
			"This is taking longer than usual. It may still finish.",
		);
		// Still busy: pressing it again sends nothing.
		await press("Deleting…");
		expect(onConfirm).toHaveBeenCalledOnce();
		await press("Close");
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		expect(dialog()).toBeNull();
		expect(toastError).not.toHaveBeenCalled();
		await act(async () => fail(new Error("late")));
		expect(toastError).toHaveBeenCalledOnce();
		expect(toastError.mock.calls[0]?.[0]).toBe("Couldn't delete it.");
	});

	it("lets Escape out after 20 seconds as well", async () => {
		vi.useFakeTimers();
		await open({ onConfirm: () => new Promise(() => {}) });
		await press("Delete block");
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		pressEscape();
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		expect(dialog()).toBeNull();
	});

	it("keeps two things with the same title apart", async () => {
		vi.useFakeTimers();
		let done: () => void = () => {};
		const onConfirm = () =>
			new Promise<void>((resolve) => {
				done = resolve;
			});
		const onOpenChange = vi.fn();
		const question = (subject: string, isOpen: boolean) => (
			<ConfirmDialog
				open={isOpen}
				onOpenChange={onOpenChange}
				title="Delete this message?"
				subject={subject}
				description="You can't get it back."
				confirmLabel="Delete"
				pendingLabel="Deleting…"
				onConfirm={onConfirm}
			/>
		);
		const { rerender } = render(question("a", true));
		await press("Delete");
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		rerender(question("a", false));
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		rerender(question("b", true));
		await act(() => vi.advanceTimersByTimeAsync(100));
		expect(button("Delete")).toBeTruthy();
		await act(async () => done());
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("sends each thing once while two requests run", async () => {
		vi.useFakeTimers();
		const calls: string[] = [];
		const done: Record<string, () => void> = {};
		const onOpenChange = vi.fn();
		const question = (subject: string, isOpen = true) => (
			<ConfirmDialog
				open={isOpen}
				onOpenChange={onOpenChange}
				title="Delete this message?"
				subject={subject}
				description="You can't get it back."
				confirmLabel="Delete"
				pendingLabel="Deleting…"
				onConfirm={() => {
					calls.push(subject);
					return new Promise<void>((resolve) => {
						done[subject] = resolve;
					});
				}}
			/>
		);
		const { rerender } = render(question("a"));
		/** Closes the dialog as it is, then asks about something else. */
		const ask = async (from: string, subject: string) => {
			rerender(question(from, false));
			await act(() => vi.advanceTimersByTimeAsync(1_000));
			rerender(question(subject));
			await act(() => vi.advanceTimersByTimeAsync(100));
		};
		await press("Delete");
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		await ask("a", "b");
		await press("Delete");
		await act(async () => done.b?.());
		expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
		// "a" has no answer yet, so its button is still busy.
		await ask("b", "a");
		await press("Deleting…");
		expect(calls).toEqual(["a", "b"]);
		await act(async () => done.a?.());
		expect(onOpenChange).toHaveBeenCalledTimes(2);
		expect(button("Delete")).toBeTruthy();
	});

	it("shows a throw before the request as a failure", async () => {
		await open({
			onConfirm: () => {
				throw new Error("x");
			},
		});
		await press("Delete block");
		expect(screen.getByRole("alert").textContent).toBe("Couldn't finish this. Try again.");
	});
});
