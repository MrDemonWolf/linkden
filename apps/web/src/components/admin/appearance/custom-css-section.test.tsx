import { getContrastRatio } from "@linkden/ui/color-contrast";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { CUSTOM_CSS_ERROR_ID, CustomCssSection, READABLE_SYNTAX } from "./custom-css-section";

const mocks = vi.hoisted(() => {
	let release = () => {};
	const doc = { text: "" };
	return {
		ready: new Promise<void>((resolve) => {
			release = resolve;
		}),
		release: () => release(),
		defineHighlight: vi.fn((_specs: object[]) => ({})),
		createState: vi.fn((config) => config),
		doc,
		dispatch: vi.fn((spec: { changes?: { insert: string } }) => {
			if (spec.changes) doc.text = spec.changes.insert;
		}),
		/** The editor's own change listener, captured to stand in for typing. */
		listener: { current: (_update: { docChanged: boolean }) => {} },
		handlers: { current: { blur: () => {} } },
		attributes: vi.fn((_attributes: () => Record<string, string>) => ({})),
	};
});

vi.mock("@codemirror/view", async () => {
	await mocks.ready;
	return {
		EditorView: class {
			static theme = () => ({});
			static updateListener = {
				of: (listener: typeof mocks.listener.current) => {
					mocks.listener.current = listener;
					return {};
				},
			};
			static domEventHandlers = (handlers: typeof mocks.handlers.current) => {
				mocks.handlers.current = handlers;
				return {};
			};
			static contentAttributes = { of: mocks.attributes };
			static lineWrapping = {};
			state = { doc: { toString: () => mocks.doc.text } };
			dispatch = mocks.dispatch;
			destroy = vi.fn();
		},
		keymap: { of: () => ({}) },
		lineNumbers: () => ({}),
		highlightActiveLine: () => ({}),
		highlightActiveLineGutter: () => ({}),
		drawSelection: () => ({}),
	};
});
vi.mock("@codemirror/state", () => ({ EditorState: { create: mocks.createState } }));
vi.mock("@codemirror/lang-css", () => ({ css: () => ({}) }));
vi.mock("@codemirror/theme-one-dark", () => ({
	oneDarkTheme: {},
	oneDarkHighlightStyle: {
		specs: [
			{ tag: "comment", color: "#7d8799" },
			{ tag: "string", color: "#98c379" },
			{ tag: "strong" },
		],
	},
}));
vi.mock("@codemirror/commands", () => ({
	defaultKeymap: [],
	historyKeymap: [],
	history: () => ({}),
}));
vi.mock("@codemirror/language", () => ({
	syntaxHighlighting: () => ({}),
	HighlightStyle: { define: mocks.defineHighlight },
	bracketMatching: () => ({}),
}));
vi.mock("@codemirror/autocomplete", () => ({ closeBrackets: () => ({}), closeBracketsKeymap: [] }));
afterEach(cleanup);

it("uses the latest CSS after chunks load and opens advanced controls for an error", async () => {
	const onChange = vi.fn();
	const { rerender } = render(<CustomCssSection customCss="" onCustomCssChange={onChange} />);
	expect(screen.queryByText("Loading editor…")).toBeNull();
	expect(
		screen.getByRole("button", { name: "Edit custom CSS" }).getAttribute("aria-expanded"),
	).toBe("false");
	// Mounted while the chunks are still loading, so the next props arrive late.
	fireEvent.click(screen.getByRole("button", { name: "Edit custom CSS" }));
	expect(screen.getByText("Loading editor…")).toBeTruthy();
	rerender(
		<CustomCssSection
			customCss=".ld-page { color: red; }"
			onCustomCssChange={onChange}
			error="Shorten this"
			open
		/>,
	);
	expect(
		screen.getByRole("button", { name: "Edit custom CSS" }).getAttribute("aria-expanded"),
	).toBe("true");
	mocks.release();
	await waitFor(() =>
		expect(mocks.createState).toHaveBeenCalledWith(
			expect.objectContaining({ doc: ".ld-page { color: red; }" }),
		),
	);
	expect(mocks.attributes.mock.calls[0]?.[0]()).toEqual({
		"aria-label": "Custom CSS",
		"aria-invalid": "true",
		"aria-describedby": `custom-css-help ${CUSTOM_CSS_ERROR_ID}`,
	});
	// The help and the error are both on screen.
	expect(document.getElementById("custom-css-help")?.textContent).toContain(
		"To remove all of it, clear the box and save.",
	);
	expect(document.getElementById(CUSTOM_CSS_ERROR_ID)?.textContent).toBe("Shorten this");
	// Tab alone leaves the box.
	expect(screen.queryByText(/Press Escape/)).toBeNull();
	expect(onChange).not.toHaveBeenCalled();
});

it("keeps the help on screen and the list of names closed until it is opened", () => {
	render(<CustomCssSection customCss="a" onCustomCssChange={vi.fn()} />);
	expect(screen.getByText(/^For people who write CSS\./)).toBeTruthy();
	// The page's policy has `font-src 'self' data:`, and `https:` for images.
	expect(screen.getByText(/^Saving takes out @import and data: addresses\./).textContent).toBe(
		"Saving takes out @import and data: addresses. Fonts from other sites don't load. Images from other sites load on your page, but not in the preview.",
	);
	const names = screen.getByRole("button", { name: "Class names and variables" });
	expect(names.getAttribute("aria-expanded")).toBe("false");
	fireEvent.click(names);
	expect(screen.getByText(".ld-page").tagName).toBe("DT");
	expect(screen.getByRole("heading", { name: "Theme colors" })).toBeTruthy();
	expect(screen.getByText(/^Use one like this: var\(--ld-primary\)\./)).toBeTruthy();
});

it("says when the preview leaves the CSS out", () => {
	const css = (customCss: string) => (
		<CustomCssSection customCss={customCss} onCustomCssChange={vi.fn()} open />
	);
	const said = () => screen.getAllByRole("status").map((status) => status.textContent);
	const text =
		"A brace, a quote or a comment isn't closed, or there is an extra }. The preview leaves out all your CSS, but your page will use it once you save.";
	const { rerender } = render(css(".a{color:red"));
	expect(said()).toContain(text);
	expect(document.querySelector("[data-slot=css-editor].border-destructive")).toBeNull();
	// The last is over the limit: the preview cuts it mid-rule, and the field's own error speaks.
	for (const fine of [".a{color:red}", "", "  ", ".a{color:red}".repeat(1539)]) {
		rerender(css(fine));
		expect(said()).not.toContain(text);
	}
});

it("gives a plain text box when the code editor takes over 8 seconds", async () => {
	vi.useFakeTimers();
	try {
		const onChange = vi.fn();
		const onBlur = vi.fn();
		render(<CustomCssSection customCss="a" onCustomCssChange={onChange} onBlur={onBlur} />);
		// Nothing awaited yet, so the chunks have not arrived.
		act(() => vi.advanceTimersByTime(8000));
		const box = screen.getByRole("textbox", { name: "Custom CSS" });
		expect(box.getAttribute("aria-describedby")).toBe("custom-css-help");
		expect(
			screen.getByText(
				"The code editor didn't load, so this is a plain text box. Your CSS still saves.",
			),
		).toBeTruthy();
		fireEvent.change(box, { target: { value: "ab" } });
		expect(onChange).toHaveBeenCalledWith("ab");
		fireEvent.blur(box);
		expect(onBlur).toHaveBeenCalled();
	} finally {
		vi.useRealTimers();
	}
});

it("sends a burst of keystrokes as one change, and flushes it on blur", async () => {
	const onChange = vi.fn();
	mocks.release();
	mocks.doc.text = "a";
	render(<CustomCssSection customCss="a" onCustomCssChange={onChange} />);
	await waitFor(() => expect(screen.queryByText("Loading editor…")).toBeNull());

	vi.useFakeTimers();
	try {
		for (const text of ["ab", "abc", "abcd"]) {
			mocks.doc.text = text;
			mocks.listener.current({ docChanged: true });
		}
		expect(onChange).not.toHaveBeenCalled();
		act(() => vi.advanceTimersByTime(100));
		expect(onChange.mock.calls).toEqual([["abcd"]]);

		mocks.doc.text = "abcde";
		mocks.listener.current({ docChanged: true });
		mocks.handlers.current.blur();
		expect(onChange).toHaveBeenLastCalledWith("abcde");
	} finally {
		vi.useRealTimers();
	}
});

it("keeps newer text when an older edit renders late, and still applies a discard", async () => {
	mocks.release();
	mocks.doc.text = "";
	const type = (text: string) => {
		mocks.doc.text = text;
		mocks.listener.current({ docChanged: true });
		mocks.handlers.current.blur(); // hand it over now instead of after the throttle
	};
	let setCss = (_css: string) => {};
	function Page() {
		const [css, set] = useState("");
		setCss = set;
		// "ab" is on screen but the editor's effects have not run: type more now.
		useLayoutEffect(() => {
			if (css === "ab") type("abc");
		}, [css]);
		return <CustomCssSection customCss={css} onCustomCssChange={set} />;
	}
	render(<Page />);
	fireEvent.click(screen.getByRole("button", { name: "Edit custom CSS" }));
	await waitFor(() => expect(screen.queryByText("Loading editor…")).toBeNull());
	mocks.dispatch.mockClear();

	act(() => type("ab"));
	expect(mocks.doc.text).toBe("abc");
	// An empty dispatch only redraws the error state, and may still be on its way from loading.
	expect(mocks.dispatch).not.toHaveBeenCalledWith(
		expect.objectContaining({ changes: expect.anything() }),
	);

	// Discard goes back to a value the editor itself sent earlier.
	act(() => type("a"));
	act(() => type("abcd"));
	act(() => setCss("a"));
	expect(mocks.doc.text).toBe("a");
	act(() => setCss(""));
	expect(mocks.doc.text).toBe("");
});

it("lightens the One Dark colors that are hard to read, on the active line too", async () => {
	mocks.release();
	render(<CustomCssSection customCss="a" onCustomCssChange={vi.fn()} />);
	await waitFor(() =>
		expect(mocks.defineHighlight).toHaveBeenCalledWith([
			{ tag: "comment", color: READABLE_SYNTAX["#7d8799"] },
			{ tag: "string", color: "#98c379" },
			{ tag: "strong" },
		]),
	);

	const { oneDarkHighlightStyle } = await vi.importActual<
		typeof import("@codemirror/theme-one-dark")
	>("@codemirror/theme-one-dark");
	// --code-surface under the 5% active-line tint, as the browser paints it.
	const activeLine = "#2e323b";
	const colors = oneDarkHighlightStyle.specs.flatMap((spec) => (spec.color ? [spec.color] : []));
	expect(colors.length).toBeGreaterThan(5);
	for (const color of colors) {
		const shown = READABLE_SYNTAX[color] ?? color;
		expect(getContrastRatio(shown, activeLine), shown).toBeGreaterThanOrEqual(4.5);
	}
});
