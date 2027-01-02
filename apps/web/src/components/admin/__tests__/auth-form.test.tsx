import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	AuthFormError,
	AuthFormStatus,
	AuthFrame,
	AuthView,
	authErrorMessage,
	newPasswordError,
	SERVER_UNREACHABLE,
} from "../auth-form";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const LIBRARY = "The library's own words";

describe("authErrorMessage", () => {
	it.each([
		[
			"INVALID_EMAIL_OR_PASSWORD",
			401,
			"That email and password don't match. Try again, or reset your password.",
		],
		["INVALID_CODE", 401, "That code didn't work. Try the newest one in your app."],
		[
			"INVALID_BACKUP_CODE",
			401,
			"That backup code didn't work. Check it, or try one you haven't used.",
		],
		[
			"TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
			400,
			"Too many wrong codes. Sign in again to enter a new one.",
		],
		// Arrives as a 429, where "wait a minute" would be wrong.
		["ACCOUNT_TEMPORARILY_LOCKED", 429, "Too many wrong codes. Wait an hour, then sign in again."],
		["INVALID_TWO_FACTOR_COOKIE", 401, "That sign-in attempt expired. Sign in again."],
		["PASSWORD_TOO_SHORT", 400, "Use at least 8 characters."],
		["PASSWORD_TOO_LONG", 400, "Shorten this to 128 characters or fewer."],
	])("has its own sentence for %s", (code, status, text) => {
		expect(authErrorMessage({ code, status, message: LIBRARY }, "Fallback")).toBe(text);
	});

	it.each([
		[{ status: 429 }, "Too many attempts. Wait a minute and try again."],
		[{ status: 502 }, SERVER_UNREACHABLE],
		[{ status: 504 }, SERVER_UNREACHABLE],
		[
			{ status: 500 },
			"The server had a problem. Try again. If it keeps failing, check the server logs.",
		],
		[
			{ status: 503, error: "authentication is misconfigured" },
			"The server had a problem (authentication is misconfigured). Try again. If it keeps failing, check the server logs.",
		],
		[{ status: 400 }, "Fallback"],
		[{ status: 403, code: "SOMETHING_NEW" }, "Fallback"],
	])("never shows the library's message for %o", (error, text) => {
		expect(authErrorMessage({ ...error, message: LIBRARY }, "Fallback")).toBe(text);
	});
});

it("checks a new password against the server's limits", () => {
	expect(newPasswordError("", "Enter a password.")).toBe("Enter a password.");
	expect(newPasswordError("1234567", "")).toBe("Use at least 8 characters.");
	expect(newPasswordError("12345678", "")).toBeUndefined();
	expect(newPasswordError("a".repeat(129), "")).toMatch(/^Shorten this/);
});

describe("AuthFrame", () => {
	it("keeps the theme control and the footer under the card, not in it", () => {
		render(
			<AuthFrame logoUrl={null} footer={<a href="/terms">Terms</a>}>
				<h1>Sign in</h1>
			</AuthFrame>,
		);
		const footer = screen.getByRole("contentinfo");
		expect(footer.contains(screen.getByRole("link", { name: "Terms" }))).toBe(true);
		expect(footer.querySelector("[aria-label='Editor theme']")).toBeTruthy();
		expect(screen.getByRole("main").contains(footer)).toBe(false);
	});

	it("is wide only when asked, and only from 1024px", () => {
		const { container, rerender } = render(<AuthFrame logoUrl={null}>x</AuthFrame>);
		expect(container.innerHTML).not.toMatch(/960px|lg:mt-0/);
		rerender(
			<AuthFrame logoUrl={null} width="wide">
				x
			</AuthFrame>,
		);
		expect(container.innerHTML).toContain("max-w-[420px]");
		expect(container.innerHTML).toContain("lg:max-w-[960px]");
		expect(container.innerHTML).toContain("lg:mt-0");
	});

	it("starts at a fixed place, so late content does not move the form", () => {
		render(<AuthFrame logoUrl={null}>x</AuthFrame>);
		const classes = [...(screen.getByRole("main").parentElement?.classList ?? [])];
		expect(classes).toContain("mx-auto");
		expect(classes).not.toContain("m-auto");
	});

	it("has 24px around its content from 640px, 16px on phones", () => {
		render(<AuthFrame logoUrl={null}>x</AuthFrame>);
		const classes = [...screen.getByRole("main").classList];
		expect(classes).toEqual(expect.arrayContaining(["p-4", "sm:p-6"]));
	});
});

describe("AuthView focus", () => {
	const view = (focus: "load" | "step" | "heading", first = "") => (
		<AuthView title="Title" focus={focus}>
			<input aria-label="First" data-first-focus={first} />
		</AuthView>
	);
	const pointer = (isMouse: boolean) =>
		vi.stubGlobal("matchMedia", () => ({ matches: isMouse, addEventListener: () => {} }));
	const focused = () =>
		document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName;

	it.each([
		["load", true, "", "First"],
		["step", true, "", "First"],
		["heading", true, "", "H1"],
		// On touch the field would open the keyboard over the page.
		["load", false, "", "H1"],
		["step", false, "", "H1"],
		["step", false, "always", "First"],
	] as const)("%s with a mouse: %s, field %j: %s", (focus, isMouse, first, expected) => {
		pointer(isMouse);
		render(view(focus, first));
		expect(focused()).toBe(expected);
	});

	it("draws the focus ring round the words, not the card", () => {
		render(view("heading"));
		const heading = screen.getByRole("heading", { level: 1 });
		expect(heading.classList.contains("group/title")).toBe(true);
		const words = heading.firstElementChild;
		expect([words?.tagName, words?.textContent]).toEqual(["SPAN", "Title"]);
		expect([...(words?.classList ?? [])]).toEqual(
			expect.arrayContaining([
				"group-focus-visible/title:outline-2",
				"group-focus-visible/title:outline-offset-2",
			]),
		);
	});

	it.each(["load", "heading"] as const)(
		"leaves the focus in a field the person is already in: %s",
		(focus) => {
			pointer(false);
			render(
				<AuthView title="Title" focus={focus}>
					{/* biome-ignore lint/a11y/noAutofocus: stands for a field used before the page was ready */}
					<input aria-label="Second" autoFocus />
				</AuthView>,
			);
			expect(focused()).toBe("Second");
		},
	);

	it.each([
		["step", 0],
		["heading", 0],
		["load", 126],
	] as const)("starts at the top, but leaves a page that just loaded alone: %s", (focus, top) => {
		document.documentElement.scrollTop = 126;
		render(view(focus));
		expect(document.documentElement.scrollTop).toBe(top);
		document.documentElement.scrollTop = 0;
	});

	it("starts at the top when the new screen's own field takes the focus first", () => {
		document.documentElement.scrollTop = 126;
		render(
			<AuthView title="Title" focus="step">
				{/* biome-ignore lint/a11y/noAutofocus: the code screen's field has it */}
				<input aria-label="Code" data-first-focus="always" autoFocus />
			</AuthView>,
		);
		expect(document.documentElement.scrollTop).toBe(0);
		expect(focused()).toBe("Code");
		document.documentElement.scrollTop = 0;
	});

	it.each([
		["step", [[{ block: "nearest" }]]],
		["load", []],
	] as const)("brings a field that already has the focus into view: %s", (focus, calls) => {
		const before = Element.prototype.scrollIntoView;
		const scrollIntoView = vi.fn();
		Element.prototype.scrollIntoView = scrollIntoView;
		try {
			render(
				<AuthView title="Title" focus={focus}>
					{/* biome-ignore lint/a11y/noAutofocus: the code screen's field has it */}
					<input aria-label="Code" data-first-focus="always" autoFocus />
				</AuthView>,
			);
			expect(scrollIntoView.mock.calls).toEqual(calls);
		} finally {
			Element.prototype.scrollIntoView = before;
		}
	});
});

it("names the browser tab after its heading", () => {
	document.title = "Sign in · LinkDen";
	const { rerender, unmount } = render(<AuthView title="Enter your code" focus="heading" />);
	expect(document.title).toBe("Enter your code · LinkDen");
	rerender(<AuthView title="Check your email" focus="heading" />);
	expect(document.title).toBe("Check your email · LinkDen");
	unmount();
	expect(document.title).toBe("Sign in · LinkDen");
});

it("describes the heading with the step and the sentence", () => {
	const description = () =>
		screen
			.getByRole("heading", { level: 1 })
			.getAttribute("aria-describedby")
			?.split(" ")
			.map((id) => document.getElementById(id)?.textContent);
	const { rerender } = render(
		<AuthView
			title="Title"
			focus="heading"
			progress={<p>Step 2 of 3: Your page</p>}
			description="Visitors can see this."
		/>,
	);
	expect(description()).toEqual(["Step 2 of 3: Your page", "Visitors can see this."]);
	rerender(<AuthView title="Title" focus="heading" />);
	expect(description()).toBeUndefined();
});

it("keeps the alert region mounted, and adds the sign-in link for an ended session", () => {
	const { rerender } = render(<AuthFormError message="" />);
	const alert = screen.getByRole("alert");
	rerender(<AuthFormError message="You're signed out." signIn />);
	expect(screen.getByRole("alert")).toBe(alert);
	expect(alert.textContent).toContain("You're signed out.");
	const link = screen.getByRole("link", { name: /^Sign in/ });
	expect(link.getAttribute("href")).toBe("/admin/login?tab=1");
	expect(link.getAttribute("target")).toBe("_blank");
});

describe("AuthFormStatus", () => {
	it("says how many fields are wrong, and a field's own error on leaving it", () => {
		const { rerender } = render(<AuthFormStatus errorCount={0} blurError={null} isBusy={false} />);
		expect(screen.getByRole("status").textContent).toBe("");
		rerender(<AuthFormStatus errorCount={2} blurError={null} isBusy={false} />);
		expect(screen.getByRole("status").textContent).toBe("2 fields need fixing");
		rerender(<AuthFormStatus errorCount={2} blurError="Email: Enter your email." isBusy={false} />);
		expect(screen.getByRole("status").textContent).toBe("Email: Enter your email.");
	});

	it("takes a field's error away when it is fixed", () => {
		const line = (blurError: string | null, errorCount = 0, attempt = 0) => (
			<AuthFormStatus
				attempt={attempt}
				errorCount={errorCount}
				blurError={blurError}
				isBusy={false}
			/>
		);
		const said = () => screen.getByRole("status").textContent;
		const { rerender } = render(line("Email: Enter your email."));
		expect(said()).toBe("Email: Enter your email.");
		rerender(line(null));
		expect(said()).toBe("");
		rerender(line("A"));
		rerender(line("B"));
		expect(said()).toBe("B");
		rerender(line(null, 2, 1));
		expect(said()).toBe("2 fields need fixing");
	});

	it("says a new count on the next try, not when one field is fixed", () => {
		const line = (attempt: number, errorCount: number) => (
			<AuthFormStatus attempt={attempt} errorCount={errorCount} blurError={null} isBusy={false} />
		);
		const { rerender } = render(line(1, 3));
		rerender(line(1, 2));
		expect(screen.getByRole("status").textContent).toBe("3 fields need fixing");
		rerender(line(2, 2));
		expect(screen.getByRole("status").textContent).toBe("2 fields need fixing");
	});

	it("says the same count again on the next try", () => {
		const line = (attempt: number, errorCount: number) => (
			<AuthFormStatus attempt={attempt} errorCount={errorCount} blurError={null} isBusy={false} />
		);
		const { rerender } = render(line(1, 1));
		const status = screen.getByRole("status");
		const watcher = new MutationObserver(() => {});
		watcher.observe(status, { childList: true, subtree: true });
		rerender(line(2, 1));
		expect(watcher.takeRecords().some(({ addedNodes }) => addedNodes.length > 0)).toBe(true);
		expect(status.textContent).toBe("1 field needs fixing");
		expect(screen.getByRole("status")).toBe(status);
		rerender(line(2, 1));
		expect(watcher.takeRecords()).toEqual([]);
		watcher.disconnect();
	});

	it("says after 20 seconds that a request is slow", () => {
		vi.useFakeTimers();
		render(<AuthFormStatus errorCount={0} blurError={null} isBusy />);
		act(() => void vi.advanceTimersByTime(19_000));
		expect(screen.getByRole("status").textContent).toBe("");
		act(() => void vi.advanceTimersByTime(1_000));
		expect(screen.getByRole("status").textContent).toMatch(/longer than usual/);
	});
});
