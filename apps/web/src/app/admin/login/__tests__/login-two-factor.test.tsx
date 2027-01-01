import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
	env: { NEXT_PUBLIC_SITE_URL: "http://localhost:3001" },
	signInEmail: vi.fn(),
	magicLink: vi.fn(),
	magicLinkEnabled: false,
	verifyTotp: vi.fn(),
	verifyBackupCode: vi.fn(),
	openEditor: vi.fn(),
	branding: null as Record<string, string> | null,
}));

vi.mock("@linkden/env/web", () => ({ env: auth.env }));
vi.mock("@/lib/auth-client", () => ({
	authClient: {
		signIn: { email: auth.signInEmail, magicLink: auth.magicLink },
		twoFactor: { verifyTotp: auth.verifyTotp, verifyBackupCode: auth.verifyBackupCode },
		requestPasswordReset: vi.fn(),
		getSession: async () => ({ data: null, error: null }),
		$fetch: vi.fn(),
	},
}));

vi.mock("@/utils/trpc", () => ({
	trpc: {
		public: {
			getSetupStatus: {
				queryOptions: () => ({
					queryKey: ["getSetupStatus"],
					queryFn: async () => ({
						completed: true,
						magicLinkEnabled: auth.magicLinkEnabled,
						branding: auth.branding ?? {},
					}),
				}),
			},
			hasUsers: {
				queryOptions: () => ({ queryKey: ["hasUsers"], queryFn: async () => ({ hasUsers: true }) }),
			},
		},
	},
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
	useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock("../redirect", async (original) => ({
	...(await original<typeof import("../redirect")>()),
	openEditor: auth.openEditor,
}));

import AdminLoginPage from "../page";

function renderLogin() {
	const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	return render(
		<QueryClientProvider client={qc}>
			<AdminLoginPage />
		</QueryClientProvider>,
	);
}

async function submitPassword() {
	fireEvent.change(screen.getByLabelText("Email"), { target: { value: "me@example.com" } });
	fireEvent.change(screen.getByLabelText("Password"), { target: { value: "correct horse" } });
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: /sign in$/i }));
	});
}

async function verify(label: string, code: string) {
	fireEvent.change(await screen.findByLabelText(label), { target: { value: code } });
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
	});
}

const APP_CODE = "Code from your app";
const TRUST = "Don't ask for a code on this device for 30 days";

describe("login with two-factor authentication", () => {
	// Vitest runs without globals, so RTL can't register its own cleanup.
	afterEach(() => {
		cleanup();
		window.history.replaceState(null, "", "/");
		vi.unstubAllEnvs();
	});

	beforeEach(() => {
		vi.clearAllMocks();
		auth.branding = null;
		auth.magicLinkEnabled = false;
		auth.signInEmail.mockResolvedValue({
			data: { twoFactorRedirect: true, twoFactorMethods: ["totp"] },
			error: null,
		});
	});

	it("hides dev login in production even when its public flag is set", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("NEXT_PUBLIC_DEV_LOGIN", "true");
		renderLogin();
		await screen.findByText("The editor for LinkDen");
		expect(screen.queryByRole("button", { name: /dev login/i })).toBeNull();
	});

	it("shows dev login on an explicitly enabled local development page", async () => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("NEXT_PUBLIC_DEV_LOGIN", "true");
		renderLogin();
		expect(await screen.findByRole("button", { name: "Dev login (bypass)" })).toBeTruthy();
	});

	it("uses shared site branding and ignores retained login-specific overrides", async () => {
		auth.branding = {
			siteName: "My LinkDen",
			logoUrl: "https://example.com/site-logo.png",
			loginLogoUrl: "https://example.com/legacy-logo.png",
			loginBgMode: "custom",
			loginBgCustomUrl: "https://example.com/legacy-background.png",
		};
		const { container } = renderLogin();
		expect(await screen.findByText("The editor for My LinkDen")).toBeTruthy();
		expect(container.querySelector('img[src="https://example.com/site-logo.png"]')).toBeTruthy();
		expect(container.querySelector('img[src="https://example.com/legacy-logo.png"]')).toBeNull();
		expect(container.querySelector('[style*="legacy-background"]')).toBeNull();
		expect(container.querySelector("aside")).toBeNull();
	});

	it.each(["123 456", "123-456", " 123456 "])(
		"asks for the app code instead of navigating without a session: %j",
		async (typed) => {
			auth.verifyTotp.mockResolvedValue({ data: { token: "t" }, error: null });
			renderLogin();
			await submitPassword();

			const code = await screen.findByLabelText<HTMLInputElement>(APP_CODE);
			await waitFor(() => expect(document.activeElement).toBe(code));
			expect(code.form?.getAttribute("method")).toBe("post");
			expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Enter your code");
			expect(auth.openEditor).not.toHaveBeenCalled();
			expect([code.name, code.autocomplete, code.inputMode]).toEqual([
				"code",
				"one-time-code",
				"numeric",
			]);
			// A pasted code with spaces must fit.
			expect(code.maxLength === -1 || code.maxLength >= 12).toBe(true);

			fireEvent.click(screen.getByText(TRUST));
			await verify(APP_CODE, typed);

			expect(auth.verifyTotp).toHaveBeenCalledWith({ code: "123456", trustDevice: true });
			await waitFor(() => expect(screen.getByText("Signing you in…")).toBeTruthy());
			expect(auth.openEditor).toHaveBeenCalledExactlyOnceWith("/admin");
		},
	);

	it("does not send a code that is too short", async () => {
		renderLogin();
		await submitPassword();
		await verify(APP_CODE, "1234");
		expect(screen.getByText("Enter all 6 digits of the code.")).toBeTruthy();
		expect(auth.verifyTotp).not.toHaveBeenCalled();
	});

	it("accepts a backup code and stays on the step when a code is wrong", async () => {
		auth.verifyBackupCode
			.mockResolvedValueOnce({
				data: null,
				error: { status: 401, code: "INVALID_BACKUP_CODE", message: "Invalid backup code" },
			})
			.mockResolvedValueOnce({ data: { token: "t" }, error: null });
		renderLogin();
		await submitPassword();
		fireEvent.click(await screen.findByText(TRUST));

		const backupAction = screen.getByRole("button", { name: "Use a backup code" });
		expect(backupAction.getAttribute("type")).toBe("button");
		fireEvent.click(backupAction);
		const code = screen.getByLabelText<HTMLInputElement>("Backup code");
		expect([code.name, code.autocomplete, code.inputMode]).toEqual(["backup-code", "off", "text"]);
		await verify("Backup code", " abcde-fghij ");
		// The hyphen stays, and so does the choice made on the app code.
		expect(auth.verifyBackupCode).toHaveBeenLastCalledWith({
			code: "abcde-fghij",
			trustDevice: true,
		});
		expect(
			screen.getByText("That backup code didn't work. Check it, or try one you haven't used.", {
				selector: "[data-slot='field-error'] *",
			}),
		).toBeTruthy();
		expect(screen.queryByText("Invalid backup code")).toBeNull();
		expect(document.activeElement).toBe(screen.getByLabelText("Backup code"));

		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
		});
		await waitFor(() => expect(screen.getByText("Signing you in…")).toBeTruthy());
	});

	it.each([
		["app", APP_CODE, "123456", "INVALID_CODE", /^That code didn't work/],
		["backup", "Backup code", "abcde-fghij", "INVALID_BACKUP_CODE", /^That backup code/],
	])(
		"says a refused %s code each time Enter is pressed in the field",
		async (kind, label, code, reason, text) => {
			const request = kind === "app" ? auth.verifyTotp : auth.verifyBackupCode;
			renderLogin();
			await submitPassword();
			if (kind === "backup")
				fireEvent.click(screen.getByRole("button", { name: "Use a backup code" }));
			const field = screen.getByLabelText<HTMLInputElement>(label);
			fireEvent.change(field, { target: { value: code } });
			field.focus();
			const status = screen.getByRole("status");
			for (let turn = 0; turn < 2; turn += 1) {
				let answer: (value: unknown) => void = () => {};
				request.mockReturnValue(
					new Promise((resolve) => {
						answer = resolve;
					}),
				);
				await act(async () => {
					fireEvent.submit(field.form as HTMLFormElement);
				});
				expect(status.textContent).toBe("");
				await act(async () => answer({ data: null, error: { status: 401, code: reason } }));
				expect(status.textContent).toMatch(text);
				expect(document.activeElement).toBe(field);
			}
			// From the button the focus moves, and the field is read with its message.
			screen.getByRole("button", { name: "Sign in" }).focus();
			request.mockResolvedValue({ data: null, error: { status: 401, code: reason } });
			await verify(label, code);
			expect(document.activeElement).toBe(field);
			expect(status.textContent).toBe("");
		},
	);

	it.each([
		["INVALID_TWO_FACTOR_COOKIE", 401, "That sign-in attempt expired. Sign in again."],
		[
			"TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
			400,
			"Too many wrong codes. Sign in again to enter a new one.",
		],
		// A 429, but not one that a minute helps.
		["ACCOUNT_TEMPORARILY_LOCKED", 429, "Too many wrong codes. Wait an hour, then sign in again."],
	])("returns to the password step on %s", async (code, status, text) => {
		auth.verifyTotp.mockResolvedValue({ data: null, error: { code, status, message: "Library" } });
		renderLogin();
		await submitPassword();
		const records: MutationRecord[] = [];
		const watcher = new MutationObserver((list) => void records.push(...list));
		watcher.observe(document.body, { childList: true, subtree: true });
		await verify(APP_CODE, "123456");
		watcher.disconnect();

		const alert = screen.getByRole("alert");
		expect(alert.textContent).toBe(text);
		// The words came into an alert that was there already, so they are announced.
		expect(records.some(({ target, addedNodes }) => target === alert && addedNodes.length)).toBe(
			true,
		);
		expect(screen.getByLabelText<HTMLInputElement>("Email").value).toBe("me@example.com");
		expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe("");
	});

	it("does not change the kind of code or go back while a code is checked", async () => {
		let answer: (value: unknown) => void = () => {};
		auth.verifyTotp.mockReturnValue(
			new Promise((resolve) => {
				answer = resolve;
			}),
		);
		renderLogin();
		await submitPassword();
		await verify(APP_CODE, "123456");
		for (const name of ["Use a backup code", "Back to sign-in"]) {
			const button = screen.getByRole("button", { name });
			expect(button.getAttribute("aria-disabled")).toBe("true");
			fireEvent.click(button);
			expect(screen.getByLabelText(APP_CODE)).toBeTruthy();
		}
		const trust = () => screen.getByRole("checkbox", { name: TRUST });
		const locked = () => [
			screen.getByLabelText<HTMLInputElement>(APP_CODE).readOnly,
			trust().getAttribute("aria-disabled") === "true",
		];
		expect(locked()).toEqual([true, true]);
		fireEvent.click(screen.getByText(TRUST));
		expect(trust().getAttribute("aria-checked")).toBe("false");

		await act(async () => answer({ data: null, error: { status: 401, code: "INVALID_CODE" } }));
		expect(locked()).toEqual([false, false]);
		expect(document.activeElement).toBe(screen.getByLabelText(APP_CODE));
		expect(screen.getByLabelText(APP_CODE).getAttribute("aria-invalid")).toBe("true");
		fireEvent.click(screen.getByRole("button", { name: "Use a backup code" }));
		expect(screen.getByLabelText("Backup code").getAttribute("aria-invalid")).not.toBe("true");
	});

	it("lets the words of the link buttons wrap", async () => {
		const wraps = (name: string) => {
			const { classList } = screen.getByRole("button", { name });
			return ["whitespace-normal", "h-auto", "max-w-[calc(100%+0.5rem)]"].every((part) =>
				classList.contains(part),
			);
		};
		renderLogin();
		await screen.findByLabelText("Email");
		expect(wraps("Forgot password?")).toBe(true);
		await submitPassword();
		expect(wraps("Use a backup code")).toBe(true);
		expect(wraps("Back to sign-in")).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Use a backup code" }));
		expect(wraps("Use your app instead")).toBe(true);
	});

	it.each([
		["http://localhost:3001", ""],
		["https://links.example.com", " --remote --db linkden-db"],
	])("shows the way back in when the backup codes are lost too: %s", async (site, live) => {
		auth.env.NEXT_PUBLIC_SITE_URL = site;
		const command = () =>
			screen.queryByText(`bun reset:password -- --email you@example.com --disable-2fa${live}`);
		renderLogin();
		await submitPassword();
		expect(command()).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Use a backup code" }));
		expect(command()).toBeTruthy();
		// Its button must not send the code.
		expect(command()?.closest("form")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Use your app instead" }));
		expect(command()).toBeNull();
	});

	it("says when the server can't be reached instead of failing silently", async () => {
		auth.signInEmail.mockRejectedValue(new TypeError("Failed to fetch"));
		renderLogin();
		await submitPassword();
		expect(await screen.findByText(/Couldn't reach the server/)).toBeTruthy();
		expect(screen.getByRole("button", { name: /sign in$/i }).hasAttribute("disabled")).toBe(false);
	});

	it("doesn't call a code wrong when the API is down behind the bridge", async () => {
		auth.verifyTotp.mockResolvedValue({ data: null, error: { status: 502 } });
		renderLogin();
		await submitPassword();
		await verify(APP_CODE, "123456");
		expect(screen.getByText(/Couldn't reach the server/)).toBeTruthy();
		expect(screen.queryByText(/That code didn't work/)).toBeNull();
		expect(screen.getByLabelText(APP_CODE).getAttribute("aria-invalid")).not.toBe("true");
	});

	it.each([
		[{ status: 429 }, /Too many attempts\. Wait a minute/],
		[
			{ status: 429, message: "Too many requests. Please try again later." },
			/Too many attempts\. Wait a minute/,
		],
		[{ status: 504 }, /Couldn't reach the server/],
		[{ status: 500 }, /The server had a problem\. .*server logs/],
		[
			{ status: 503, error: "Service unavailable: authentication is misconfigured" },
			/The server had a problem \(Service unavailable: authentication is misconfigured\)/,
		],
		[
			{ status: 401 },
			/^That email and password don't match\. Try again, or reset your password\.$/,
		],
	])("reports a failed sign-in %o as what it is", async (error, message) => {
		auth.signInEmail.mockResolvedValue({ data: null, error });
		renderLogin();
		await submitPassword();
		expect(await screen.findByText(message)).toBeTruthy();
	});

	it("moves focus to the result heading once a sign-in link is asked for", async () => {
		auth.magicLinkEnabled = true;
		auth.magicLink.mockResolvedValue({ data: {}, error: null });
		renderLogin();
		const send = await screen.findByRole("button", { name: "Email me a sign-in link" });
		fireEvent.change(screen.getByLabelText("Email"), { target: { value: "me@example.com" } });
		await act(async () => {
			fireEvent.click(send);
		});
		expect(document.activeElement).toBe(
			screen.getByRole("heading", { level: 1, name: "Check your email" }),
		);
	});

	it("opens the reset form from the reset page's new-link action", async () => {
		window.history.replaceState(null, "", "/admin/login?forgot=1");
		renderLogin();
		expect(await screen.findByRole("heading", { name: "Reset your password" })).toBeTruthy();
	});
});
