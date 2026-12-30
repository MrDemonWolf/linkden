import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContactFormLoader } from "../contact-form-loader";
import { allowSlowImports, runtime } from "./page-fixture";

allowSlowImports();

const submitFn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/public-contact", () => ({ createContactSubmit: () => submitFn }));
vi.mock("../captcha-widget", () => ({
	CaptchaWidget: ({ id, onToken }: { id: string; onToken: (t: string) => void }) => (
		<button type="button" id={id} onClick={() => onToken("old-token")}>
			solve captcha
		</button>
	),
}));

const form = { blockId: "b1", blockTitle: null, config: {}, action: runtime.contact };
const opener = () => screen.getByRole("button", { name: "Write" });
const dialog = () => screen.queryByRole("dialog");
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const send = () => fireEvent.click(screen.getByRole("button", { name: "Send message" }));

beforeEach(() => {
	submitFn.mockReset();
	submitFn.mockResolvedValue(undefined);
	window.history.replaceState(null, "");
});
afterEach(cleanup);

describe("the form in a dialog", () => {
	const view = (extra: object = {}) =>
		render(
			<ContactFormLoader mode="dialog" title="Say hi" {...form} {...extra}>
				Write
			</ContactFormLoader>,
		);
	const open = async () => {
		opener().focus();
		fireEvent.click(opener());
		return screen.findByRole("dialog", { name: "Say hi" });
	};
	it("makes room for the keyboard at once, so the field in use is measured where it stays", async () => {
		view();
		expect(await open()).toHaveClass("transition-none");
	});

	const words = {
		"First name": "Ada",
		"Last name": "Lovelace",
		Email: "ada@example.com",
		"Message (optional)": "Hello there",
	};
	const fill = () => {
		for (const [label, value] of Object.entries(words))
			fireEvent.change(field(label), { target: { value } });
		fireEvent.click(screen.getByRole("checkbox"));
	};

	it("keeps every word whichever way it closes, gives focus back, and asks the check anew", async () => {
		view({ captchaProvider: "turnstile", captchaSiteKey: "key" });
		await open();
		fill();
		fireEvent.click(screen.getByRole("button", { name: "solve captcha" }));
		const ways = [
			() => fireEvent.keyDown(document.activeElement!, { key: "Escape" }),
			() => fireEvent.click(screen.getByRole("button", { name: "Close" })),
			() => act(() => window.history.back()),
			() => {
				const backdrop = document.querySelector(".fixed.inset-0")!;
				fireEvent.pointerDown(backdrop);
				fireEvent.mouseDown(backdrop);
				fireEvent.click(backdrop);
			},
		];
		for (const close of ways) {
			close();
			await waitFor(() => expect(dialog()).toBeNull());
			await waitFor(() => expect(opener()).toHaveFocus());
			// The step over the closed dialog's history entry.
			await act(() => new Promise((r) => setTimeout(r, 30)));
			await open();
			for (const [label, value] of Object.entries(words)) expect(field(label).value).toBe(value);
			expect(screen.getByRole("checkbox")).toBeChecked();
		}
		// The check solved before the first close no longer counts.
		send();
		expect(submitFn).not.toHaveBeenCalled();
	});

	it.each([
		["the thank-you text", undefined, "Thanks. Your message was sent."],
		["the error", Object.assign(new Error("x"), { data: { httpStatus: 500 } }), /wasn't sent/],
	])("closed during a send, it shows %s when opened again", async (_, failure, text) => {
		let settle = () => {};
		submitFn.mockReturnValue(
			new Promise<void>((resolve, reject) => {
				settle = () => (failure ? reject(failure) : resolve());
			}),
		);
		view();
		await open();
		fill();
		send();
		fireEvent.click(screen.getByRole("button", { name: "Close" }));
		await waitFor(() => expect(dialog()).toBeNull());
		await act(async () => settle());
		await open();
		expect(screen.getByText(text)).toBeTruthy();
		expect(submitFn).toHaveBeenCalledOnce();
	});
});

/** The loader with its form file held back, so a test decides how it arrives. */
async function heldBack() {
	vi.resetModules();
	let settle: { resolve: () => void; reject: () => void }[] = [];
	const { useLazyPart } = await import("../use-lazy-part");
	const Form = () => <input aria-label="First name" />;
	const load = vi.fn(
		() =>
			new Promise<{ default: typeof Form }>((resolve, reject) => {
				settle.push({
					resolve: () => resolve({ default: Form }),
					reject: () => reject(new Error("offline")),
				});
			}),
	);
	vi.doMock("../use-lazy-part", async (original) => ({
		...(await original<typeof import("../use-lazy-part")>()),
		useLazyPart: (_: unknown, ...rest: [never, never]) => useLazyPart(load, ...rest),
	}));
	const module = await import("../contact-form-loader");
	vi.doUnmock("../use-lazy-part");
	const finish = (how: "resolve" | "reject") =>
		act(async () => {
			for (const s of settle) s[how]();
			settle = [];
		});
	return { Loader: module.ContactFormLoader, load, finish };
}

describe("the form on the page", () => {
	const view = (Loader: typeof ContactFormLoader) =>
		render(
			<>
				<Loader mode="inline" title="Write to me" {...form}>
					<div data-testid="boxes" />
				</Loader>
				<a href="#below">Below</a>
			</>,
		);
	const box = () => screen.getByRole("group", { name: "Write to me", hidden: true });
	const line = () => screen.getByRole("status").textContent;
	const again = () => screen.getByRole("button", { name: "Try again" });

	it("holds its place, then draws the form without a word", async () => {
		const { Loader, finish } = await heldBack();
		view(Loader);
		expect(line()).toBe("Loading the form…");
		expect(screen.getByRole("status")).toHaveAttribute("dir", "ltr");
		expect(box()).toHaveAttribute("aria-busy", "true");
		expect(box()).toContainElement(screen.getByTestId("boxes"));
		// The words stand over the faded boxes, for everyone to see.
		const words = screen.getByRole("status").parentElement;
		expect(words).not.toHaveClass("sr-only");
		expect(box()).toHaveClass("opacity-40");
		await finish("resolve");
		expect(words).toHaveClass("sr-only");
		expect(box()).not.toHaveClass("opacity-40");
		expect(field("First name")).toBeTruthy();
		expect(line()).toBe("");
		expect(box()).not.toHaveAttribute("aria-busy");
		// Nobody pressed anything: focus stays where it was.
		expect(document.body).toHaveFocus();
	});

	it("after a failure keeps the boxes, invisible, and Try again puts focus on the form's box", async () => {
		const { Loader, load, finish } = await heldBack();
		view(Loader);
		await finish("reject");
		expect(line()).toBe("Couldn't load the form. Check your connection, then try again.");
		expect(box()).toHaveClass("invisible");
		// A browser refuses focus on a box that is still fading in from invisible.
		expect(box()).toHaveClass("transition-none");
		expect(screen.getByTestId("boxes")).toBeTruthy();
		again().focus();
		fireEvent.click(again());
		expect(again()).toHaveFocus();
		expect(again()).toHaveAttribute("aria-busy", "true");
		await finish("resolve");
		expect(field("First name")).toBeTruthy();
		expect(box()).toHaveFocus();
		expect(load).toHaveBeenCalledTimes(2);
	});

	it("leaves focus where the visitor moved it while the form loads", async () => {
		const { Loader, finish } = await heldBack();
		view(Loader);
		await finish("reject");
		again().focus();
		fireEvent.click(again());
		const link = screen.getByRole("link", { name: "Below" });
		link.focus();
		await finish("resolve");
		expect(field("First name")).toBeTruthy();
		expect(link).toHaveFocus();
	});

	it("asks for a reload after the second failure, but the button still works", async () => {
		const { Loader, finish } = await heldBack();
		view(Loader);
		await finish("reject");
		fireEvent.click(again());
		await finish("reject");
		expect(line()).toBe("Couldn't load the form. Check your connection, then reload this page.");
		fireEvent.click(again());
		await finish("resolve");
		expect(field("First name")).toBeTruthy();
	});
});
