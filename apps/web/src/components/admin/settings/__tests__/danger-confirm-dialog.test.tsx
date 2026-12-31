import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { toastError, toastSuccess } = vi.hoisted(() => ({
	toastError: vi.fn(),
	toastSuccess: vi.fn(),
}));
vi.mock("sonner", () => ({
	toast: { error: toastError, success: toastSuccess, dismiss: vi.fn() },
}));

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

const DONE = { isTooBig: false, message: "Backup downloaded" };
const TOO_BIG = { isTooBig: true, message: "Backup downloaded, but it's over 64 MB." };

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
	toastSuccess.mockReset();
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

	it("keeps the button off until its extra field is ready", () => {
		const extra = <input aria-label="Your password" />;
		const { rerender } = render(<Page isReady={false}>{extra}</Page>);
		type("DELETE");
		expect(button("Delete content").disabled).toBe(true);
		rerender(<Page isReady>{extra}</Page>);
		expect(button("Delete content").disabled).toBe(false);
		expect(
			field().compareDocumentPosition(screen.getByLabelText("Your password")) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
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
			name: /^How to take it down ?\(opens in new tab\)$/,
		});
		expect(link.getAttribute("target")).toBe("_blank");
		expect(link.classList.contains("py-1.25")).toBe(true);
		expect(link.classList.contains("pointer-coarse:py-3.75")).toBe(true);
		expect(screen.getByText("First part.").tagName).toBe("P");
		expect(screen.getByText("Second part.").tagName).toBe("P");
	});
});

describe("Download a backup first", () => {
	it.each([
		["a good backup", DONE, toastSuccess],
		["a backup too big to restore", TOO_BIG, toastError],
	])("says in the open dialog, not in a toast under it: %s", async (_name, result, toast) => {
		render(<Page onBackup={async () => result} />);
		await press("Download a backup first");
		expect(alerts()).toEqual([result.message]);
		expect(toast).not.toHaveBeenCalled();
	});

	it.each([
		["a good backup", DONE, toastSuccess],
		["a backup too big to restore", TOO_BIG, toastError],
	])("says in a toast once the dialog was closed: %s", async (_name, result, toast) => {
		let finish: () => void = () => {};
		const onBackup = () =>
			new Promise<typeof result>((resolve) => {
				finish = () => resolve(result);
			});
		render(<Page onBackup={onBackup} />);
		await press("Download a backup first");
		await press("Cancel");
		await waitFor(() => expect(dialog()).toBeNull());
		await act(async () => finish());
		expect(toast).toHaveBeenCalledOnce();
		expect(toast.mock.calls[0]?.[0]).toBe(result.message);
	});

	it("says what the backup leaves out", () => {
		render(<Page onBackup={async () => DONE} />);
		const hint = document.getElementById(
			button("Download a backup first").getAttribute("aria-describedby") ?? "",
		);
		expect(hint?.textContent).toBe(
			"The backup lists your images but doesn't include the image files or the saved copies of your page. Save your original images too. Before you delete, check that the backup is in your downloads.",
		);
	});

	it("keeps the dialog and the typed word when the download fails", async () => {
		const onBackup = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue(DONE);
		render(<Page onBackup={onBackup} />);
		type("DELETE");
		await press("Download a backup first");
		expect(alerts()).toEqual(["Couldn't download the backup. Try again."]);
		expect(toastError).not.toHaveBeenCalled();
		expect(field().value).toBe("DELETE");
		expect(dialog()).toBeTruthy();
		await press("Download a backup first");
		expect(alerts()).toEqual(["Backup downloaded"]);
		expect(dialog()).toBeTruthy();
	});

	it("has its alert in the page before the download fails", async () => {
		let fail: () => void = () => {};
		const onBackup = () =>
			new Promise<never>((_resolve, reject) => {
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
			new Promise<never>((_resolve, reject) => {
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
		["stays in view with its note in a tall window", 532, true, true],
		// A phone at 390x844 and at 320x640.
		["stays in view while its note scrolls on a phone", 412, true, false],
		["stays in view while its note scrolls on a small phone", 212, true, false],
		["scrolls with the text in a short window", 130, false, false],
	])("%s", (_name, boxHeight, isPinned, isNotePinned) => {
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
		vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(74);
		render(<Page onBackup={async () => DONE} />);
		const pin = button("Download a backup first").closest<HTMLElement>(".sticky");
		expect(pin !== null).toBe(isPinned);
		// Above the note where that stays too, or at the end of the box.
		if (pin) expect(pin.style.bottom).toBe(isNotePinned ? "72px" : "-2px");
		expect(screen.getByText(/^The backup lists/).closest(".sticky") !== null).toBe(isNotePinned);
		vi.restoreAllMocks();
	});

	it.each(["works", "fails"])(
		"keeps the delete locked until the download settles, when it %s",
		async (end) => {
			let settle: () => void = () => {};
			const onBackup = () =>
				new Promise<typeof DONE>((resolve, reject) => {
					settle = () => (end === "works" ? resolve(DONE) : reject(new Error("x")));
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
			expect(alerts()).toHaveLength(1);
		},
	);

	it("also locks the delete while a backup from elsewhere on the page downloads", async () => {
		const onBackup = vi.fn(async () => DONE);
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

	it.each([
		["done", DONE, "Backup downloaded"],
		["too big", TOO_BIG, TOO_BIG.message],
		["failed", "failed", "Couldn't download the backup. Try again."],
		["ended, with no result known", null, "Couldn't download the backup. Try again."],
	] as const)("says in the dialog that a backup from elsewhere is %s", (_name, result, words) => {
		const props = { onBackup: async () => DONE };
		const { rerender } = render(<Page {...props} isBackupRunning backupResult={null} />);
		const before = screen.getAllByRole("alert");
		expect(alerts()).toEqual([]);
		rerender(<Page {...props} isBackupRunning={false} backupResult={result} />);
		expect(alerts()).toEqual([words]);
		expect(screen.getAllByRole("alert")).toEqual(before);
	});

	it("starts without the result of a backup that ended before it opened", () => {
		render(<Page onBackup={async () => DONE} backupResult="failed" />);
		expect(alerts()).toEqual([]);
	});

	it.each([
		["works", "Backup downloaded"],
		["fails", "Couldn't download the backup. Try again."],
	])("says it in the other delete dialog, not in a toast, when it %s", async (end, words) => {
		let settle: () => void = () => {};
		const onBackup = () =>
			new Promise<typeof DONE>((resolve, reject) => {
				settle = () => (end === "works" ? resolve(DONE) : reject(new Error("x")));
			});
		const both = (isOtherOpen: boolean, props: Props) => (
			<>
				<Page {...props} onBackup={onBackup} />
				{isOtherOpen && <Page {...props} onBackup={onBackup} title="Reset LinkDen?" />}
			</>
		);
		const { rerender } = render(both(false, { backupResult: null }));
		await press("Download a backup first");
		await press("Cancel");
		await waitFor(() => expect(dialog()).toBeNull());
		rerender(both(true, { isBackupRunning: true, backupResult: null }));
		await act(async () => settle());
		rerender(both(true, { backupResult: end === "works" ? DONE : "failed" }));
		expect(within(screen.getByRole("alertdialog")).getByText(words)).toBeTruthy();
		expect(toastSuccess).not.toHaveBeenCalled();
		expect(toastError).not.toHaveBeenCalled();

		// Once the other dialog is gone, a toast can be seen again.
		rerender(both(false, { backupResult: null }));
		await press("Open");
		await press("Download a backup first");
		await press("Cancel");
		await waitFor(() => expect(dialog()).toBeNull());
		await act(async () => settle());
		expect(end === "works" ? toastSuccess : toastError).toHaveBeenCalledOnce();
	});

	it.each([
		["works", async () => DONE, "Backup downloaded"],
		["fails", () => Promise.reject(new Error("x")), "Couldn't download the backup. Try again."],
	])("scrolls to the result once when the download %s", async (_name, onBackup, words) => {
		const scrolled = vi.fn();
		// jsdom has no scrollIntoView.
		Element.prototype.scrollIntoView = function (options) {
			scrolled(this, options);
		};
		try {
			render(<Page onBackup={onBackup} />);
			await press("Download a backup first");
			const text = screen.getByText(words).closest("[data-scrolling-content]");
			expect(text).toBeTruthy();
			const calls = () => scrolled.mock.calls.filter(([element]) => element === text);
			expect(calls()).toEqual([[text, { block: "end" }]]);
			type("D");
			expect(calls()).toHaveLength(1);
		} finally {
			Reflect.deleteProperty(Element.prototype, "scrollIntoView");
		}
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
		render(<Page onBackup={async () => DONE} />);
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
		render(<Page onBackup={async () => DONE} />);
		const offer = screen.getByText("Scroll for more").parentElement as HTMLElement;
		expect(offer.classList.contains("sticky")).toBe(true);
		expect(within(offer).getByRole("button", { name: "Download a backup first" })).toBeTruthy();
		const box = screen.getByRole("region");
		box.scrollTop = 300;
		fireEvent.scroll(box);
		expect(screen.queryByText("Scroll for more")).toBeNull();
	});

	it("wraps the backup button instead of widening the dialog", () => {
		render(<Page onBackup={async () => DONE} />);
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
		// While the request runs the button has only `aria-disabled`.
		expect(button("Delete content")).not.toHaveAttribute("aria-disabled");
	});

	it.each([
		["Wrong", ""],
		["Other", "Wrong"],
	])("leaves an error to the field that shows it: %s", async (fieldError, box) => {
		const onConfirm = () => Promise.reject(new Error("x"));
		render(<Page onConfirm={onConfirm} errorMessage={() => "Wrong"} fieldError={fieldError} />);
		type("DELETE");
		await press("Delete content");
		expect(dialog()).toBeTruthy();
		expect(screen.getByRole("alert").textContent).toBe(box);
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
