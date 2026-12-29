import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, dismiss: vi.fn() } }));

import { DangerConfirmDialog } from "../danger-confirm-dialog";

type Props = Partial<Parameters<typeof DangerConfirmDialog>[0]>;

function Page(props: Props) {
	const [open, setOpen] = useState(true);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				Open
			</button>
			<DangerConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title="Delete all content?"
				description="This can't be undone."
				confirmWord="DELETE"
				confirmLabel="Delete content"
				pendingLabel="Deleting…"
				onConfirm={() => {}}
				{...props}
			/>
		</>
	);
}

const field = () => screen.getByLabelText("Type DELETE to confirm") as HTMLInputElement;
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const press = (name: string) =>
	act(async () => {
		fireEvent.click(button(name));
	});
const dialog = () => screen.queryByRole("alertdialog");
/** What the alerts say. They are in the page before they have words. */
const alerts = () =>
	screen
		.getAllByRole("alert")
		.map((alert) => alert.textContent)
		.filter(Boolean);

beforeEach(() => {
	toastError.mockReset();
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("the typed word", () => {
	it.each(["delete ", " Delete", "DELETE"])("arms the button for %j", (word) => {
		render(<Page />);
		expect(button("Delete content").disabled).toBe(true);
		type(word);
		expect(button("Delete content").disabled).toBe(false);
	});

	it("says beside the field that it can't be undone", () => {
		render(<Page />);
		const line = document.getElementById(field().getAttribute("aria-describedby") ?? "");
		expect(line?.textContent).toBe("You can't undo this.");
		// Out of the text that scrolls, where a pinned part can cover it.
		expect(line?.closest("[data-scrolling-text]")).toBeNull();
	});

	it("has the first focus, and is empty again the next time", async () => {
		render(<Page />);
		await waitFor(() => expect(document.activeElement).toBe(field()));
		type("DELETE");
		await press("Cancel");
		await waitFor(() => expect(dialog()).toBeNull());
		await press("Open");
		expect(field().value).toBe("");
	});

	it("does not open the phone's keyboard: touch starts on the title", async () => {
		vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("coarse") }));
		render(<Page />);
		const title = screen.getByRole("heading", { name: "Delete all content?" });
		await waitFor(() => expect(document.activeElement).toBe(title));
		// Its outline shows for whoever uses a keyboard with the touch screen.
		expect(title.className).toContain("focus-ring");
		expect(title.className).not.toContain("outline-none");
	});
});

describe("what goes and what stays", () => {
	it("shows the warning first, then both lists, then the note in paragraphs", () => {
		render(
			<Page
				warning="Your public page stays online."
				warningLink={{ label: "How to take it down", href: "https://example.com/docs" }}
				removes={["Blocks", "Messages"]}
				keeps={["Your account"]}
				note={"First part.\n\nSecond part."}
			/>,
		);
		const box = dialog();
		if (!box) throw new Error("the dialog is closed");
		const description = document.getElementById(box.getAttribute("aria-describedby") ?? "");
		if (!description) throw new Error("nothing describes the dialog");
		expect(description.textContent?.startsWith("Your public page stays online.")).toBe(true);
		const text = description.textContent ?? "";
		const order = [
			"stays online",
			"Deleted",
			"Blocks",
			"Messages",
			"Kept",
			"Your account",
			"First",
		];
		const places = order.map((part) => text.indexOf(part));
		expect(places).toEqual([...places].sort((a, b) => a - b));
		expect(places).not.toContain(-1);

		// An alert role would read it twice.
		expect(within(box).getByRole("alert").textContent).toBe("");
		const link = within(box).getByRole("link", {
			name: /^How to take it down ?\(opens in a new tab\)$/,
		});
		expect(link.getAttribute("target")).toBe("_blank");
		expect(link.classList.contains("py-1.25")).toBe(true);
		expect(link.classList.contains("pointer-coarse:py-3.75")).toBe(true);
		expect(screen.getByText("First part.").tagName).toBe("P");
		expect(screen.getByText("Second part.").tagName).toBe("P");
	});
});

describe("Download a backup first", () => {
	it("says what the backup leaves out", () => {
		render(<Page onBackup={async () => {}} />);
		const hint = document.getElementById(
			button("Download a backup first").getAttribute("aria-describedby") ?? "",
		);
		expect(hint?.textContent).toBe(
			"The backup lists your images but doesn't include the image files or the saved copies of your page. Save your original images too.",
		);
	});

	it("keeps the dialog and the typed word when the download fails", async () => {
		const onBackup = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue({});
		render(<Page onBackup={onBackup} />);
		type("DELETE");
		await press("Download a backup first");
		expect(alerts()).toEqual(["Couldn't download the backup. Try again."]);
		expect(toastError).not.toHaveBeenCalled();
		expect(field().value).toBe("DELETE");
		expect(dialog()).toBeTruthy();
		await press("Download a backup first");
		expect(alerts()).toEqual([]);
		expect(dialog()).toBeTruthy();
	});

	it("has its alert in the page before the download fails", async () => {
		let fail: () => void = () => {};
		const onBackup = () =>
			new Promise<void>((_resolve, reject) => {
				fail = () => reject(new Error("x"));
			});
		render(<Page onBackup={onBackup} />);
		await press("Download a backup first");
		const before = screen.getAllByRole("alert");
		await act(async () => fail());
		expect(screen.getAllByRole("alert")).toEqual(before);
		expect(before[0]?.textContent).toBe("Couldn't download the backup. Try again.");
	});

	it("says in a toast that the download failed after the dialog was closed", async () => {
		let fail: () => void = () => {};
		const onBackup = () =>
			new Promise<void>((_resolve, reject) => {
				fail = () => reject(new Error("x"));
			});
		render(<Page onBackup={onBackup} />);
		await press("Download a backup first");
		await press("Cancel");
		await waitFor(() => expect(dialog()).toBeNull());
		await act(async () => fail());
		expect(toastError).toHaveBeenCalledOnce();
		expect(toastError.mock.calls[0]?.[0]).toBe(
			"Couldn't download the backup. To try again, choose Download backup under Settings, Data.",
		);
		await press("Open");
		expect(alerts()).toEqual([]);
		type("DELETE");
		expect(button("Delete content").disabled).toBe(false);
	});

	it.each([
		["stays in view in a tall window", 532, true],
		["scrolls with the text in a short one", 256, false],
	])("%s", (_name, boxHeight, isPinned) => {
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(private readonly told: () => void) {}
				observe() {
					this.told();
				}
				disconnect() {}
			},
		);
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(boxHeight);
		vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(118);
		render(<Page onBackup={async () => {}} />);
		expect(button("Download a backup first").closest(".sticky") !== null).toBe(isPinned);
		vi.restoreAllMocks();
	});

	it.each(["works", "fails"])(
		"keeps the delete locked until the download settles, when it %s",
		async (end) => {
			let settle: () => void = () => {};
			const onBackup = () =>
				new Promise<void>((resolve, reject) => {
					settle = () => (end === "works" ? resolve() : reject(new Error("x")));
				});
			const onConfirm = vi.fn();
			render(<Page onBackup={onBackup} onConfirm={onConfirm} />);
			type("DELETE");
			await press("Download a backup first");
			await press("Delete content");
			expect(onConfirm).not.toHaveBeenCalled();
			expect(button("Delete content").disabled).toBe(true);
			expect(screen.getByRole("status").textContent).toBe(
				"Wait for the backup to finish downloading.",
			);

			// Closing the dialog does not end the download, so it still counts after reopening.
			await press("Cancel");
			await waitFor(() => expect(dialog()).toBeNull());
			await press("Open");
			type("DELETE");
			expect(button("Delete content").disabled).toBe(true);

			await act(async () => settle());
			expect(button("Delete content").disabled).toBe(false);
			expect(screen.getByRole("status").textContent).toBe("");
			expect(alerts()).toHaveLength(end === "works" ? 0 : 1);
		},
	);

	it("also locks the delete while a backup from elsewhere on the page downloads", async () => {
		const onBackup = vi.fn(async () => {});
		const onConfirm = vi.fn();
		const { rerender } = render(<Page onBackup={onBackup} onConfirm={onConfirm} isBackupRunning />);
		type("DELETE");
		expect(button("Delete content").disabled).toBe(true);
		await press("Delete content");
		await press("Downloading…");
		expect(onConfirm).not.toHaveBeenCalled();
		expect(onBackup).not.toHaveBeenCalled();
		expect(screen.getByRole("status").textContent).toBe(
			"Wait for the backup to finish downloading.",
		);

		rerender(<Page onBackup={onBackup} onConfirm={onConfirm} isBackupRunning={false} />);
		expect(screen.getByRole("status").textContent).toBe("");
		await press("Delete content");
		expect(onConfirm).toHaveBeenCalledOnce();
	});
});

describe("text that scrolls", () => {
	/** `popup` is how tall the whole dialog is. Its window has 200px, and its text box 100px. */
	const measured = (scrollHeight: number, popup = 200) => {
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(private report: () => void) {}
				observe() {
					this.report();
				}
				disconnect() {}
			},
		);
		vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
			return this.getAttribute("role") === "alertdialog" ? popup : scrollHeight;
		});
		vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100);
		vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(200);
	};
	afterEach(() => vi.restoreAllMocks());

	it("says when more text is below, until the end is reached", () => {
		measured(500);
		render(<Page />);
		const cue = screen.getByText("Scroll for more");
		expect(cue.getAttribute("aria-hidden")).toBe("true");
		// One line, in a gap that has room for it. The gap stays, so nothing moves at the end.
		expect(cue.className).toContain("whitespace-nowrap");
		const frame = cue.parentElement;
		expect(frame?.className).toContain("mb-2");
		const box = screen.getByRole("region");
		box.scrollTop = 300;
		fireEvent.scroll(box);
		expect(screen.queryByText("Scroll for more")).toBeNull();
		expect(frame?.className).toContain("mb-2");
	});

	it("scrolls as a whole when the title, field and buttons leave no room for the text", async () => {
		// 300px without the text box, and 5rem of text, in 200px.
		measured(500, 400);
		render(<Page onBackup={async () => {}} />);
		expect(screen.queryByRole("region")).toBeNull();
		const cue = screen.getByText("Scroll for more");
		expect(cue.parentElement?.className).toContain("sticky");
		expect(document.querySelectorAll("[data-scrolling-text] .sticky")).toHaveLength(0);
		// The field is below the text by then, so the title has the first focus.
		await waitFor(() => expect(document.activeElement?.textContent).toBe("Delete all content?"));
		const popup = dialog() as HTMLElement;
		popup.scrollTop = 200;
		fireEvent.scroll(popup);
		expect(screen.queryByText("Scroll for more")).toBeNull();
	});

	it("the scroll cue uses the dialog's own padding", () => {
		measured(500, 400);
		render(<Page />);
		const place = screen.getByText("Scroll for more").parentElement;
		expect(place?.classList.contains("-bottom-[16px]")).toBe(true);
		expect(place?.classList.contains("sm:-bottom-6")).toBe(true);
		// What it repeats. A change there has to come here too.
		expect(dialog()?.classList.contains("p-[16px]")).toBe(true);
		expect(dialog()?.classList.contains("sm:p-6")).toBe(true);
	});

	it("puts the scroll line at the top of the pinned backup offer", () => {
		measured(500, 140);
		// A third of the text box is 66px.
		vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(50);
		render(<Page onBackup={async () => {}} />);
		const offer = screen.getByText("Scroll for more").parentElement as HTMLElement;
		expect(offer.classList.contains("sticky")).toBe(true);
		expect(within(offer).getByRole("button", { name: "Download a backup first" })).toBeTruthy();
		const box = screen.getByRole("region");
		box.scrollTop = 300;
		fireEvent.scroll(box);
		expect(screen.queryByText("Scroll for more")).toBeNull();
	});

	it("wraps the backup button instead of widening the dialog", () => {
		render(<Page onBackup={async () => {}} />);
		const { classList } = button("Download a backup first");
		expect(classList.contains("whitespace-normal")).toBe(true);
		expect(classList.contains("whitespace-nowrap")).toBe(false);
		expect(classList.contains("max-w-full")).toBe(true);
	});

	it("says nothing when all of it fits", () => {
		measured(200);
		render(<Page />);
		expect(screen.queryByText("Scroll for more")).toBeNull();
		expect(screen.queryByRole("region")).toBeNull();
	});
});

describe("the request", () => {
	it.each([
		["rejects", () => Promise.reject(new Error("x")), "It failed."],
		["answers false", async () => false, "Couldn't finish this. Try again."],
	])("stays open with the word when it %s", async (_name, onConfirm, message) => {
		render(<Page onConfirm={onConfirm} errorMessage={() => "It failed."} />);
		type("delete");
		await press("Delete content");
		expect(screen.getByRole("alert").textContent).toBe(message);
		expect(field().value).toBe("delete");
		expect(button("Delete content").disabled).toBe(false);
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
		render(<Page onConfirm={onConfirm} />);
		type("DELETE");
		await press("Delete content");
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		expect(screen.getByRole("status").textContent).toBe(
			"This is taking longer than usual. It may still finish.",
		);
		await press("Deleting…");
		expect(onConfirm).toHaveBeenCalledOnce();
		await press("Close");
		await act(() => vi.advanceTimersByTimeAsync(1_000));
		expect(dialog()).toBeNull();
		await act(async () => fail(new Error("late")));
		expect(toastError).toHaveBeenCalledOnce();
	});
});
