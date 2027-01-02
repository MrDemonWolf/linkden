import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StickySaveBar } from "@/components/admin/sticky-save-bar";
import { useKeyboardInset } from "../use-keyboard-inset";

const root = document.documentElement;
const inset = () => root.style.getPropertyValue("--keyboard-inset");
const isOpen = () => root.hasAttribute("data-keyboard");
const isTight = () => root.hasAttribute("data-keyboard-tight");

let viewport: EventTarget & { height: number; offsetTop: number; scale: number };
const scrollIntoView = vi.fn();

function Page({ children }: { children?: React.ReactNode }) {
	useKeyboardInset();
	return (
		<>
			<input aria-label="Title" />
			<button type="button">Other</button>
			{children}
		</>
	);
}

/** The keyboard or a zoom changes what is seen of the page. */
const see = (height: number, more: { scale?: number; innerHeight?: number } = {}) =>
	act(async () => {
		Object.assign(viewport, { height, scale: more.scale ?? 1 });
		if (more.innerHeight) window.innerHeight = more.innerHeight;
		viewport.dispatchEvent(new Event("resize"));
		await vi.advanceTimersByTimeAsync(50);
	});
const focusField = () => act(() => screen.getByLabelText("Title").focus());

/** jsdom has no layout, so a surface says how tall it is itself. */
const surface = (height: number) => (element: HTMLElement | null) => {
	if (element) Object.defineProperty(element, "offsetHeight", { value: height });
};

beforeEach(() => {
	vi.useFakeTimers();
	window.innerHeight = 844;
	window.innerWidth = 390;
	viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
	vi.stubGlobal("visualViewport", viewport);
	vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("coarse") }));
	scrollIntoView.mockClear();
	Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("--keyboard-inset", () => {
	it.each([
		["a keyboard", 500, 1, "344px"],
		["a browser toolbar", 780, 1, "0px"],
		["pinch zoom", 500, 2, "0px"],
	])("measures %s", async (_name, height, scale, expected) => {
		render(<Page />);
		await see(height, { scale });
		expect(inset()).toBe(expected);
	});
});

describe("data-keyboard", () => {
	it("needs both the keyboard and a text field with focus", async () => {
		render(<Page />);
		await see(500);
		expect(isOpen()).toBe(false);
		focusField();
		expect(isOpen()).toBe(true);
		act(() => screen.getByRole("button", { name: "Other" }).focus());
		// The layout holds still while a tap on a button lands.
		expect(isOpen()).toBe(true);
		act(() => vi.advanceTimersByTime(200));
		expect(isOpen()).toBe(false);
	});

	it("notices Android, where the page itself gets shorter", async () => {
		render(<Page />);
		focusField();
		await see(500, { innerHeight: 500 });
		expect(inset()).toBe("0px");
		expect(isOpen()).toBe(true);
	});

	it("does not take a turned phone for a keyboard", async () => {
		render(<Page />);
		focusField();
		window.innerWidth = 844;
		await see(390, { innerHeight: 390 });
		expect(isOpen()).toBe(false);
	});
});

describe("data-keyboard-tight", () => {
	const Bar = ({ height }: { height: number }) => (
		<div data-save-surface="" ref={surface(height)} />
	);

	it("is set when a save surface leaves too little room, and shows the field", async () => {
		render(
			<Page>
				<Bar height={120} />
			</Page>,
		);
		focusField();
		await see(500);
		expect(isTight()).toBe(false);
		scrollIntoView.mockClear();
		await see(270);
		expect(isTight()).toBe(true);
		expect(scrollIntoView).toHaveBeenCalled();
		await see(844);
		expect(isTight()).toBe(false);
	});

	it("measures again when a surface arrives and when it leaves", async () => {
		const { rerender } = render(<Page />);
		focusField();
		await see(270);
		expect(isTight()).toBe(false);
		await act(async () =>
			rerender(
				<Page>
					<Bar height={120} />
				</Page>,
			),
		);
		expect(isTight()).toBe(true);
		await act(async () => rerender(<Page />));
		expect(isTight()).toBe(false);
	});

	it("counts only the footer of an open sheet", async () => {
		render(
			<Page>
				<Bar height={200} />
				<div role="dialog">
					<Bar height={60} />
				</div>
			</Page>,
		);
		focusField();
		await see(300);
		expect(isTight()).toBe(false);
	});

	it("finds the save bar, whose height then stops counting", async () => {
		const { container } = render(
			<Page>
				<StickySaveBar isDirty isSaving={false} onSave={vi.fn()} onDiscard={vi.fn()} />
			</Page>,
		);
		const bar = container.querySelector<HTMLElement>("[data-save-surface]");
		if (!bar) throw new Error("the bar has no data-save-surface");
		surface(130)(bar);
		bar.getBoundingClientRect = () => ({ top: 700, right: 380, height: 130 }) as DOMRect;
		focusField();
		await see(500);
		const height = () => document.body.style.getPropertyValue("--save-bar-height");
		act(() => {
			window.dispatchEvent(new Event("resize"));
		});
		expect(height()).toBe("130px");
		await see(270);
		expect(isTight()).toBe(true);
		expect(height()).toBe("0px");
	});
});

describe("the focused field", () => {
	const at = (top: number, height: number) => (element: HTMLElement | null) => {
		if (!element) return;
		element.getBoundingClientRect = () => ({ top, height, bottom: top + height }) as DOMRect;
	};

	it("shows the second field with its error, and leaves a field in view alone", async () => {
		render(
			<Page>
				<div data-slot="form-field" ref={at(100, 80)}>
					<input aria-label="One" ref={at(120, 40)} />
				</div>
				<div data-slot="form-field" ref={at(360, 90)}>
					<input aria-label="Two" ref={at(380, 40)} />
				</div>
				<div
					data-save-surface=""
					ref={(element) => {
						at(428, 64)(element);
						surface(64)(element);
					}}
				/>
			</Page>,
		);
		act(() => screen.getByLabelText("One").focus());
		await see(500);
		expect(isTight()).toBe(false);
		expect(scrollIntoView).not.toHaveBeenCalled();
		act(() => screen.getByLabelText("Two").focus());
		await act(() => vi.advanceTimersByTimeAsync(50));
		expect(scrollIntoView).toHaveBeenCalledOnce();
		expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByLabelText("Two").parentElement);
	});

	it("follows a keyboard that grows, but not a field the person scrolled away", async () => {
		render(
			<Page>
				<div data-slot="form-field" data-testid="group" ref={at(540, 70)}>
					<input aria-label="One" ref={at(560, 40)} />
				</div>
			</Page>,
		);
		act(() => screen.getByLabelText("One").focus());
		await see(680);
		expect(scrollIntoView).not.toHaveBeenCalled();
		await see(500);
		expect(scrollIntoView).toHaveBeenCalledOnce();
		await see(680);
		at(900, 40)(screen.getByLabelText("One"));
		at(880, 70)(screen.getByTestId("group"));
		await see(500);
		expect(scrollIntoView).toHaveBeenCalledOnce();
	});

	it("follows a keyboard that grows on Android, where the page gets shorter", async () => {
		render(
			<Page>
				<input aria-label="One" ref={at(560, 40)} />
			</Page>,
		);
		act(() => screen.getByLabelText("One").focus());
		await see(680, { innerHeight: 680 });
		expect(scrollIntoView).not.toHaveBeenCalled();
		await see(500, { innerHeight: 500 });
		expect(scrollIntoView).toHaveBeenCalledOnce();
	});

	it("counts an alert dialog as the dialog, not the page's bar behind it", async () => {
		const field = (top: number) => (
			<Page>
				<div
					data-save-surface=""
					ref={(element) => {
						at(300, 64)(element);
						surface(64)(element);
					}}
				/>
				<div role="alertdialog" ref={at(20, 440)}>
					<h2 ref={at(40, 60)}>Delete all content?</h2>
					<div data-slot="form-field" ref={at(top, 70)}>
						<input aria-label="One" ref={at(top + 20, 40)} />
					</div>
				</div>
			</Page>
		);
		const { unmount } = render(field(320));
		act(() => screen.getByLabelText("One").focus());
		await see(500);
		expect(scrollIntoView).not.toHaveBeenCalled();
		unmount();
		await see(844);
		// Under the title of the dialog.
		render(field(80));
		act(() => screen.getByLabelText("One").focus());
		await see(500);
		expect(scrollIntoView).toHaveBeenCalledOnce();
	});
});

describe("Tab to a text field", () => {
	const at = (top: number, height: number) => (element: HTMLElement | null) => {
		if (!element) return;
		element.getBoundingClientRect = () => ({ top, height, bottom: top + height }) as DOMRect;
	};
	const reach = (top: number, height: number, key: object = { key: "Tab" }) => {
		render(
			<Page>
				<textarea aria-label="Text" ref={at(top, height)} />
				<div data-save-surface="" ref={at(700, 64)} />
			</Page>,
		);
		const field = screen.getByLabelText("Text");
		act(() => field.focus());
		// Focus alone may come from a mouse press.
		expect(scrollIntoView).not.toHaveBeenCalled();
		fireEvent.keyUp(field, key);
		return field;
	};

	it("brings it out from behind the save bar", () => {
		const field = reach(690, 44);
		expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
		expect(scrollIntoView.mock.contexts[0]).toBe(field);
	});

	it("leaves a dialog's field alone: the page's bar is under the dialog", () => {
		render(
			<Page>
				<div role="dialog">
					<textarea aria-label="Text" ref={at(690, 44)} />
				</div>
				<div data-save-surface="" ref={at(700, 64)} />
			</Page>,
		);
		const field = screen.getByLabelText("Text");
		act(() => field.focus());
		fireEvent.keyUp(field, { key: "Tab" });
		expect(scrollIntoView).not.toHaveBeenCalled();
	});

	it.each([
		["a field above the bar", 600, 44, undefined],
		["a field taller than the window", 100, 900, undefined],
		["another key", 690, 44, { key: "a" }],
		["a change of browser tab", 690, 44, { key: "Tab", ctrlKey: true }],
	])("leaves %s alone", (_name, top, height, key) => {
		reach(top, height, key);
		expect(scrollIntoView).not.toHaveBeenCalled();
	});
});

describe("clean up", () => {
	it("clears its marks on unmount", async () => {
		const { unmount } = render(<Page />);
		focusField();
		await see(500);
		unmount();
		expect([inset(), isOpen(), isTight()]).toEqual(["", false, false]);
	});

	it("keeps the marks while another user is mounted", async () => {
		const add = vi.spyOn(viewport, "addEventListener");
		const remove = vi.spyOn(viewport, "removeEventListener");
		const { rerender } = render(
			<>
				<Page key="a" />
				<Second key="b" />
			</>,
		);
		expect(add).toHaveBeenCalledTimes(2);
		focusField();
		await see(500);
		rerender(<Page key="a" />);
		expect([inset(), isOpen()]).toEqual(["344px", true]);
		expect(remove).not.toHaveBeenCalled();
		rerender(<p>gone</p>);
		expect([inset(), isOpen()]).toEqual(["", false]);
		expect(remove).toHaveBeenCalledTimes(2);
	});

	it("does nothing without visualViewport", () => {
		vi.stubGlobal("visualViewport", null);
		render(<Page />);
		focusField();
		expect([inset(), isOpen()]).toEqual(["", false]);
	});
});

function Second() {
	useKeyboardInset();
	return null;
}
