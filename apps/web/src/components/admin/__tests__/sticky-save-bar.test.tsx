import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setSignedOut } from "../settings/mutation-error";
import { SaveStatus, StickySaveBar } from "../sticky-save-bar";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

const base = { isDirty: true, isSaving: false, onSave: vi.fn(), onDiscard: vi.fn() };
const FAILED = {
	text: "Couldn't save. The server had a problem. Your changes are still here.",
	canRetry: true,
	signIn: false,
};
const CHANGED = "Also changed in another tab or on another device. Saving keeps what you see here.";
const spoken = () => screen.getByRole("status").textContent;
const words = () => screen.getByRole("status").firstElementChild;
const surface = () => document.querySelector("[data-save-surface]");
const save = () => screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement;
const describedBy = (element: HTMLElement) =>
	document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;

describe("the save bar's states", () => {
	it("hands the press event to nobody: the form's `discard` would take it for its `onUndo`", () => {
		const onDiscard = vi.fn();
		render(<StickySaveBar {...base} onDiscard={onDiscard} />);
		fireEvent.click(screen.getByRole("button", { name: "Discard" }));
		expect(onDiscard.mock.calls).toEqual([[]]);
	});

	it.each([
		["bar", StickySaveBar],
		["footer", SaveStatus],
	])("puts the same words in the %s as a new element when their count goes up", (_, Surface) => {
		const said = (announceCount: number) => (
			<Surface {...base} announce="Signing key: Not a key." announceCount={announceCount} />
		);
		const { rerender } = render(said(1));
		const region = screen.getByRole("status");
		expect(spoken()).toBe("Signing key: Not a key.");
		const first = words();
		rerender(said(1));
		expect(words()).toBe(first);
		rerender(said(2));
		expect(screen.getByRole("status")).toBe(region);
		expect(spoken()).toBe("Signing key: Not a key.");
		expect(words()).not.toBe(first);
	});

	it("keeps its status in the page while the bar is away", () => {
		const { rerender } = render(<StickySaveBar {...base} isDirty={false} />);
		const status = screen.getByRole("status");
		expect(status.textContent).toBe("");
		expect(surface()).toBeNull();
		rerender(<StickySaveBar {...base} />);
		expect(screen.getByRole("status")).toBe(status);
		expect(spoken()).toBe("Unsaved changes");
		expect(surface()?.textContent).toContain("Unsaved changes");
	});

	it("keeps Save on with errors; the count is a button that saves again", () => {
		const onSave = vi.fn();
		const { rerender } = render(<StickySaveBar {...base} onSave={onSave} errorCount={1} />);
		expect(spoken()).toBe("1 field needs fixing");
		expect(save().disabled).toBe(false);
		fireEvent.click(screen.getByRole("button", { name: "1 field needs fixing" }));
		expect(onSave).toHaveBeenCalledOnce();
		rerender(<StickySaveBar {...base} errorCount={3} />);
		expect(screen.getByRole("button", { name: "3 fields need fixing" })).toBeTruthy();
		// A count that changes later is not read out again.
		expect(spoken()).toBe("1 field needs fixing");
	});

	it("reads an error found on leaving a field, and the next one", () => {
		const { rerender } = render(<StickySaveBar {...base} announce="Link: Wrong" />);
		expect(spoken()).toBe("Link: Wrong");
		rerender(<StickySaveBar {...base} announce={null} />);
		expect(spoken()).toBe("");
		rerender(<StickySaveBar {...base} announce="Link: Wrong" />);
		expect(spoken()).toBe("Link: Wrong");
		rerender(<StickySaveBar {...base} announce={null} errorCount={2} />);
		expect(spoken()).toBe("2 fields need fixing");
	});

	it("says when a save takes long, and that it failed, twice if it fails twice", () => {
		vi.useFakeTimers();
		const { rerender } = render(<StickySaveBar {...base} isSaving />);
		expect(surface()?.textContent).toContain("Saving…");
		act(() => vi.advanceTimersByTime(8_000));
		expect(spoken()).toBe("Still saving. You can keep editing.");
		expect(surface()?.textContent).toContain("Still saving. You can keep editing.");
		rerender(<StickySaveBar {...base} saveError={FAILED} />);
		expect(spoken()).toBe(FAILED.text);
		rerender(<StickySaveBar {...base} isSaving saveError={null} />);
		expect(spoken()).toBe("");
		rerender(<StickySaveBar {...base} saveError={{ ...FAILED }} />);
		expect(spoken()).toBe(FAILED.text);
		// After a failure the line still carries what comes next.
		rerender(<StickySaveBar {...base} saveError={null} announce="Link: Wrong" />);
		expect(spoken()).toBe("Link: Wrong");
	});

	it("offers another try, or only Discard when that can't work", () => {
		const onSave = vi.fn();
		const { rerender } = render(
			<StickySaveBar {...base} onSave={onSave} saveError={{ ...FAILED }} />,
		);
		const retry = screen.getByRole("button", { name: "Try again" });
		expect(describedBy(retry)).toBe(FAILED.text);
		fireEvent.click(retry);
		expect(onSave).toHaveBeenCalledOnce();
		rerender(<StickySaveBar {...base} saveError={{ ...FAILED, canRetry: false }} />);
		expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Discard"]);
		expect(surface()?.textContent).toContain(FAILED.text);
	});

	it("puts the 4.14 words in place of 'Unsaved changes'", () => {
		render(<StickySaveBar {...base} changedElsewhere />);
		expect(spoken()).toBe(CHANGED);
		expect(surface()?.textContent).toContain(CHANGED);
		expect(surface()?.textContent).not.toContain("Unsaved changes");
	});

	it("keeps the 4.14 words beside a failure, and reads them", () => {
		const { rerender } = render(<StickySaveBar {...base} saveError={FAILED} />);
		rerender(<StickySaveBar {...base} saveError={FAILED} changedElsewhere />);
		expect(surface()?.textContent).toContain(FAILED.text);
		expect(surface()?.textContent).toContain(CHANGED);
		expect(spoken()).toBe(CHANGED);
		expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
		// Both are new: both are read.
		rerender(<StickySaveBar {...base} isSaving changedElsewhere />);
		rerender(<StickySaveBar {...base} saveError={{ ...FAILED }} changedElsewhere />);
		expect(spoken()).toBe(`${FAILED.text} ${CHANGED}`);
		const deleted = { ...FAILED, canRetry: false };
		rerender(<StickySaveBar {...base} saveError={deleted} changedElsewhere />);
		expect(surface()?.textContent).not.toContain(CHANGED);
	});

	it("reads the 4.14 words when they come back after an error count or a save", () => {
		const { rerender } = render(<StickySaveBar {...base} errorCount={1} changedElsewhere />);
		expect(spoken()).toBe("1 field needs fixing");
		rerender(<StickySaveBar {...base} isSaving changedElsewhere />);
		expect(spoken()).toBe("");
		rerender(<StickySaveBar {...base} changedElsewhere />);
		expect(spoken()).toBe(CHANGED);
	});

	it("reads the same count again after it was 0", () => {
		const { rerender } = render(<StickySaveBar {...base} errorCount={1} />);
		expect(spoken()).toBe("1 field needs fixing");
		rerender(<StickySaveBar {...base} errorCount={0} />);
		expect(spoken()).toBe("");
		rerender(<StickySaveBar {...base} errorCount={1} />);
		expect(spoken()).toBe("1 field needs fixing");
	});

	it("forgets a failure that ends without a save", () => {
		const { rerender } = render(<StickySaveBar {...base} saveError={FAILED} />);
		expect(spoken()).toBe(FAILED.text);
		rerender(<StickySaveBar {...base} saveError={null} />);
		expect(spoken()).toBe("");
	});

	it("stays for a failure when nothing is unsaved", () => {
		render(<StickySaveBar {...base} isDirty={false} saveError={FAILED} />);
		expect(surface()?.textContent).toContain(FAILED.text);
		expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
	});

	it("lets its buttons wrap when they are wider than the bar", () => {
		render(<StickySaveBar {...base} saveError={{ ...FAILED, signIn: true }} />);
		const group = screen.getByRole("button", { name: "Try again" }).parentElement;
		expect(group?.classList.contains("flex-wrap")).toBe(true);
		expect(group?.classList.contains("shrink-0")).toBe(false);
	});

	it("keeps the buttons outside the box that scrolls", () => {
		const props = { ...base, saveError: FAILED, changedElsewhere: true };
		const { unmount } = render(<StickySaveBar {...props} />);
		const box = () =>
			[...document.querySelectorAll('[class*="max-h-"]')].find((element) =>
				element.textContent?.includes(FAILED.text),
			);
		expect(box()?.textContent).toContain(CHANGED);
		expect(box()?.className).toContain("short:max-h-none");
		expect(box()?.contains(screen.getByRole("button", { name: "Try again" }))).toBe(false);
		unmount();
		// The block editor's sheet scrolls as a whole instead.
		render(<SaveStatus {...props} />);
		expect(box()).toBeUndefined();
	});

	it("clears a tab bar that grows with the text", () => {
		render(<StickySaveBar {...base} />);
		// The first is the marker index.css looks for.
		expect(surface()?.className).toContain("bottom-[calc(56px");
		expect(surface()?.className).toContain("max-md:bottom-[calc(3.5rem");
	});
});

describe("a mouse press", () => {
	const signIn = { saveError: { ...FAILED, signIn: true } };
	const notice = {
		notice: { text: "Showing the other version.", action: { label: "Undo", onClick: vi.fn() } },
	};
	const targets = [
		["Discard", { errorCount: 1 }],
		["1 field needs fixing", { errorCount: 1 }],
		["Save changes", { errorCount: 1 }],
		["Try again", signIn],
		["Sign in", signIn],
		["Undo", notice],
	] as const;
	function focused(name: string, props: object) {
		const onBlur = vi.fn();
		render(
			<>
				<input aria-label="Title" onBlur={onBlur} />
				<SaveStatus {...base} {...props} />
			</>,
		);
		const field = screen.getByLabelText("Title");
		const button =
			name === "Sign in"
				? screen.getByRole("link", { name: /^Sign in/ })
				: screen.getByRole("button", { name });
		field.focus();
		return { field, button, onBlur };
	}

	it.each(targets)(
		"on %s leaves the field on release, so its error can't move the button before",
		(name, props) => {
			const { button, onBlur } = focused(name, props);
			// False: the press does not move focus.
			expect(fireEvent.mouseDown(button)).toBe(false);
			expect(onBlur).not.toHaveBeenCalled();
			fireEvent.mouseUp(button);
			expect(onBlur).toHaveBeenCalledOnce();
			expect(document.activeElement).toBe(button);
		},
	);

	it.each(targets)(
		"that began in the field keeps focus there when let go over %s",
		(name, props) => {
			const { field, button, onBlur } = focused(name, props);
			fireEvent.mouseUp(button);
			// A press on the button that ended elsewhere, or whose release never came, is over.
			fireEvent.mouseDown(button);
			fireEvent.mouseUp(document.body);
			fireEvent.mouseUp(button);
			fireEvent.mouseDown(button);
			fireEvent.mouseDown(field);
			fireEvent.mouseUp(button);
			expect(onBlur).not.toHaveBeenCalled();
			expect(document.activeElement).toBe(field);
		},
	);
});

describe("SaveStatus", () => {
	it("mutes the outcome line and ties it to Save, until something replaces it", () => {
		const props = { ...base, idleText: "Saving updates your page." };
		const { rerender } = render(<SaveStatus {...props} />);
		const line = screen.getByText("Saving updates your page.");
		expect(line.classList.contains("text-muted-foreground")).toBe(true);
		expect(save().getAttribute("aria-describedby")).toBe(line.id);
		rerender(<SaveStatus {...props} saveError={FAILED} />);
		const retry = screen.getByRole("button", { name: "Try again" });
		expect(retry.getAttribute("aria-describedby")).not.toBe(line.id);
		expect(describedBy(retry)).toBe(FAILED.text);
		expect(document.querySelector(".text-muted-foreground")).toBeNull();
	});

	it("draws a second way to save", () => {
		const onSave = vi.fn();
		const onClick = vi.fn();
		const props = {
			...base,
			onSave,
			action: { label: "Save and add to page", shortLabel: "Save and add", onClick },
		};
		const { rerender } = render(<SaveStatus {...props} />);
		const second = () => screen.getByRole("button", { name: "Save and add to page" });
		fireEvent.click(second());
		expect(onClick).toHaveBeenCalledOnce();
		expect(onSave).not.toHaveBeenCalled();
		fireEvent.keyDown(document.body, { key: "s", metaKey: true });
		expect(onSave).toHaveBeenCalledOnce();
		expect(onClick).toHaveBeenCalledOnce();

		second().focus();
		rerender(<SaveStatus {...props} isSaving />);
		expect(second().getAttribute("aria-disabled")).toBe("true");
		expect(document.activeElement).toBe(second());
		rerender(<SaveStatus {...props} saveError={{ ...FAILED, canRetry: false }} />);
		expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Discard"]);
	});

	it("shows idleText also when clean, with Save and no Discard", () => {
		render(<SaveStatus {...base} isDirty={false} idleText="Saving updates your page." />);
		expect(screen.getByText("Saving updates your page.")).toBeTruthy();
		expect(save()).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
	});

	it("shows a notice and its button in place of idleText, and reads it", () => {
		const onClick = vi.fn();
		const notice = { text: "Showing the other version.", action: { label: "Undo", onClick } };
		render(<SaveStatus {...base} idleText="Saving updates your page." notice={notice} />);
		expect(spoken()).toBe("Showing the other version.");
		expect(screen.queryByText("Saving updates your page.")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		expect(onClick).toHaveBeenCalledOnce();
	});

	it("puts a Sign in link that opens a new tab before the buttons", () => {
		render(<SaveStatus {...base} saveError={{ ...FAILED, signIn: true }} />);
		const link = screen.getByRole("link", { name: /^Sign in ?\(opens in new tab\)$/ });
		expect(link.getAttribute("href")).toBe("/admin/login?tab=1");
		expect(link.getAttribute("target")).toBe("_blank");
		const discard = screen.getByRole("button", { name: "Discard" });
		expect(link.compareDocumentPosition(discard)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	});
});

describe("Cmd+S and Ctrl+S", () => {
	const press = (init: KeyboardEventInit) =>
		fireEvent.keyDown(document.body, { key: "s", ...init });

	it("saves while there are changes, once at a time", () => {
		const onSave = vi.fn();
		const { rerender } = render(<StickySaveBar {...base} onSave={onSave} />);
		// False: the browser's own dialog was stopped.
		expect(press({ metaKey: true })).toBe(false);
		expect(press({ ctrlKey: true })).toBe(false);
		expect(onSave).toHaveBeenCalledTimes(2);
		rerender(<StickySaveBar {...base} onSave={onSave} isSaving />);
		press({ metaKey: true });
		rerender(<StickySaveBar {...base} onSave={onSave} isDirty={false} />);
		press({ metaKey: true });
		press({});
		expect(onSave).toHaveBeenCalledTimes(2);
	});

	it("tries again after a failure when nothing is unsaved", () => {
		const onSave = vi.fn();
		const props = { ...base, onSave, isDirty: false };
		const { rerender } = render(<StickySaveBar {...props} saveError={FAILED} />);
		expect(press({ ctrlKey: true })).toBe(false);
		expect(onSave).toHaveBeenCalledOnce();
		rerender(<StickySaveBar {...props} saveError={{ ...FAILED, canRetry: false }} />);
		expect(press({ ctrlKey: true })).toBe(false);
		expect(onSave).toHaveBeenCalledOnce();
	});

	it("stays out of the way of a dialog on top, but works inside its own", () => {
		const onSave = vi.fn();
		const { rerender } = render(
			<>
				<StickySaveBar {...base} onSave={onSave} />
				<div role="dialog" />
			</>,
		);
		press({ metaKey: true });
		expect(onSave).not.toHaveBeenCalled();
		rerender(
			<div role="dialog">
				<SaveStatus {...base} onSave={onSave} />
			</div>,
		);
		press({ metaKey: true });
		expect(onSave).toHaveBeenCalledOnce();
	});
});

it("publishes its height, and gives focus back to the field when it leaves", async () => {
	const height = () => document.body.style.getPropertyValue("--save-bar-height");
	const page = (isDirty: boolean) => (
		<main id="main-content" tabIndex={-1}>
			<input aria-label="Title" />
			<StickySaveBar {...base} isDirty={isDirty} />
		</main>
	);
	const { rerender } = render(page(true));
	const bar = surface();
	if (!bar) throw new Error("no bar");
	bar.getBoundingClientRect = () => ({ top: 600, right: 380, height: 57.6 }) as DOMRect;
	fireEvent.scroll(window);
	expect(height()).toBe("58px");

	screen.getByLabelText("Title").focus();
	save().focus();
	await act(async () => rerender(page(false)));
	expect(height()).toBe("");
	expect(document.activeElement).toBe(screen.getByLabelText("Title"));
});

it("gives focus to the page when the field before it can't take it", async () => {
	const page = (isDirty: boolean) => (
		<main id="main-content" tabIndex={-1}>
			<input aria-label="Title" disabled={!isDirty} />
			<StickySaveBar {...base} isDirty={isDirty} />
		</main>
	);
	const { rerender } = render(page(true));
	screen.getByLabelText("Title").focus();
	save().focus();
	await act(async () => rerender(page(false)));
	expect(document.activeElement?.id).toBe("main-content");
});

describe.each([
	["StickySaveBar", StickySaveBar],
	["SaveStatus", SaveStatus],
])("when Save goes away in %s", (_, Surface) => {
	const page = (props: object) => (
		<>
			<input aria-label="Title" />
			<Surface {...base} {...props} />
		</>
	);
	const fail = async (focused: () => HTMLElement) => {
		const { rerender } = render(page({}));
		focused().focus();
		rerender(page({ isSaving: true }));
		rerender(page({ saveError: { ...FAILED, canRetry: false } }));
		await act(async () => {});
	};

	it("gives the focus to Discard", async () => {
		await fail(save);
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Discard" }));
	});

	it("leaves a focus that is in a field", async () => {
		await fail(() => screen.getByLabelText("Title"));
		expect(document.activeElement).toBe(screen.getByLabelText("Title"));
	});
});

it("reports how far it reaches up the screen while it shows, so toasts clear it", () => {
	const reach = () => document.body.style.getPropertyValue("--save-bar-reach");
	const props = { isSaving: false, onSave: vi.fn(), onDiscard: vi.fn() };
	const { rerender } = render(<StickySaveBar {...props} isDirty />);
	expect(reach()).toBe("16px"); // jsdom lays everything out at 0: no room above
	const bar = screen.getByRole("button", { name: "Discard" }).closest(".sticky") as HTMLElement;
	bar.getBoundingClientRect = () => ({ top: window.innerHeight - 120 }) as DOMRect;
	fireEvent.scroll(window);
	expect(reach()).toBe("120px");
	rerender(<StickySaveBar {...props} isDirty={false} />);
	expect(reach()).toBe("");
});

it("follows the bar when a render moves it and leaves toasts alone when it is clear of them", () => {
	const reach = () => document.body.style.getPropertyValue("--save-bar-reach");
	const width = vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1440);
	const props = { isDirty: true, isSaving: false, onSave: vi.fn(), onDiscard: vi.fn() };
	const { rerender } = render(<StickySaveBar {...props} />);
	const bar = screen.getByRole("button", { name: "Discard" }).closest(".sticky") as HTMLElement;
	const move = (top: number, right: number) => {
		bar.getBoundingClientRect = () => ({ top, right }) as DOMRect;
		rerender(<StickySaveBar {...props} />);
	};
	move(window.innerHeight - 430, 1200);
	expect(reach()).toBe("430px");
	move(window.innerHeight - 430, 1061); // 1px into the 356px toast, 24px from the edge
	expect(reach()).toBe("430px");
	move(window.innerHeight - 430, 1060);
	expect(reach()).toBe("16px");
	move(100, 1400); // scrolled up: no toast fits above it
	expect(reach()).toBe("16px");
	move(window.innerHeight + 40, 1400); // scrolled out below
	expect(reach()).toBe("16px");
	width.mockRestore();
});

it("watches its form column, whose late changes do not render the bar", () => {
	const observed: Element[] = [];
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe = (el: Element) => observed.push(el);
			disconnect = vi.fn();
		},
	);
	const { container } = render(
		<StickySaveBar isDirty isSaving={false} onSave={vi.fn()} onDiscard={vi.fn()} />,
	);
	const bar = container.querySelector("[data-save-surface]");
	expect(observed).toEqual([document.body, bar, container]);
	vi.unstubAllGlobals();
});

it("puts Sign in first while signed out, and Try again first once the session is back", () => {
	act(() => setSignedOut(true));
	render(<StickySaveBar {...base} saveError={{ ...FAILED, signIn: true }} />);
	const isFilled = (element: Element) => element.classList.contains("bg-primary");
	const link = screen.getByRole("link", { name: /^Sign in/ });
	const again = screen.getByRole("button", { name: "Try again" });
	expect([isFilled(link), isFilled(again)]).toEqual([true, false]);
	act(() => setSignedOut(false));
	expect([isFilled(link), isFilled(again)]).toEqual([false, true]);
});

describe("a window with no room for the bar", () => {
	const styled = (header: number, bar: number, height: number) => {
		vi.stubGlobal("innerHeight", height);
		vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
			this: HTMLElement,
		) {
			return this.tagName === "HEADER" ? header : bar;
		});
		const style = document.createElement("style");
		style.textContent =
			"html{font-size:32px}header{position:sticky}[data-save-surface]{position:sticky;bottom:120px}[data-save-surface][data-in-flow]{position:static}";
		document.head.appendChild(style);
		return () => style.remove();
	};
	const page = (props = {}) => (
		<>
			<header />
			<StickySaveBar {...base} {...props} />
		</>
	);
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it.each([
		// At 200% text, 5rem of the form is 160px.
		["floats at 390x844", 129, 422, 844, false],
		["scrolls with the page at 320x568", 193, 314, 568, true],
		["scrolls with the page when a notice makes the header taller", 306, 490, 844, true],
	])("%s", (_name, header, bar, height, isInFlow) => {
		const clean = styled(header, bar, height);
		render(page());
		expect(surface()?.hasAttribute("data-in-flow")).toBe(isInFlow);
		clean();
	});

	it.each([
		// At 200% text, 10rem of the sheet's scrolling box is 320px: 294 - 209 is far less.
		["scrolls with the fields of a sheet at 320x568", 294, 209, true],
		["floats in a sheet with room", 650, 209, false],
	])("%s", (_name, box, bar, isInFlow) => {
		// The window has room in both.
		const clean = styled(0, bar, 2000);
		vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(box);
		render(
			<div role="dialog" aria-label="Edit link">
				<div>{page()}</div>
			</div>,
		);
		expect(surface()?.hasAttribute("data-in-flow")).toBe(isInFlow);
		clean();
	});

	it("brings a failure into view under the header", () => {
		const scrollBy = vi.fn();
		vi.stubGlobal("scrollBy", scrollBy);
		const clean = styled(193, 314, 568);
		const { rerender } = render(page());
		const bar = surface() as HTMLElement;
		bar.getBoundingClientRect = () => ({ top: 900, bottom: 1214 }) as DOMRect;
		expect(scrollBy).not.toHaveBeenCalled();
		rerender(page({ saveError: FAILED }));
		expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 699, behavior: "instant" });
		// Typing renders the page again, and Branding then makes the same failure anew.
		rerender(page({ saveError: { ...FAILED } }));
		expect(scrollBy).toHaveBeenCalledOnce();
		clean();
	});

	describe("with the on-screen keyboard", () => {
		const root = document.documentElement;
		const keyboard = (isOpen: boolean) =>
			act(async () => {
				root.toggleAttribute("data-keyboard", isOpen);
				await new Promise((resolve) => setTimeout(resolve, 10));
			});
		afterEach(() => root.removeAttribute("data-keyboard"));

		it.each([
			["was scrolled to", 900, 1],
			["was in view", 210, 0],
		])(
			"leaves the page alone when it closes after a failure that %s",
			async (_name, top, calls) => {
				const scrollBy = vi.fn();
				vi.stubGlobal("scrollBy", scrollBy);
				const clean = styled(193, 230, 568);
				const { rerender } = render(page());
				const bar = surface() as HTMLElement;
				const place = (at: number) => {
					bar.getBoundingClientRect = () => ({ top: at, bottom: at + 230 }) as DOMRect;
				};
				place(top);
				rerender(page({ saveError: FAILED }));
				expect(scrollBy).toHaveBeenCalledTimes(calls);

				// The person scrolls up to a field and corrects it.
				place(900);
				await keyboard(true);
				expect(bar.hasAttribute("data-in-flow")).toBe(false);
				await keyboard(false);
				expect(bar.hasAttribute("data-in-flow")).toBe(true);
				expect(scrollBy).toHaveBeenCalledTimes(calls);

				// The next failure counts again, also with the same words.
				rerender(page({ isSaving: true }));
				rerender(page({ saveError: FAILED }));
				expect(scrollBy).toHaveBeenCalledTimes(calls + 1);
				clean();
			},
		);
	});

	it("brings a failure into view when a taller header takes the room after it", () => {
		const scrollBy = vi.fn();
		vi.stubGlobal("scrollBy", scrollBy);
		const cleanFirst = styled(129, 422, 844);
		const { rerender } = render(page({ saveError: FAILED }));
		const bar = surface() as HTMLElement;
		bar.getBoundingClientRect = () => ({ top: 900, bottom: 1322 }) as DOMRect;
		expect(scrollBy).not.toHaveBeenCalled();
		cleanFirst();
		vi.restoreAllMocks();
		const clean = styled(306, 422, 844);
		rerender(page({ saveError: FAILED }));
		expect(scrollBy).toHaveBeenCalledOnce();
		clean();
	});
});

it("prevents discarding while the pending save can still change the baseline", () => {
	const onDiscard = vi.fn();
	const props = { isDirty: true, isSaving: true, onSave: vi.fn(), onDiscard };
	const { rerender } = render(<StickySaveBar {...props} />);
	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	expect(onDiscard).not.toHaveBeenCalled();
	rerender(<StickySaveBar {...props} isSaving={false} />);
	fireEvent.click(screen.getByRole("button", { name: "Discard" }));
	expect(onDiscard).toHaveBeenCalledOnce();
});
