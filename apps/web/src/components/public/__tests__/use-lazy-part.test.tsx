import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type RefObject, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PartFailed, useLazyPart } from "../use-lazy-part";

interface PartProps {
	open: boolean;
	openerRef: RefObject<HTMLButtonElement | null>;
}
const Part = ({ open }: PartProps) => (open ? <p>Opened</p> : null);
let settle: { resolve: () => void; reject: () => void } | null;
const load = vi.fn(
	() =>
		new Promise<{ default: typeof Part }>((resolve, reject) => {
			settle = {
				resolve: () => resolve({ default: Part }),
				reject: () => reject(new Error("offline")),
			};
		}),
);
const finish = (how: "resolve" | "reject") => act(async () => settle?.[how]());

function Opener() {
	const ref = useRef<HTMLButtonElement>(null);
	const lazy = useLazyPart(load, ref);
	return (
		<>
			<button ref={ref} type="button" onPointerEnter={lazy.preload} onClick={lazy.press}>
				Share
			</button>
			<p role="status">
				{lazy.status === "failed" && <PartFailed what="the menu" failures={lazy.failures} />}
			</p>
			{lazy.Part && <lazy.Part open={lazy.open} openerRef={ref} />}
			<button type="button">Next</button>
		</>
	);
}

const button = () => screen.getByRole("button", { name: "Share" });
const next = () => screen.getByRole("button", { name: "Next" });
const opened = () => screen.queryByText("Opened");
const press = () => {
	button().focus();
	fireEvent.click(button());
};

beforeEach(() => {
	load.mockClear();
	settle = null;
});
afterEach(cleanup);

describe("a part that loads on use", () => {
	it("downloads on hover and opens nothing; a later press opens at once", async () => {
		render(<Opener />);
		fireEvent.pointerEnter(button());
		expect(load).toHaveBeenCalledOnce();
		await finish("resolve");
		expect(opened()).toBeNull();
		press();
		expect(opened()).toBeTruthy();
		expect(load).toHaveBeenCalledOnce();
	});

	it.each([
		["Escape", () => fireEvent.keyDown(button(), { key: "Escape" }), button],
		["Tab to the next control", () => next().focus(), next],
		["a click elsewhere", () => fireEvent.click(document.body), button],
	])("%s calls the opening off", async (_, leave, focused) => {
		render(<Opener />);
		press();
		act(leave as () => void);
		await finish("resolve");
		expect(opened()).toBeNull();
		expect(focused()).toHaveFocus();
		press();
		expect(opened()).toBeTruthy();
	});

	it("says what to do after a first and a second failure, and a third try can work", async () => {
		render(<Opener />);
		press();
		await finish("reject");
		const line = () => screen.getByRole("status").textContent;
		expect(line()).toBe("Couldn't load the menu. Check your connection, then try again.");
		press();
		await finish("reject");
		expect(line()).toBe("Couldn't load the menu. Check your connection, then reload this page.");
		press();
		await finish("resolve");
		expect(opened()).toBeTruthy();
		expect(line()).toBe("");
	});

	it("warns about a started message only when the page has a loaded form", async () => {
		const form = document.body.appendChild(document.createElement("div"));
		form.setAttribute("data-ld-form-ready", "");
		render(<Opener />);
		press();
		await finish("reject");
		expect(screen.getByRole("status").textContent).not.toContain("message");
		press();
		await finish("reject");
		expect(screen.getByRole("status").textContent).toMatch(
			/reload this page\. If you've started a message, send or copy it first\.$/,
		);
		form.remove();
	});

	it("stays silent about a failed download nobody waited for", async () => {
		render(<Opener />);
		fireEvent.pointerEnter(button());
		await finish("reject");
		expect(screen.getByRole("status").textContent).toBe("");
	});
});
