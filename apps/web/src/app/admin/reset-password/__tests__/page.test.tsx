import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const resetPassword = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth-client", () => ({ authClient: { resetPassword } }));
vi.mock("@/utils/trpc", () => ({
	trpc: {
		public: {
			getSetupStatus: {
				queryOptions: () => ({
					queryKey: ["getSetupStatus"],
					queryFn: async () => ({
						branding: {
							logoUrl: null,
							ppUrl: "https://example.com/privacy",
							ppText: null,
							tosUrl: null,
							tosText: null,
						},
					}),
				}),
			},
		},
	},
}));
vi.mock("next/navigation", () => ({
	useSearchParams: () => new URLSearchParams(window.location.search),
}));

import ResetPasswordPage from "../page";

function open(query: string) {
	window.history.replaceState(null, "", `/admin/reset-password${query}`);
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ResetPasswordPage />
		</QueryClientProvider>,
	);
}
const heading = () => screen.getByRole("heading", { level: 1 });
const field = () => screen.getByLabelText<HTMLInputElement>("New password");
async function save(password: string) {
	fireEvent.change(field(), { target: { value: password } });
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Set a new password" }));
	});
}

beforeEach(() => {
	resetPassword.mockReset().mockResolvedValue({ data: {}, error: null });
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	window.history.replaceState(null, "", "/");
});

describe("reset password", () => {
	it("never puts the password in the address before the script runs", () => {
		window.history.replaceState(null, "", "/admin/reset-password?token=abc");
		const served = document.createElement("div");
		served.innerHTML = renderToString(
			<QueryClientProvider client={new QueryClient()}>
				<ResetPasswordPage />
			</QueryClientProvider>,
		);
		const forms = [...served.querySelectorAll("form")];
		expect(
			forms.map((form) => ["method", "action", "enctype"].map((name) => form.getAttribute(name))),
		).toEqual([["post", null, null]]);
	});

	it("has the legal links under the card, like sign-in", async () => {
		open("?token=abc");
		const link = await screen.findByRole("link", { name: /^Privacy Policy/ });
		expect(screen.getByRole("main").contains(link)).toBe(false);
	});

	it("has one field, with the name a password manager looks for", () => {
		open("?token=abc");
		expect(document.querySelectorAll("form input")).toHaveLength(1);
		expect(field().name).toBe("new-password");
		expect(field().autocomplete).toBe("new-password");
		expect(field().type).toBe("password");
		expect(screen.getByRole("button", { name: "Show password" })).toBeTruthy();
	});

	it.each([
		["", "Enter a new password."],
		["short", "Use at least 8 characters."],
	])("says what is wrong with %j under the field", async (password, text) => {
		open("?token=abc");
		await save(password);
		expect(screen.getByText(text)).toBeTruthy();
		expect(field().getAttribute("aria-invalid")).toBe("true");
		expect(document.activeElement).toBe(field());
		expect(resetPassword).not.toHaveBeenCalled();
	});

	it("stays on the page after a change, with a link to sign in", async () => {
		vi.useFakeTimers();
		open("?token=abc");
		await save("a new password");
		expect(resetPassword).toHaveBeenCalledWith({ newPassword: "a new password", token: "abc" });
		expect(heading().textContent).toBe("Password changed");
		expect(document.activeElement).toBe(heading());
		expect(screen.getByText("Sign in with your new password.")).toBeTruthy();
		act(() => void vi.advanceTimersByTime(60_000));
		expect(heading().textContent).toBe("Password changed");
		expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/admin/login");
	});

	it("replaces the form when the link is dead", async () => {
		resetPassword.mockResolvedValue({
			data: null,
			error: { status: 400, code: "INVALID_TOKEN", message: "Invalid token" },
		});
		open("?token=abc");
		await save("a new password");
		expect(heading().textContent).toBe("This link doesn't work anymore");
		expect(document.querySelector("form")).toBeNull();
		expect(document.body.textContent).not.toContain("Invalid token");
		// Not "a new link": a site without email shows a command there instead.
		expect(
			screen.getByText("Reset links work once and last 1 hour. Start again below."),
		).toBeTruthy();
		expect(screen.getByRole("link", { name: "Reset your password" }).getAttribute("href")).toBe(
			"/admin/login?forgot=1",
		);
	});

	it.each([
		["?error=INVALID_TOKEN", "This link doesn't work anymore"],
		["", "This link is incomplete"],
	])("opens the right card for %j", (query, title) => {
		open(query);
		expect(heading().textContent).toBe(title);
		expect(screen.queryByLabelText("New password")).toBeNull();
	});

	it("locks the password while it is saved", async () => {
		let answer: (value: unknown) => void = () => {};
		resetPassword.mockReturnValue(
			new Promise((resolve) => {
				answer = resolve;
			}),
		);
		open("?token=abc");
		await save("a new password");
		expect(field().readOnly).toBe(true);
		await act(async () => answer({ data: null, error: { status: 500 } }));
		expect(field().readOnly).toBe(false);
	});

	it("can't be left while the password is saved", async () => {
		let answer: (value: unknown) => void = () => {};
		resetPassword.mockReturnValue(
			new Promise((resolve) => {
				answer = resolve;
			}),
		);
		open("?token=abc");
		const back = () => screen.queryByRole("link", { name: "Back to sign-in" });
		expect(back()?.getAttribute("href")).toBe("/admin/login");
		await save("a new password");
		expect(back()).toBeNull();
		const off = screen.getByRole<HTMLButtonElement>("button", { name: "Back to sign-in" });
		expect(off.disabled).toBe(true);
		await act(async () => answer({ data: null, error: { status: 500 } }));
		expect(back()?.getAttribute("href")).toBe("/admin/login");
	});

	it("says a refused password when Enter is pressed in the field", async () => {
		resetPassword.mockResolvedValue({
			data: null,
			error: { status: 400, code: "PASSWORD_TOO_SHORT" },
		});
		open("?token=abc");
		fireEvent.change(field(), { target: { value: "a new password" } });
		field().focus();
		await act(async () => void fireEvent.submit(field().form as HTMLFormElement));
		expect(screen.getByRole("status").textContent).toBe("Use at least 8 characters.");
	});

	it("keeps the password and marks no field when the server fails", async () => {
		resetPassword.mockResolvedValue({ data: null, error: { status: 500 } });
		open("?token=abc");
		await save("a new password");
		expect(screen.getByRole("alert").textContent).toMatch(/^The server had a problem/);
		expect(field().value).toBe("a new password");
		expect(field().getAttribute("aria-invalid")).not.toBe("true");
	});
});
