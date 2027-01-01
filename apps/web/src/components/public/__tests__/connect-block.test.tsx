import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actionButtonProps } from "../action-button";
import { ConnectBlock } from "../connect-block";
import ContactForm from "../contact-form";
import type { ContactFormProps } from "../contact-form-layout";
import { ContactFormPlaceholder } from "../contact-form-placeholder";
import { palette } from "../page-colors";
import { allowSlowImports, runtime } from "./page-fixture";

allowSlowImports();

const submitFn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/public-contact", () => ({ createContactSubmit: () => submitFn }));

// The real widget injects the provider's script; this stand-in "solves" on click.
vi.mock("../captcha-widget", () => ({
	CaptchaWidget: ({
		id,
		onToken,
		error,
	}: {
		id: string;
		onToken: (t: string | null) => void;
		error?: string;
	}) => (
		<button type="button" id={id} aria-label="solve captcha" onClick={() => onToken("token")}>
			{error}
		</button>
	),
}));

const AGREEMENT = "I agree to the processing of my personal data to respond to my inquiry.";
const props: ContactFormProps = {
	blockId: "b1",
	blockTitle: null,
	config: {},
	action: runtime.contact,
};
const form = (extra: Partial<ContactFormProps> = {}) =>
	render(<ContactForm {...props} {...extra} />);
const withWhereMet = { config: { showWhereMet: true } };
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string, value: string) =>
	fireEvent.change(field(label), { target: { value } });
const send = () => fireEvent.click(screen.getByRole("button", { name: "Send message" }));
const errorOf = (el: HTMLElement) =>
	document.getElementById(el.getAttribute("aria-describedby") ?? "")?.textContent;

function fillRequired() {
	type("First name", "Ada");
	type("Last name", "Lovelace");
	type("Email", "ada@example.com");
	fireEvent.click(screen.getByRole("checkbox"));
}

beforeEach(() => {
	submitFn.mockReset();
	submitFn.mockResolvedValue(undefined);
	// jsdom has none.
	Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("ContactForm", () => {
	it("Send has the size of the page's other full-width buttons", () => {
		form();
		const size = ["min-h-13", "px-6", "py-3", "text-body", "font-medium"];
		expect(screen.getByRole("button", { name: "Send message" })).toHaveClass(...size);
		expect(actionButtonProps({}).className.split(" ")).toEqual(expect.arrayContaining(size));
		// What is typed is never smaller, on a computer either.
		expect(field("First name")).toHaveClass("text-base");
		expect(field("First name").className).not.toContain("text-sm");
	});

	it("Send and the box that holds its place have the edge that shows a pale main color", () => {
		const edge = `1px solid ${palette.primaryEdge}`;
		form();
		expect(screen.getByRole("button", { name: "Send message" }).style.border).toBe(edge);
		cleanup();
		render(<ContactFormPlaceholder {...props} />);
		expect(screen.getByText("Send message").parentElement?.style.border).toBe(edge);
	});

	it("submits without a tracking beacon and sends the honeypot only when filled", async () => {
		const fetchFn = vi.fn();
		vi.stubGlobal("fetch", fetchFn);
		const { container } = form();
		const honeypot = container.querySelector<HTMLInputElement>('input[name="website"]');
		expect(honeypot?.tabIndex).toBe(-1);
		expect(honeypot?.closest("[aria-hidden='true']")).toBeTruthy();

		fillRequired();
		send();
		const thanks = await screen.findByText("Thanks. Your message was sent.");
		expect(submitFn).toHaveBeenCalledOnce();
		expect(submitFn.mock.calls[0]?.[0].website).toBeUndefined();
		// Focus reads the text out, so no live region says it a second time.
		const text = thanks.closest("p")!;
		await waitFor(() => expect(text).toHaveFocus());
		// After a tap or a click there is no ring: this is no control.
		expect(text).toHaveClass("focus-visible:outline-2");
		expect(text).not.toHaveClass("focus:outline-2");
		expect(text.className).not.toContain("outline-none");
		expect(text.style.outlineColor).toBe(palette.fieldFocus);
		expect(screen.getByRole("status").textContent).toBe("");
		expect(fetchFn).not.toHaveBeenCalled();
		vi.unstubAllGlobals();

		// The next message starts empty.
		fireEvent.click(screen.getByRole("button", { name: "Send another message" }));
		expect(field("First name").value).toBe("");
		expect(field("First name")).toHaveFocus();
	});

	it("leaves focus alone when the answer comes after the visitor has gone on", async () => {
		let answer = () => {};
		submitFn.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
		render(
			<>
				<ContactForm {...props} />
				<a href="/card.vcf">Save contact card</a>
			</>,
		);
		const status = screen.getByRole("status");
		fillRequired();
		send();
		const link = screen.getByRole("link");
		link.focus();
		await act(async () => answer());
		expect(screen.getByRole("button", { name: "Send another message" })).toBeVisible();
		expect(link).toHaveFocus();
		// The line that was there before says it instead.
		expect(screen.getByRole("status")).toBe(status);
		expect(status.textContent).toBe("Thanks. Your message was sent.");
	});

	it("moves focus to the thank-you text when Safari focused a box around the form", async () => {
		let answer = () => {};
		submitFn.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
		render(
			<div tabIndex={-1} data-testid="around">
				<ContactForm {...props} />
			</div>,
		);
		fillRequired();
		send();
		screen.getByTestId("around").focus();
		expect(screen.getByTestId("around")).toHaveFocus();
		await act(async () => answer());
		const thanks = screen.getByText("Thanks. Your message was sent.");
		await waitFor(() => expect(thanks.closest("p")).toHaveFocus());
	});

	it.each([
		["sent", "above", -200],
		["sent", "below", window.innerHeight + 200],
		["failed", "above", -200],
	])(
		"leaves the page alone when Safari focused a box around the form: %s, Send %s the window",
		async (result, _side, top) => {
			let answer = () => {};
			submitFn.mockReturnValue(
				new Promise<void>((resolve, reject) => {
					answer = result === "sent" ? resolve : () => reject(new Error("no"));
				}),
			);
			render(
				<div tabIndex={-1} data-testid="around">
					<ContactForm {...props} />
				</div>,
			);
			fillRequired();
			send();
			const around = screen.getByTestId("around");
			around.focus();
			screen.getByRole("button", { name: "Sending…" }).getBoundingClientRect = () =>
				new DOMRect(0, top, 100, 44);
			await act(async () => answer());
			const line = screen.getByRole(result === "sent" ? "status" : "alert");
			expect(line.textContent).not.toBe("");
			expect(around).toHaveFocus();
			expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
		},
	);

	it("keeps a pasted text that is too long, says so and sends nothing", () => {
		form();
		fillRequired();
		// Line breaks at the end are not sent, so they are not counted.
		type("Message (optional)", `${"a".repeat(3999)}\n`);
		expect(screen.queryByText(/\/5,000$/)).toBeNull();
		type("Message (optional)", `${"a".repeat(5000)}\n`);
		expect(screen.getByText("5,000/5,000").parentElement).toHaveStyle({ color: palette.mutedFg });
		type("Message (optional)", "a".repeat(5001));
		expect(screen.getByText("5,001/5,000")).toBeVisible();
		expect(screen.getByText("5,001/5,000").parentElement).toHaveStyle({ color: palette.errorInk });
		type("First name", "b".repeat(51));
		for (const label of ["First name", "Last name", "Email", "Message (optional)"])
			expect(field(label), label).not.toHaveAttribute("maxlength");
		send();
		expect(field("Message (optional)").value).toHaveLength(5001);
		expect(errorOf(field("Message (optional)"))).toBe("Shorten this to 5,000 characters or fewer.");
		expect(errorOf(field("First name"))).toBe("Shorten this to 50 characters or fewer.");
		expect(field("First name")).toHaveFocus();
		expect(submitFn).not.toHaveBeenCalled();
	});

	it("passes a filled honeypot through so the server can drop the bot", async () => {
		const { container } = form();
		const honeypot = container.querySelector<HTMLInputElement>('input[name="website"]')!;
		fireEvent.change(honeypot, { target: { value: "http://spam.example" } });
		fillRequired();
		send();
		await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
		expect(submitFn.mock.calls[0]?.[0].website).toBe("http://spam.example");
	});

	it("opens a written privacy policy from beside the agreement, not from its label", async () => {
		render(
			<>
				<div id="ld-privacy-text">We keep only what you send.</div>
				<ContactForm {...props} privacyNotice={{ kind: "text" }} />
			</>,
		);
		const box = screen.getByRole("checkbox", { name: AGREEMENT });
		const policy = screen.getByRole("button", { name: "Privacy Policy" });
		expect(policy.closest("label")).toBeNull();
		fireEvent.click(policy);
		const dialog = await screen.findByRole("dialog", { name: "Privacy Policy" });
		expect(within(dialog).getByText("We keep only what you send.")).toBeTruthy();
		expect(box).not.toBeChecked();
	});

	it("asks where we met only when the block opts in", () => {
		const { unmount } = form();
		expect(screen.queryByLabelText(/where did we meet/i)).toBeNull();
		unmount();
		form({ config: { preset: "connect" } });
		expect(screen.getByLabelText("Where did we meet?")).toBeTruthy();
	});

	it("marks what is required, and only that", () => {
		const { container } = form(withWhereMet);
		for (const el of container.querySelectorAll<HTMLInputElement>("input, select, textarea"))
			expect([el.id || el.name, el.required]).toEqual([
				el.id || el.name,
				el.name !== "website" && el.tagName !== "TEXTAREA",
			]);
		expect(field("Email")).toHaveAttribute("spellcheck", "false");
		expect(field("Message (optional)")).not.toHaveAttribute("spellcheck");
	});

	it("uses 16px control text by default so iOS Safari doesn't zoom", () => {
		const { container } = form(withWhereMet);
		const controls = container.querySelectorAll(
			'input:not([type="checkbox"]):not([name="website"]), select, textarea',
		);
		expect(new Set([...controls].map((el) => el.tagName))).toEqual(
			new Set(["INPUT", "SELECT", "TEXTAREA"]),
		);
		for (const control of controls) {
			expect(control.classList.contains("text-base")).toBe(true);
			expect(control.classList.contains("text-sm")).toBe(false);
		}
	});

	it("hides each placeholder with opacity, which forced colors leave alone", () => {
		const { container } = form();
		const fields = [...container.querySelectorAll<HTMLInputElement>("input, textarea")].filter(
			(el) => el.placeholder,
		);
		expect(fields.map((el) => el.placeholder)).toContain("Message (optional)");
		expect(fields.length).toBeGreaterThan(3);
		for (const el of fields) {
			expect(el).toHaveClass("placeholder:opacity-0");
			// Forced colors repaint a transparent color, and the word showed under its label.
			expect(el).not.toHaveClass("placeholder-transparent");
		}
	});

	it("reserves the message label's space as border, which scrolled text can't enter", () => {
		form();
		const { classList, style } = field("Message (optional)");
		// Top padding would scroll with the text and let it slide under the label.
		expect([...classList].filter((name) => /^p[ty]-/.test(name))).toEqual([]);
		// The label is 0.5rem down and 1rem tall: a strip in px falls short of it with large text.
		expect(classList.contains("border-t-[calc(1.5rem+1px)]")).toBe(true);
		expect([...classList].filter((name) => /^border-t-\d/.test(name))).toEqual([]);
		expect(classList.contains("border-transparent")).toBe(true);
		expect(style.borderColor).toBe("");
	});

	it("gives the agreement a target of 24px, 44px by touch, and a focus outline", () => {
		form();
		const box = screen.getByRole("checkbox");
		expect(box.closest("label")).toHaveClass("min-h-6", "pointer-coarse:min-h-11");
		expect(box).toHaveClass("focus-visible:outline-2");
		expect(box.style.outlineColor).toBe(palette.fieldFocus);
	});

	it("tints the solid select surface like the translucent text fields", () => {
		form(withWhereMet);
		const { style } = field("Where did we meet?");
		expect(field("First name").style.backgroundColor).toBe(palette.fieldFill);
		expect(style.backgroundColor).toBe(palette.card);
		expect(style.backgroundImage).toContain(palette.fieldFill);
	});
});

describe("ContactForm errors", () => {
	it("counts them in one status line and puts focus on the first", () => {
		form();
		send();
		expect(screen.getByRole("alert").textContent).toBe("");
		expect(screen.getByRole("status").textContent).toBe("4 fields need fixing");
		expect(field("First name")).toHaveFocus();
		expect(errorOf(field("First name"))).toBe("Enter your first name.");
		// Outside the box the floating label is centered on.
		const last = field("Last name");
		const error = document.getElementById(last.getAttribute("aria-describedby")!);
		expect(last.closest(".relative")?.contains(error)).toBe(false);
	});

	it("errors start where their label does", () => {
		form();
		send();
		const error = (control: HTMLElement) =>
			document.getElementById(control.getAttribute("aria-describedby")!)!;
		const first = error(field("First name"));
		// Not when the label stands above the box, at its edge.
		expect(first.firstElementChild).toHaveClass("ps-4", "@max-[11rem]/field:ps-0");
		expect(first).toHaveClass("@container/field");
		const box = screen.getByRole("checkbox");
		expect(error(box).firstElementChild).toHaveClass("ms-6");
		expect(error(box).parentElement).toBe(box.closest("label")?.nextElementSibling);
		expect(error(box).parentElement).toHaveClass("self-stretch");
	});

	it("the agreement's error stands before the policy link", () => {
		form({ privacyNotice: { kind: "url", url: "https://ada.test/privacy" } });
		const box = screen.getByRole("checkbox");
		expect(box.style.boxShadow).toBe("");
		send();
		expect(box.style.boxShadow).toContain(palette.errorInk);
		const error = document.getElementById(box.getAttribute("aria-describedby")!)!;
		const policy = screen.getByRole("link", { name: /^Privacy Policy/ });
		expect(error.compareDocumentPosition(policy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it("says the same words again on a second press, in a new element", () => {
		form();
		send();
		const line = screen.getByRole("status");
		const said = line.querySelector("span");
		send();
		expect(screen.getByRole("status")).toBe(line);
		expect(line.querySelector("span")).not.toBe(said);
		expect(line.textContent).toBe("4 fields need fixing");
		expect(field("First name")).toHaveFocus();
	});

	it("keeps an error until what is typed is right", () => {
		form();
		fillRequired();
		type("Email", "nope");
		send();
		expect(screen.getByRole("status").textContent).toBe("1 field needs fixing");
		type("Email", "nope@");
		expect(field("Email")).toHaveAttribute("aria-invalid", "true");
		expect(errorOf(field("Email"))).toBe("Enter an email address, like name@example.com");
		type("Email", "ada@example.com");
		expect(field("Email")).not.toHaveAttribute("aria-invalid");
		expect(field("Email")).not.toHaveAttribute("aria-describedby");
	});

	it.each(["", "   "])("focuses the Other field holding '%s' and leaves the select valid", (v) => {
		form(withWhereMet);
		fillRequired();
		const select = field("Where did we meet?");
		type("Where did we meet?", "Other");
		if (v) type("Where we met", v);
		send();
		const other = field("Where we met");
		expect(other).toHaveFocus();
		expect(other).toHaveAttribute("aria-invalid", "true");
		expect(errorOf(other)).toBe("Enter where we met.");
		expect(select).not.toHaveAttribute("aria-invalid");
		expect(select).not.toHaveAttribute("aria-describedby");
		expect(submitFn).not.toHaveBeenCalled();
	});

	it("shows the Other field without an error when it appears", () => {
		form(withWhereMet);
		fillRequired();
		send();
		expect(field("Where did we meet?")).toHaveAttribute("aria-invalid", "true");
		type("Where did we meet?", "Other");
		expect(field("Where we met")).not.toHaveAttribute("aria-invalid");
	});

	it("gives back what was typed under Other, and sends only the chosen answer", async () => {
		form(withWhereMet);
		fillRequired();
		const choose = (option: string) => type("Where did we meet?", option);
		choose("Other");
		type("Where we met", "At the den");
		choose("Online");
		choose("Other");
		expect(field("Where we met").value).toBe("At the den");
		choose("Online");
		send();
		await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
		expect(submitFn.mock.calls[0]?.[0].whereMet).toBe("Online");
		fireEvent.click(await screen.findByRole("button", { name: "Send another message" }));
		choose("Other");
		expect(field("Where we met").value).toBe("");
	});
});

describe("ContactForm sending", () => {
	it("sends what was typed, without a where-met value when the block doesn't ask", async () => {
		form({ blockTitle: "Hi" });
		fillRequired();
		send();
		await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
		expect(submitFn.mock.calls[0]?.[0]).toMatchObject({
			firstName: "Ada",
			email: "ada@example.com",
			whereMet: "",
			blockId: "b1",
			blockTitle: "Hi",
			consent: true,
			captchaToken: undefined,
		});
		await screen.findByText("Thanks. Your message was sent.");
	});

	it("sends where you met in the words the visitor read", async () => {
		form(withWhereMet);
		fillRequired();
		const select = field("Where did we meet?");
		expect(select.querySelector("option")?.textContent).toContain("Choose…");
		type("Where did we meet?", "Mutual friend");
		expect(select).toHaveDisplayValue("Mutual friend");
		send();
		await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
		expect(submitFn.mock.calls[0]?.[0].whereMet).toBe("Mutual friend");
	});

	it("brings a failed send into view, unless the visitor has gone elsewhere", async () => {
		const scroll = vi.mocked(Element.prototype.scrollIntoView);
		let reject: (e: unknown) => void = () => {};
		submitFn.mockImplementation(() => new Promise((_, r) => (reject = r)));
		render(
			<>
				<ContactForm {...props} />
				<button type="button">Elsewhere</button>
			</>,
		);
		fillRequired();
		const fail = () => act(async () => reject(new TypeError("Failed to fetch")));
		screen.getByRole("button", { name: "Send message" }).focus();
		send();
		expect(scroll).not.toHaveBeenCalled();
		await fail();
		expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
		expect(scroll.mock.contexts[0]).toBe(screen.getByRole("alert").querySelector("span"));
		// Typing on doesn't move the page again.
		type("First name", "Grace");
		expect(scroll).toHaveBeenCalledOnce();

		send();
		screen.getByRole("button", { name: "Elsewhere" }).focus();
		await fail();
		expect(screen.getByRole("alert").textContent).not.toBe("");
		expect(scroll).toHaveBeenCalledOnce();

		scroll.mockClear();
		screen.getByRole("button", { name: "Send message" }).focus();
		const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		send();
		send();
		expect(scroll).toHaveBeenCalledTimes(2);
		online.mockRestore();
	});

	it("announces the in-flight state, keeps the button focusable, and sends once", async () => {
		let resolve: (v: unknown) => void = () => {};
		submitFn.mockReturnValue(new Promise((r) => (resolve = r)));
		form();
		fillRequired();
		const button = screen.getByRole("button", { name: "Send message" });
		const status = screen.getByRole("status");
		fireEvent.click(button);
		fireEvent.click(button);
		// The line was there before its words, and nothing around it is busy.
		expect((await screen.findByText("Sending your message…")).parentElement).toBe(status);
		expect(status.closest("[aria-busy]")).toBeNull();
		expect(button).toHaveAttribute("aria-busy", "true");
		expect(button.getAttribute("aria-disabled")).toBe("true");
		expect(button.hasAttribute("disabled")).toBe(false);
		// At full contrast, for up to 30 seconds.
		expect(button.className).not.toMatch(/opacity-/);
		expect(button.style.backgroundColor).toBe(palette.primary);
		expect(button.style.color).toBe(palette.onPrimary);
		await act(async () => resolve(undefined));
		expect(submitFn).toHaveBeenCalledOnce();
	});

	it("holds the fields while a message is on its way, and gives them back when it fails", async () => {
		let reject: (e: unknown) => void = () => {};
		submitFn.mockReturnValueOnce(new Promise((_, r) => (reject = r)));
		const { container } = form(withWhereMet);
		fillRequired();
		type("Where did we meet?", "Other");
		type("Where we met", "At a talk");
		type("Message (optional)", "Hello");
		send();
		const texts = ["First name", "Last name", "Email", "Where we met", "Message (optional)"];
		for (const label of texts) expect(field(label).readOnly, label).toBe(true);
		expect(field("Where did we meet?")).toHaveAttribute("aria-disabled", "true");
		expect(screen.getByRole("checkbox")).toHaveAttribute("aria-disabled", "true");
		// `disabled` would drop the focus of a visitor who sent with Enter.
		expect(container.querySelector("[disabled]")).toBeNull();
		type("Message (optional)", "Hello again");
		type("Where did we meet?", "Social media");
		fireEvent.click(screen.getByRole("checkbox"));
		expect(field("Message (optional)").value).toBe("Hello");
		expect(field("Where did we meet?").value).toBe("Other");
		expect(screen.getByRole("checkbox")).toBeChecked();

		await act(async () => reject(new TypeError("Failed to fetch")));
		for (const label of texts) expect(field(label).readOnly, label).toBe(false);
		expect(field("Where we met").value).toBe("At a talk");
		type("Message (optional)", "Hello again");
		expect(field("Message (optional)").value).toBe("Hello again");
		send();
		await screen.findByText("Thanks. Your message was sent.");
		expect(submitFn.mock.calls[1]?.[0].message).toBe("Hello again");
	});

	it.each(["   ", true])(
		"thanks in English when the owner's words are %j",
		async (successMessage) => {
			form({ config: { successMessage } });
			fillRequired();
			send();
			const thanks = await screen.findByText("Thanks. Your message was sent.");
			// Focus moves in an effect, which can run a moment after the text shows.
			await waitFor(() => expect(thanks.closest("p")).toHaveFocus());
			expect(thanks).toHaveAttribute("lang", "en");
		},
	);

	it("gives the owner's thank-you text the page's language inside the English form box", async () => {
		render(
			<div dir="rtl" lang="he">
				<ConnectBlock
					block={{ id: "b1", title: null }}
					config={{ displayMode: "inline", successMessage: "תודה" }}
					action={runtime.contact}
				/>
				<div id="ld-portal" />
			</div>,
		);
		await screen.findByLabelText("First name");
		fillRequired();
		send();
		expect(await screen.findByText("תודה")).toHaveAttribute("lang", "he");
		expect(screen.getByRole("group", { name: "Contact me" })).toHaveAttribute("lang", "en");
	});

	it("shows why the server refused and keeps the text", async () => {
		submitFn.mockRejectedValue(
			Object.assign(new Error("CAPTCHA verification failed"), { data: { code: "BAD_REQUEST" } }),
		);
		form();
		fillRequired();
		// The line is there before its words, so they are read out.
		const line = screen.getByRole("alert");
		expect(line.textContent).toBe("");
		send();
		await waitFor(() =>
			expect(line.textContent).toBe("The spam check didn't work. Do it again, then send."),
		);
		expect(line).toBeInTheDocument();
		expect(field("First name").value).toBe("Ada");
	});

	it("can't tell when the connection went away after the send started", async () => {
		const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
		let reject: (e: unknown) => void = () => {};
		submitFn.mockReturnValue(new Promise((_, r) => (reject = r)));
		form();
		fillRequired();
		send();
		online.mockReturnValue(false);
		await act(async () => reject(new TypeError("Failed to fetch")));
		expect(screen.getByRole("alert").textContent).toMatch(/^Couldn't tell whether/);
		online.mockRestore();
	});

	it("offline at the press, sends nothing, keeps everything and says so each time", async () => {
		const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		form({ captchaProvider: "turnstile", captchaSiteKey: "site-key" });
		fillRequired();
		const check = screen.getByRole("button", { name: "solve captcha" });
		fireEvent.click(check);
		send();
		const line = screen.getByRole("alert");
		expect(line.textContent).toBe("Your message wasn't sent. Check your connection and try again.");
		const said = line.querySelector("span");
		send();
		expect(line.querySelector("span")).not.toBe(said);
		expect(line.textContent).toMatch(/^Your message wasn't sent\./);
		expect(submitFn).not.toHaveBeenCalled();
		expect(field("First name").value).toBe("Ada");
		expect(field("Email").value).toBe("ada@example.com");
		expect(screen.getByRole("button", { name: "solve captcha" })).toBe(check);

		online.mockReturnValue(true);
		send();
		await screen.findByText("Thanks. Your message was sent.");
		expect(submitFn).toHaveBeenCalledOnce();
		expect(submitFn.mock.calls[0]?.[0]).toMatchObject({ captchaToken: "token" });
		online.mockRestore();
	});

	it("gives up after 30 seconds and says it can't tell", async () => {
		vi.useFakeTimers();
		try {
			submitFn.mockImplementation(
				(_: unknown, signal: AbortSignal) =>
					new Promise((_, reject) =>
						signal.addEventListener("abort", () => reject(new DOMException("", "AbortError"))),
					),
			);
			form();
			fillRequired();
			send();
			await act(() => vi.advanceTimersByTimeAsync(29_000));
			expect(screen.getByRole("alert").textContent).toBe("");
			await act(() => vi.advanceTimersByTimeAsync(1_100));
			expect(screen.getByRole("alert").textContent).toMatch(/^Couldn't tell whether/);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("ContactForm spam check", () => {
	const service = { captchaProvider: "turnstile", captchaSiteKey: "site-key" };
	const widget = () => screen.queryByRole("button", { name: "solve captcha" });

	it("holds the submit until it is solved, then sends its token", async () => {
		form(service);
		fillRequired();
		send();
		expect(widget()).toHaveFocus();
		expect(widget()?.textContent).toBe("Complete the spam check.");
		expect(submitFn).not.toHaveBeenCalled();
		fireEvent.click(widget()!);
		send();
		await waitFor(() => expect(submitFn).toHaveBeenCalledOnce());
		expect(submitFn.mock.calls[0]?.[0]).toMatchObject({ captchaToken: "token" });
		await screen.findByText("Thanks. Your message was sent.");
	});

	it.each(["focus", "pointer"])("on the page, waits for the first %s", (kind) => {
		form({ ...service, config: { displayMode: "inline" } });
		expect(widget()).toBeNull();
		if (kind === "focus") fireEvent.focus(field("First name"));
		else fireEvent.pointerDown(field("First name"));
		expect(widget()).toBeTruthy();
	});

	it("says the form isn't working when no site key is public", () => {
		form({ captchaProvider: "hcaptcha", captchaSiteKey: null });
		const line = "This form isn't working right now. Try again later.";
		const button = screen.getByRole("button", { name: "Send message", description: line });
		expect(button).toHaveAttribute("aria-disabled", "true");
		fillRequired();
		send();
		expect(screen.getByText(line).closest("p")).toHaveFocus();
		expect(screen.getByRole("status").textContent).toBe("");
		expect(submitFn).not.toHaveBeenCalled();
	});

	it.each([
		["a check", service],
		["a missing key", { captchaProvider: "hcaptcha", captchaSiteKey: null }],
	])("the preview shows the fields with %s, but no check and no line about it", (_, check) => {
		form({ ...check, isPreview: true, config: { displayMode: "inline" } });
		fireEvent.focus(field("First name"));
		expect(widget()).toBeNull();
		expect(screen.queryByRole("alert")).toBeNull();
		fillRequired();
		send();
		expect(submitFn).not.toHaveBeenCalled();
	});
});

describe("the boxes that hold the form's place", () => {
	const inline = { displayMode: "inline" };
	const cases: [string, Partial<ContactFormProps>][] = [
		["no policy", { config: inline }],
		["a policy address", { privacyNotice: { kind: "url", href: "https://example.com/p" } }],
		["a written policy", { privacyNotice: { kind: "text", text: "Words" } }],
		["where we met", { config: { ...inline, showWhereMet: true } }],
		...["turnstile", "recaptcha", "hcaptcha"].map((captchaProvider): [string, object] => [
			captchaProvider,
			{ captchaProvider, captchaSiteKey: "key" },
		]),
		["a check without a key", { captchaProvider: "hcaptcha", captchaSiteKey: null }],
	];
	/** What decides each row's height: its spacing, text size and words. */
	const rows = (html: string) => {
		const root = new DOMParser().parseFromString(html, "text/html").body.firstElementChild!;
		return [...root.children]
			.filter((el) => !el.matches(".sr-only, .absolute, [role=status]"))
			.map((el) => ({
				grid: [...el.classList].filter((c) => /^(grid|gap|@|sm:)/.test(c)),
				size: (el as HTMLElement).style.height,
				controls: [el, ...el.querySelectorAll("*")].filter((c) =>
					c.matches(".rounded-md.border.px-4"),
				).length,
				// Each field, with the label that stands above it when it is narrow.
				labels: [...el.querySelectorAll(".\\@container\\/field")].map(
					(box) => box.querySelector("label, .invisible")?.textContent,
				),
				words: el.textContent?.match(
					/I agree to.*inquiry\.|Privacy Policy|This form isn't.*later\.|Send message/g,
				),
			}));
	};

	it.each(cases)("match the form, row for row, with %s", (_, extra) => {
		const all = { ...props, config: inline, ...extra };
		const boxes = renderToStaticMarkup(<ContactFormPlaceholder {...all} />);
		expect(rows(boxes)).toEqual(rows(renderToStaticMarkup(<ContactForm {...all} />)));
		expect(rows(boxes).some((row) => row.controls > 0)).toBe(true);
		expect(boxes).not.toMatch(/<(input|select|textarea|button|a|form)\b|tabindex/);
		expect(boxes).toMatch(/^<div aria-hidden="true"/);
	});
});

it("a narrow field has its label above it, not floating in it", () => {
	const { container } = form(withWhereMet);
	const labelled = (name: string) => {
		const label = [...container.querySelectorAll("label")].find((l) => l.textContent === name)!;
		// Above the box it takes the tap itself.
		expect(label, name).toHaveClass(
			"@max-[11rem]/field:static!",
			"@max-[11rem]/field:pointer-events-auto",
		);
		expect(label.parentElement, name).toHaveClass("@max-[11rem]/field:flex-col-reverse");
		expect(label.closest(".\\@container\\/field"), name).not.toBeNull();
	};
	labelled("First name");
	type("First name", "Ada");
	for (const name of ["First name", "Where did we meet?", "Message (optional)"]) labelled(name);
	// With no floating label the message field draws its own edge.
	const message = field("Message (optional)");
	expect(message.style.getPropertyValue("--ld-edge")).toBe(palette.fieldEdge);
	expect(message.parentElement?.querySelector("div")).toHaveClass("@max-[11rem]/field:hidden");
	type("Message (optional)", "a".repeat(5001));
	send();
	expect(message.style.getPropertyValue("--ld-edge")).toBe(palette.errorInk);
});

describe("ConnectBlock", () => {
	it("is a button with the owner's label, emoji and colors, and hides itself from print", () => {
		const { container } = render(
			<ConnectBlock
				block={{ id: "b1", title: "Say hi" }}
				config={{ buttonText: "Write", buttonEmoji: "✉️", customBgColor: "#ffffff" }}
				action={runtime.contact}
			/>,
		);
		const button = screen.getByRole("button", { name: "Write" });
		expect(button.textContent).toBe("✉️Write");
		expect(button.style.backgroundColor).toBe("rgb(255, 255, 255)");
		expect(button).toHaveAttribute("aria-haspopup", "dialog");
		expect(container.firstElementChild).toHaveAttribute("data-ld-print", "hide");
	});

	it("is called Contact me when the owner gave no words", () => {
		const block = { id: "b1", title: null };
		const draw = (config: object) =>
			render(<ConnectBlock block={block} config={{ ...config }} action={runtime.contact} />);
		draw({});
		expect(screen.getByRole("button", { name: "Contact me" })).toBeTruthy();
		cleanup();
		draw({ displayMode: "inline" });
		expect(screen.getByRole("heading", { name: "Contact me" })).toBeTruthy();
	});

	it("gives a form with a spam check the 300px that every check needs", async () => {
		const block = { id: "b1", title: null };
		const plain = "w-[calc(100%-min(2rem,10vw))]";
		const wide = "w-[max(calc(100%-min(2rem,10vw)),min(100%,302px))]";
		for (const [check, has, not] of [
			[{ captchaProvider: "turnstile", captchaSiteKey: "k" }, wide, plain],
			[{ captchaProvider: "none" }, plain, wide],
		] as const) {
			render(
				<>
					<ConnectBlock block={block} config={{}} action={runtime.contact} {...check} />
					<div id="ld-portal" />
				</>,
			);
			fireEvent.click(screen.getByRole("button", { name: "Contact me" }));
			const dialog = await screen.findByRole("dialog");
			expect(dialog).toHaveClass(has, "p-[min(1rem,5vw)]", "[--ld-form-side:min(1rem,5vw)]");
			expect(dialog).not.toHaveClass(not);
			// The edge and the corner of the page's other dialogs.
			expect(dialog).toHaveClass("border");
			expect(dialog.style.borderColor).toBe(palette.border);
			expect(dialog.style.borderRadius).toBe("28px");
			cleanup();
		}
		const { container } = render(
			<ConnectBlock block={block} config={{ displayMode: "inline" }} action={runtime.contact} />,
		);
		expect(container.querySelector(".ld-contact-block > div")?.className).toContain(
			"[--ld-form-side:",
		);
	});

	it("and also when those words are only spaces, beside an emoji or not", () => {
		for (const buttonEmoji of ["", "✉️"]) {
			render(
				<ConnectBlock
					block={{ id: "b1", title: "  " }}
					config={{ buttonText: "   ", buttonEmoji }}
					action={runtime.contact}
				/>,
			);
			expect(screen.getByRole("button", { name: "Contact me" })).toBeTruthy();
			cleanup();
		}
	});

	it("says without JavaScript that a message needs it", () => {
		for (const displayMode of ["inline", "modal"])
			expect(
				renderToStaticMarkup(
					<ConnectBlock
						block={{ id: "b1", title: null }}
						config={{ displayMode }}
						action={runtime.contact}
					/>,
				),
			).toMatch(/<noscript><p[^>]*>Writing a message needs JavaScript\./);
	});
});
