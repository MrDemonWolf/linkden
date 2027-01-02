import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormField } from "@/components/ui/form-field";
import type * as AfterPress from "@/lib/after-press";
import { afterPress } from "@/lib/after-press";
import { useVisibleErrors } from "../use-visible-errors";

vi.mock("@/lib/after-press", { spy: true });

afterEach(cleanup);

const LABELS = { title: "Title", url: "Web address", extra: "Secret key" } as const;
type Name = keyof typeof LABELS;

function validate(name: Name, value: string) {
	if (value.trim() === "") return `Enter ${LABELS[name]}`;
	return value.includes("bad") ? "Check this value." : undefined;
}

let form: ReturnType<typeof useVisibleErrors>;

/** `hidden` starts closed; `reveal` opens it, as a group or tab does. */
function Form({ reveal, hidden = [] }: { reveal?: (name: string) => void; hidden?: Name[] }) {
	const [values, setValues] = useState<Record<Name, string>>({ title: "", url: "", extra: "" });
	const [closed, setClosed] = useState(hidden);
	const [hasExtra, setHasExtra] = useState(false);
	const names: Name[] = hasExtra ? ["title", "url", "extra"] : ["title", "url"];
	const root = useRef<HTMLFormElement>(null);
	form = useVisibleErrors(
		Object.fromEntries(names.map((name) => [name, validate(name, values[name])])),
		{
			root,
			empty: names.filter((name) => values[name].trim() === ""),
			reveal: (name) => {
				reveal?.(name);
				setClosed((list) => list.filter((item) => item !== name));
			},
		},
	);
	const { visibleErrors, touch, attempt, errorCount, blurError, clear } = form;
	return (
		<>
			<input aria-invalid="true" name="title" data-testid="outside" />
			<form ref={root}>
				{names
					.filter((name) => !closed.includes(name))
					.map((name) => (
						<FormField
							key={name}
							id={name}
							label={LABELS[name]}
							error={visibleErrors[name]}
							onBlur={() => touch(name, LABELS[name])}
						>
							{(control) => (
								<input
									{...control}
									value={values[name]}
									onChange={(e) => setValues({ ...values, [name]: e.target.value })}
								/>
							)}
						</FormField>
					))}
				<button type="button" onClick={() => attempt()}>
					Save
				</button>
				<button type="button" onClick={clear}>
					Clear
				</button>
				<button type="button" onClick={() => setHasExtra(true)}>
					Add key
				</button>
				<output>{blurError ?? `count ${errorCount}`}</output>
			</form>
		</>
	);
}

const input = (name: Name) => screen.getByRole("textbox", { name: LABELS[name] });
const type = (name: Name, value: string) => fireEvent.change(input(name), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const isInvalid = (name: Name) => input(name).getAttribute("aria-invalid") === "true";
const status = () => document.querySelector("output")?.textContent;

describe("when an error shows", () => {
	it("stays quiet while typing and speaks up on leaving a wrong value", () => {
		render(<Form />);
		type("title", "bad");
		expect(isInvalid("title")).toBe(false);
		fireEvent.blur(input("title"));
		expect(isInvalid("title")).toBe(true);
		expect(status()).toBe("Title: Check this value.");
	});

	it("then follows each key", () => {
		render(<Form />);
		type("title", "bad");
		fireEvent.blur(input("title"));
		type("title", "good");
		expect(isInvalid("title")).toBe(false);
		expect(status()).toBe("count 0");
		type("title", "bad");
		expect(isInvalid("title")).toBe(true);
	});

	it("says nothing about a blank field until Save", () => {
		render(<Form />);
		fireEvent.blur(input("title"));
		expect(isInvalid("title")).toBe(false);
		press("Save");
		expect(isInvalid("title")).toBe(true);
		expect(status()).toBe("count 2");
	});

	it("starts a field that appears after the attempt neutral", () => {
		render(<Form />);
		press("Save");
		press("Add key");
		expect(isInvalid("extra")).toBe(false);
		expect(status()).toBe("count 2");
		press("Save");
		expect(isInvalid("extra")).toBe(true);
	});

	it("ends the count at 0: an error that comes back while typing brings none until Save", () => {
		render(<Form />);
		type("url", "fine");
		press("Save");
		expect(status()).toBe("count 1");
		type("title", "good");
		expect(status()).toBe("count 0");
		type("title", "bad");
		expect(isInvalid("title")).toBe(true);
		expect(status()).toBe("count 0");
		press("Save");
		expect(status()).toBe("count 1");
	});

	it("does not remember an attempt that found nothing", () => {
		render(<Form />);
		type("title", "a");
		type("url", "b");
		let ok = false;
		act(() => {
			ok = form.attempt();
		});
		expect(ok).toBe(true);
		type("title", "");
		expect(isInvalid("title")).toBe(false);
	});

	it("forgets one field on forget, until the next Save", () => {
		render(<Form />);
		press("Save");
		expect(isInvalid("title")).toBe(true);
		act(() => form.forget("title"));
		expect(isInvalid("title")).toBe(false);
		expect(isInvalid("url")).toBe(true);
		press("Save");
		expect(isInvalid("title")).toBe(true);
	});

	it("forgets on forget that a field was left with a wrong value", () => {
		render(<Form />);
		type("title", "bad");
		fireEvent.blur(input("title"));
		expect(isInvalid("title")).toBe(true);
		act(() => form.forget("title"));
		expect(isInvalid("title")).toBe(false);
	});

	it("forgets everything on clear", () => {
		render(<Form />);
		type("title", "bad");
		fireEvent.blur(input("title"));
		press("Clear");
		expect(isInvalid("title")).toBe(false);
		expect(status()).toBe("count 0");
	});
});

describe("a field left by a mouse press", () => {
	/** The button goes down elsewhere and takes the focus from a wrong Title. */
	function leaveTitleByPress() {
		type("title", "bad");
		fireEvent.mouseDown(document.body, { buttons: 1 });
		fireEvent.blur(input("title"));
	}
	const release = () => fireEvent.mouseUp(document.body);
	afterEach(release);

	it("shows its error, and says it once, when the press ends", () => {
		render(<Form />);
		leaveTitleByPress();
		fireEvent.mouseMove(document.body, { buttons: 1 });
		expect(isInvalid("title")).toBe(false);
		expect(status()).toBe("count 0");
		release();
		expect(isInvalid("title")).toBe(true);
		expect(status()).toBe("Title: Check this value.");
		// The press is over: leaving by key shows the error at once.
		type("url", "bad");
		fireEvent.blur(input("url"));
		expect(isInvalid("url")).toBe(true);
		expect(status()).toBe("Web address: Check this value.");
		release();
		expect(status()).toBe("Web address: Check this value.");
	});

	it.each([
		["press", () => fireEvent.mouseDown(document.body, { buttons: 1 })],
		["key", () => fireEvent.keyDown(document.body, { key: "Tab" })],
		["move without a button", () => fireEvent.mouseMove(document.body, { buttons: 0 })],
	])("shows its error on the next %s when the release never came", (_, next) => {
		render(<Form />);
		leaveTitleByPress();
		expect(isInvalid("title")).toBe(false);
		next();
		expect(isInvalid("title")).toBe(true);
	});

	it("keeps waiting while a held key repeats", () => {
		render(<Form />);
		leaveTitleByPress();
		fireEvent.keyDown(document.body, { key: "Control", repeat: true });
		expect(isInvalid("title")).toBe(false);
		release();
		expect(isInvalid("title")).toBe(true);
	});

	it("stays neutral when clear comes before the release", () => {
		render(<Form />);
		leaveTitleByPress();
		act(() => form.clear());
		release();
		expect(isInvalid("title")).toBe(false);
		expect(status()).toBe("count 0");
	});

	it("stays neutral when forget comes before the release, and only that field", () => {
		render(<Form />);
		type("url", "bad");
		leaveTitleByPress();
		fireEvent.blur(input("url"));
		act(() => form.forget("title"));
		release();
		expect(isInvalid("title")).toBe(false);
		expect(isInvalid("url")).toBe(true);
	});

	it("adds nothing to a save attempt that came before the release", () => {
		render(<Form />);
		leaveTitleByPress();
		press("Save");
		expect(status()).toBe("count 2");
		release();
		expect(status()).toBe("count 2");
		expect(isInvalid("title")).toBe(true);
	});

	it("does nothing to a form that has gone away", async () => {
		const { afterPress: real } = await vi.importActual<typeof AfterPress>("@/lib/after-press");
		const shown = vi.fn();
		vi.mocked(afterPress).mockImplementation((run) =>
			real(() => {
				shown();
				run();
			}),
		);
		for (const isGone of [false, true]) {
			shown.mockClear();
			const { unmount } = render(<Form />);
			leaveTitleByPress();
			if (isGone) unmount();
			release();
			expect(shown).toHaveBeenCalledTimes(isGone ? 0 : 1);
			cleanup();
		}
		vi.mocked(afterPress).mockReset();
	});
});

describe("focus after a failed attempt", () => {
	it("reveals the first field, then focuses it once it is on the page", async () => {
		const reveal = vi.fn(() => expect(document.getElementById("title")).toBeNull());
		render(<Form reveal={reveal} hidden={["title"]} />);
		press("Save");
		expect(reveal).toHaveBeenCalledExactlyOnceWith("title");
		await waitFor(() => expect(document.activeElement).toBe(input("title")));
	});

	it("skips to the first wrong field and never leaves the form", async () => {
		render(<Form />);
		type("title", "fine");
		press("Save");
		await waitFor(() => expect(document.activeElement).toBe(input("url")));
		expect(document.activeElement).not.toBe(screen.getByTestId("outside"));
	});
});
