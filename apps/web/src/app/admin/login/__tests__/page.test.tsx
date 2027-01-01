import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	env: { NEXT_PUBLIC_SITE_URL: "" },
	signInEmail: vi.fn(),
	magicLink: vi.fn(),
	requestPasswordReset: vi.fn(),
	getSession: vi.fn(),
	fetch: vi.fn(),
	openEditor: vi.fn(),
	replace: vi.fn(),
	setupStatus: vi.fn(),
	setup: { magicLinkEnabled: true, emailConfigured: true },
	hasUsers: true,
}));

vi.mock("@linkden/env/web", () => ({ env: mocks.env }));
vi.mock("@/lib/auth-client", () => ({
	authClient: {
		signIn: { email: mocks.signInEmail, magicLink: mocks.magicLink },
		twoFactor: { verifyTotp: vi.fn(), verifyBackupCode: vi.fn() },
		requestPasswordReset: mocks.requestPasswordReset,
		getSession: mocks.getSession,
		$fetch: mocks.fetch,
	},
}));

vi.mock("@/utils/trpc", () => ({
	trpc: {
		public: {
			getSetupStatus: {
				queryOptions: () => ({
					queryKey: ["getSetupStatus"],
					queryFn: () => mocks.setupStatus(),
				}),
			},
			hasUsers: {
				queryOptions: () => ({
					queryKey: ["hasUsers"],
					queryFn: async () => ({ hasUsers: mocks.hasUsers }),
				}),
			},
		},
	},
}));

vi.mock("next/navigation", () => ({
	useRouter: () => ({ replace: mocks.replace }),
	useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock("../redirect", async (original) => ({
	...(await original<typeof import("../redirect")>()),
	openEditor: mocks.openEditor,
}));

import AdminLoginPage from "../page";

const EMAIL = "auth-setup@example.com";
const signedIn = { data: { user: { id: "1" } }, error: null };
const signedOut = { data: null, error: null };
const setupStatus = () => ({ completed: true, ...mocks.setup, branding: { siteName: "" } });

/** An answer that the test gives when it wants to. */
function later() {
	let answer: (value: unknown) => void = () => {};
	const promise = new Promise((resolve) => {
		answer = resolve;
	});
	return { promise, answer: (value: unknown) => act(async () => answer(value)) };
}

async function open(address = "/admin/login") {
	window.history.replaceState(null, "", address);
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	render(
		<QueryClientProvider client={client}>
			<AdminLoginPage />
		</QueryClientProvider>,
	);
	// Lets the session and the settings answer.
	await act(async () => {
		await Promise.resolve();
	});
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const heading = () => screen.getByRole("heading", { level: 1 });
const type = (label: string, value: string) =>
	fireEvent.change(field(label), { target: { value } });
async function press(name: string | RegExp) {
	await act(async () => {
		fireEvent.click(await screen.findByRole("button", { name }));
	});
}
async function signIn() {
	type("Email", EMAIL);
	type("Password", "correct horse");
	await press("Sign in");
}

beforeEach(() => {
	vi.clearAllMocks();
	mocks.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3001";
	mocks.setup = { magicLinkEnabled: true, emailConfigured: true };
	mocks.hasUsers = true;
	mocks.setupStatus.mockImplementation(async () => setupStatus());
	mocks.getSession.mockResolvedValue(signedOut);
	mocks.signInEmail.mockResolvedValue({ data: {}, error: null });
	mocks.magicLink.mockResolvedValue({ data: {}, error: null });
	mocks.requestPasswordReset.mockResolvedValue({ data: {}, error: null });
});

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllEnvs();
	window.history.replaceState(null, "", "/");
});

it.each(["", "?forgot=1", "?error=failed_to_create_session"])(
	"never puts what was typed in the address before the script runs: %j",
	(query) => {
		window.history.replaceState(null, "", `/admin/login${query}`);
		const served = document.createElement("div");
		served.innerHTML = renderToString(
			<QueryClientProvider client={new QueryClient()}>
				<AdminLoginPage />
			</QueryClientProvider>,
		);
		const forms = [...served.querySelectorAll("form")];
		expect(
			forms.map((form) => ["method", "action", "enctype"].map((name) => form.getAttribute(name))),
		).toEqual([["post", null, null]]);
	},
);

it("names the browser tab after the screen", async () => {
	document.title = "Sign in · LinkDen";
	await open();
	expect(document.title).toBe("Sign in · LinkDen");
	cleanup();
	await open("/admin/login?forgot=1");
	expect(document.title).toBe("Reset your password · LinkDen");
	await press("Back to sign-in");
	expect(document.title).toBe("Sign in · LinkDen");
});

it.each([
	["?from=/admin/design", "You're signed out. Sign in to open the page you asked for.", "H1"],
	["?from=/admin/setup", "You're signed out. Sign in to go on with setup.", "H1"],
	["", "The editor for LinkDen", "INPUT"],
	["?from=//evil.example", "The editor for LinkDen", "INPUT"],
])("says why it opened: %j", async (query, text, focused) => {
	await open(`/admin/login${query}`);
	expect(screen.getByText(text)).toBeTruthy();
	// News is heard with the heading. Without it the first field is ready to type in.
	expect(document.activeElement?.tagName).toBe(focused);
});

describe("password sign-in", () => {
	it("lets the words of a wide button wrap", async () => {
		await open();
		const { classList } = await screen.findByRole("button", { name: "Email me a sign-in link" });
		expect(classList.contains("whitespace-normal")).toBe(true);
		expect(classList.contains("h-auto")).toBe(true);
		expect(classList.contains("h-(--control-height-large)")).toBe(false);
	});

	const ways = ["Sign in", "Email me a sign-in link", "Dev login (bypass)"];
	it.each(ways)("turns the other ways to sign in off while one is running: %s", async (name) => {
		vi.stubEnv("NODE_ENV", "development");
		vi.stubEnv("NEXT_PUBLIC_DEV_LOGIN", "true");
		const request = later();
		const requests = [mocks.signInEmail, mocks.magicLink, mocks.fetch];
		for (const start of requests) start.mockReturnValue(request.promise);
		await open();
		type("Email", EMAIL);
		type("Password", "correct horse");
		const buttons = ways.map((way) => screen.getByRole("button", { name: way }));
		const off = () => buttons.map((button) => button.hasAttribute("disabled"));
		await press(name);
		expect(off()).toEqual(ways.map((way) => way !== name));
		expect(buttons[ways.indexOf(name)]?.getAttribute("aria-busy")).toBe("true");
		await act(async () => {
			for (const button of buttons) fireEvent.click(button);
		});
		expect(requests.flatMap((start) => start.mock.calls)).toHaveLength(1);
		await request.answer({ data: null, error: { status: 500 } });
		expect(off()).toEqual([false, false, false]);
		expect(screen.getByRole("alert").textContent).not.toBe("");
	});

	it("gives password managers the right names", async () => {
		await open();
		expect(field("Email").name).toBe("email");
		expect(field("Email").autocomplete).toBe("username");
		expect(field("Email").type).toBe("email");
		expect(field("Password").name).toBe("password");
		expect(field("Password").autocomplete).toBe("current-password");
		expect(field("Email").form).toBe(field("Password").form);
	});

	it("keeps the email and selects the password when they don't match", async () => {
		mocks.signInEmail.mockResolvedValue({
			data: null,
			error: { status: 401, code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email" },
		});
		await open();
		await signIn();

		const password = field("Password");
		expect(field("Email").value).toBe(EMAIL);
		expect(field("Email").getAttribute("aria-invalid")).not.toBe("true");
		expect(document.activeElement).toBe(password);
		expect([password.selectionStart, password.selectionEnd]).toEqual([0, "correct horse".length]);
		expect(password.getAttribute("aria-invalid")).toBe("true");
		const message = screen.getByText(/^That email and password don't match/);
		const described = password.getAttribute("aria-describedby")?.split(" ") ?? [];
		expect(described.some((id) => document.getElementById(id)?.contains(message))).toBe(true);
	});

	it("says a refused password each time Enter is pressed in the field", async () => {
		const refused = { data: null, error: { status: 401, code: "INVALID_EMAIL_OR_PASSWORD" } };
		await open();
		// Said on the way out, and right again later: it must not come back.
		type("Email", "x");
		fireEvent.blur(field("Email"));
		const status = screen.getByRole("status");
		expect(status.textContent).toMatch(/^Email: /);
		type("Email", EMAIL);
		type("Password", "correct horse");
		field("Password").focus();
		for (let turn = 0; turn < 2; turn += 1) {
			const request = later();
			mocks.signInEmail.mockReturnValue(request.promise);
			await act(async () => {
				fireEvent.submit(field("Password").form as HTMLFormElement);
			});
			if (turn > 0) expect(status.textContent).toBe("");
			await request.answer(refused);
			expect(status.textContent).toMatch(/^That email and password don't match/);
			expect(document.activeElement).toBe(field("Password"));
		}
		type("Password", "other");
		expect(status.textContent).toBe("");

		// From the button the focus moves, and the field is read with its message.
		screen.getByRole("button", { name: "Sign in" }).focus();
		mocks.signInEmail.mockResolvedValue(refused);
		await press("Sign in");
		expect(document.activeElement).toBe(field("Password"));
		expect(status.textContent).toBe("");

		// A count that is found next is not lost with the refusal.
		await act(async () => {
			fireEvent.submit(field("Password").form as HTMLFormElement);
		});
		expect(status.textContent).toMatch(/^That email/);
		field("Password").value = "";
		await act(async () => {
			fireEvent.submit(field("Password").form as HTMLFormElement);
		});
		expect(status.textContent).toBe("1 field needs fixing");
		expect(status.isConnected).toBe(true);
	});

	it("marks no field when the server is at fault", async () => {
		mocks.signInEmail.mockResolvedValue({ data: null, error: { status: 500 } });
		await open();
		await signIn();
		expect(screen.getByRole("alert").textContent).toMatch(/^The server had a problem/);
		expect(document.querySelector("[aria-invalid='true']")).toBeNull();
		expect(field("Password").value).toBe("correct horse");
	});

	it("names each empty field and goes to the first", async () => {
		await open();
		await press("Sign in");
		expect(screen.getByText("Enter your email.")).toBeTruthy();
		expect(screen.getByText("Enter your password.")).toBeTruthy();
		expect(document.activeElement).toBe(field("Email"));
		expect(mocks.signInEmail).not.toHaveBeenCalled();
	});

	it("sends the choice to stay signed in, on by default", async () => {
		await open();
		await signIn();
		expect(mocks.signInEmail).toHaveBeenLastCalledWith({
			email: EMAIL,
			password: "correct horse",
			rememberMe: true,
		});
	});

	it("sends the choice not to stay signed in", async () => {
		await open();
		fireEvent.click(screen.getByRole("checkbox", { name: "Keep me signed in" }));
		await signIn();
		expect(mocks.signInEmail.mock.lastCall?.[0]).toMatchObject({ rememberMe: false });
	});

	it("sends one sign-in for two presses", async () => {
		mocks.signInEmail.mockReturnValue(later().promise);
		await open();
		await signIn();
		await act(async () => {
			fireEvent.submit(document.querySelector("form") as HTMLFormElement);
		});
		expect(mocks.signInEmail).toHaveBeenCalledTimes(1);
	});

	it("keeps the screen until a sign-in is answered", async () => {
		const request = later();
		mocks.signInEmail.mockReturnValue(request.promise);
		await open();
		await signIn();
		const remember = () => screen.getByRole("checkbox", { name: "Keep me signed in" });
		const locked = () => [
			field("Email").readOnly,
			field("Password").readOnly,
			remember().getAttribute("aria-disabled") === "true",
		];
		expect(locked()).toEqual([true, true, true]);
		fireEvent.click(screen.getByText("Keep me signed in"));
		expect(remember().getAttribute("aria-checked")).toBe("true");
		await press("Forgot password?");
		expect(heading().textContent).toBe("Sign in");
		await request.answer({ data: null, error: { status: 500 } });
		expect(locked()).toEqual([false, false, false]);
		await press("Forgot password?");
		expect(heading().textContent).toBe("Reset your password");
	});

	it("counts the wrong fields again on each press", async () => {
		await open();
		const status = () => screen.getByRole("status").textContent;
		await press("Sign in");
		expect(status()).toBe("2 fields need fixing");
		type("Email", EMAIL);
		expect(status()).toBe("2 fields need fixing");
		await press("Sign in");
		expect(status()).toBe("1 field needs fixing");
	});

	it("opens the page that was asked for", async () => {
		await open("/admin/login?from=%2Fadmin%2Finbox%3Fmessage%3Dabc-1");
		await signIn();
		expect(mocks.openEditor).toHaveBeenCalledExactlyOnceWith("/admin/inbox?message=abc-1");
	});

	it("goes to setup when there is no account yet", async () => {
		mocks.hasUsers = false;
		await open();
		await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/admin/setup"));
	});
});

describe("with a session already", () => {
	beforeEach(() => mocks.getSession.mockResolvedValue(signedIn));

	it("goes on at once", async () => {
		await open("/admin/login?from=/admin/setup");
		await waitFor(() => expect(mocks.openEditor).toHaveBeenCalledWith("/admin/setup"));
	});

	it.each(["?forgot=1", "?email-change=done", "?error=INVALID_TOKEN"])(
		"stays for %s",
		async (query) => {
			await open(`/admin/login${query}`);
			expect(mocks.openEditor).not.toHaveBeenCalled();
			expect(screen.queryByText("Signing you in…")).toBeNull();
		},
	);
});

it("ends in the tab that was opened to sign in again", async () => {
	await open("/admin/login?tab=1");
	await signIn();
	expect(heading().textContent).toBe("You're signed in");
	expect(document.activeElement).toBe(heading());
	expect(screen.getByText("Go back to your other tab. Your changes are still there.")).toBeTruthy();
	expect(screen.getByRole("link", { name: "Open the editor here" }).getAttribute("href")).toBe(
		"/admin",
	);
	expect(mocks.openEditor).not.toHaveBeenCalled();
});

describe("asking for an email", () => {
	it.each([
		["", "/admin", "/admin/login"],
		["?from=//evil.example", "/admin", "/admin/login"],
		["?from=/admin/setup", "/admin/setup", "/admin/login?from=%2Fadmin%2Fsetup"],
		[
			"?from=%2Fadmin%2Finbox%3Fmessage%3Dabc-1",
			"/admin/inbox?message=abc-1",
			"/admin/login?from=%2Fadmin%2Finbox%3Fmessage%3Dabc-1",
		],
		["?tab=1", "/admin/login?tab=1", "/admin/login?tab=1"],
	])("a sign-in link that fails keeps the way back: %s", async (query, target, failed) => {
		await open(`/admin/login${query}`);
		type("Email", EMAIL);
		await press("Email me a sign-in link");
		const asked = mocks.magicLink.mock.calls[0]?.[0] as Record<string, string>;
		expect(asked.callbackURL).toBe(target);
		// Better Auth decodes this once more when the link is opened, and then allows one "?".
		const decoded = decodeURIComponent(asked.errorCallbackURL ?? "");
		expect(decoded).toBe(failed);
		expect(decoded.split("?").length).toBeLessThanOrEqual(2);

		// The address a dead link opens, as the server builds it.
		const dead = new URL(decoded, window.location.origin);
		dead.searchParams.set("error", "INVALID_TOKEN");
		const address = `${dead.pathname}${dead.search}`;
		cleanup();
		await open(address);
		await press("Email me a new link");
		type("Email", EMAIL);
		await press("Email me a sign-in link");
		expect(mocks.magicLink.mock.calls[1]?.[0]).toEqual(asked);

		cleanup();
		await open(address);
		await press("Use your password");
		await signIn();
		if (query === "?tab=1") {
			expect(heading().textContent).toBe("You're signed in");
			expect(mocks.openEditor).not.toHaveBeenCalled();
		} else {
			expect(mocks.openEditor).toHaveBeenCalledExactlyOnceWith(target);
		}
	});

	it("reads the same for every address and never says that anything was sent", async () => {
		const seen: string[] = [];
		// The API answers both the same way; the screen must not add a hint of its own.
		for (const email of [EMAIL, "nobody@example.com"]) {
			await open();
			type("Email", email);
			await press("Email me a sign-in link");
			expect(document.activeElement).toBe(heading());
			seen.push(document.body.textContent?.replaceAll(email, "{email}") ?? "");
			cleanup();
		}
		expect(seen[0]).toBe(seen[1]);
		expect(seen[0]).toContain(
			"Check {email} for a sign-in link. It works once, for 10 minutes. Nothing there? Check spam, or sign in with your password.",
		);
		expect(seen[0]).not.toMatch(/\bsent\b/i);
	});

	it("asks for a reset link and says what to check", async () => {
		await open();
		type("Email", EMAIL);
		await press("Forgot password?");
		expect(heading().textContent).toBe("Reset your password");
		expect(field("Email").value).toBe(EMAIL);
		expect(field("Email").autocomplete).toBe("email");
		await press("Send reset link");
		expect(mocks.requestPasswordReset).toHaveBeenCalledWith({
			email: EMAIL,
			redirectTo: `${window.location.origin}/admin/reset-password`,
		});
		const text = `Check ${EMAIL} for a link to set a new password. It works once, for 1 hour.`;
		expect(document.body.textContent).toContain(text);
		expect(document.body.textContent).not.toMatch(/\bsent\b/i);
		// The address is what the person has to check.
		const address = screen.getByText(EMAIL);
		expect(address.tagName).toBe("SPAN");
		expect(address.classList.contains("text-foreground")).toBe(true);
	});

	const goBack = () =>
		act(async () => {
			window.history.back();
			await new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
		});

	it("goes back to the password with the browser's Back", async () => {
		await open();
		await press("Forgot password?");
		expect(heading().textContent).toBe("Reset your password");
		await goBack();
		expect(heading().textContent).toBe("Sign in");
	});

	it("does not go back while the request runs", async () => {
		const request = later();
		mocks.requestPasswordReset.mockReturnValue(request.promise);
		await open();
		type("Email", EMAIL);
		await press("Forgot password?");
		await press("Send reset link");
		await goBack();
		expect(heading().textContent).toBe("Reset your password");
		await request.answer({ data: {}, error: null });
		expect(heading().textContent).toBe("Check your email");
		await goBack();
		expect(heading().textContent).toBe("Sign in");
	});

	it.each(["Back to sign-in", "Send reset link"])(
		"forgets the reset form once it was left: %s",
		async (button) => {
			await open("/admin/login?forgot=1&from=/admin/design");
			type("Email", EMAIL);
			// Still there while the form is open, for a reload.
			expect(window.location.search).toContain("forgot=1");
			await press(button);
			expect(heading().textContent).not.toBe("Reset your password");
			expect(window.location.search).toBe("?from=%2Fadmin%2Fdesign");
		},
	);

	it("keeps the address when asking fails", async () => {
		mocks.requestPasswordReset.mockResolvedValue({
			data: null,
			error: { status: 400, message: "Reset password isn't enabled" },
		});
		await open("/admin/login?forgot=1");
		type("Email", EMAIL);
		await press("Send reset link");
		expect(screen.getByRole("alert").textContent).toBe("Couldn't send the link. Try again.");
		expect(field("Email").value).toBe(EMAIL);
	});

	it("keeps the reset form until the request is answered", async () => {
		const request = later();
		mocks.requestPasswordReset.mockReturnValue(request.promise);
		await open("/admin/login?forgot=1");
		type("Email", EMAIL);
		await press("Send reset link");
		expect(field("Email").readOnly).toBe(true);
		await press("Back to sign-in");
		expect(heading().textContent).toBe("Reset your password");
		await request.answer({ data: {}, error: null });
		expect(heading().textContent).toBe("Check your email");
	});

	it("frees the address when asking for a reset link fails", async () => {
		const request = later();
		mocks.requestPasswordReset.mockReturnValue(request.promise);
		await open("/admin/login?forgot=1");
		type("Email", EMAIL);
		await press("Send reset link");
		expect(field("Email").readOnly).toBe(true);
		await request.answer({ data: null, error: { status: 500 } });
		expect(field("Email").readOnly).toBe(false);
	});

	it("asks whether email is set up before it asks for a reset link", async () => {
		const status = later();
		mocks.setupStatus.mockReturnValue(status.promise);
		await open("/admin/login?forgot=1");
		type("Email", EMAIL);
		await press("Send reset link");
		expect(mocks.requestPasswordReset).not.toHaveBeenCalled();
		await status.answer({ ...setupStatus(), emailConfigured: false });
		await waitFor(() => expect(heading().textContent).toBe("Email isn't set up"));
		expect(document.activeElement).toBe(heading());
		expect(mocks.requestPasswordReset).not.toHaveBeenCalled();
	});

	it("says so when that check fails, and asks again", async () => {
		mocks.setupStatus.mockRejectedValue(new TypeError("Failed to fetch"));
		await open("/admin/login?forgot=1");
		type("Email", EMAIL);
		await press("Send reset link");
		await waitFor(() =>
			expect(screen.getByRole("alert").textContent).toMatch(/^Couldn't reach the server/),
		);
		expect(mocks.requestPasswordReset).not.toHaveBeenCalled();
		mocks.setupStatus.mockResolvedValue(setupStatus());
		await press("Send reset link");
		await waitFor(() => expect(heading().textContent).toBe("Check your email"));
	});

	it("can ask again after 30 seconds", async () => {
		await open();
		type("Email", EMAIL);
		vi.useFakeTimers();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
		});
		const again = screen.getByRole("button", { name: "Send it again" });
		expect(again.getAttribute("aria-disabled")).toBe("true");
		await act(async () => {
			fireEvent.click(again);
		});
		expect(mocks.magicLink).toHaveBeenCalledTimes(1);
		const status = screen.getByRole("status");
		expect(status.textContent).toBe("");
		act(() => void vi.advanceTimersByTime(30_000));
		expect(status.textContent).toBe("You can ask for another link now.");
		await act(async () => {
			fireEvent.click(again);
		});
		expect(mocks.magicLink).toHaveBeenCalledTimes(2);
		expect(again.getAttribute("aria-disabled")).toBe("true");
		expect(status.textContent).toBe("Asked for another link. Check your email again.");
	});

	it("says each time that another link was asked for", async () => {
		const ASKED = "Asked for another link. Check your email again.";
		await open();
		type("Email", EMAIL);
		vi.useFakeTimers();
		await act(async () => {
			fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
		});
		const status = screen.getByRole("status");
		const again = async () => {
			act(() => void vi.advanceTimersByTime(30_000));
			await act(async () => {
				fireEvent.click(screen.getByRole("button", { name: "Send it again" }));
			});
		};
		await again();
		expect(status.textContent).toBe(ASKED);

		const request = later();
		mocks.magicLink.mockReturnValue(request.promise);
		await again();
		expect(status.textContent).toBe("");
		await request.answer({ data: {}, error: null });
		expect(status.textContent).toBe(ASKED);
		expect(status.isConnected).toBe(true);

		// The old words don't come back next to the error.
		mocks.magicLink.mockResolvedValue({ data: null, error: { status: 500 } });
		await again();
		expect(screen.getByRole("alert").textContent).not.toBe("");
		expect(status.textContent).toBe("");
	});

	it.each([
		[
			"http://localhost:3001",
			"bun reset:password -- --email you@example.com",
			"For your live site, add --remote --db and the name of its database, usually linkden-db.",
		],
		[
			"https://links.example.com",
			"bun reset:password -- --email you@example.com --remote --db linkden-db",
			"If your site's database has another name, change linkden-db to that name.",
		],
	])("gives the command when email isn't set up: %s", async (site, text, advice) => {
		mocks.env.NEXT_PUBLIC_SITE_URL = site;
		mocks.setup = { magicLinkEnabled: true, emailConfigured: false };
		await open();
		await press("Forgot password?");
		expect(heading().textContent).toBe("Email isn't set up");
		// On its own, so it can be copied whole.
		const command = screen.getByText(text);
		expect(command.closest("pre")?.textContent).toBe(command.textContent);
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
		await press("Copy command");
		vi.unstubAllGlobals();
		expect(writeText).toHaveBeenCalledWith(text);
		const name = screen.getByText("linkden-db");
		expect(name.closest("p")?.textContent).toBe(advice);
		expect(name.classList).toContain("bg-muted");
		await press("Back to sign-in");
		expect(screen.queryByRole("button", { name: /sign-in link/ })).toBeNull();
	});
});

describe("links from emails", () => {
	const changes = [
		["email-change=next", "One more step", /^Check your new address for one more link\./],
		["email-change=done", "Your email is changed", /^Use your new address/],
		[
			"email-change=next&error=SECRET_VALUE",
			"This link doesn't work anymore",
			/^It may be old or already used\. Check the email under Settings, Account\./,
		],
	] as const;

	it.each(changes)("?%s signed in", async (query, title, text) => {
		mocks.getSession.mockResolvedValue(signedIn);
		await open(`/admin/login?${query}`);
		expect(heading().textContent).toBe(title);
		expect(document.activeElement).toBe(heading());
		expect(screen.getByText(text)).toBeTruthy();
		const account = await screen.findByRole("link", { name: "Go to Account" });
		expect(account.getAttribute("href")).toBe("/admin/settings");
		expect(window.location.search).toBe("");
		expect(document.body.textContent).not.toMatch(/SECRET_VALUE|\bsent\b/i);
		expect(mocks.openEditor).not.toHaveBeenCalled();
	});

	it.each(changes)("?%s signed out", async (query, title, text) => {
		await open(`/admin/login?${query}`);
		expect(heading().textContent).toBe(title);
		expect(screen.getByText(text)).toBeTruthy();
		expect(window.location.search).toBe("");
		await press("Sign in");
		expect(field("Password")).toBeTruthy();
	});

	it.each(["INVALID_TOKEN", "<b>anything</b>"])("a dead sign-in link: %s", async (error) => {
		await open(`/admin/login?error=${encodeURIComponent(error)}&from=/admin/inbox`);
		expect(heading().textContent).toBe("This link doesn't work anymore");
		expect(document.activeElement).toBe(heading());
		expect(screen.getByText("Sign-in links work once and last 10 minutes.")).toBeTruthy();
		expect(document.body.textContent).not.toContain(error);
		// Only the part that was read goes.
		expect(window.location.search).toBe("?from=%2Fadmin%2Finbox");
		expect(await screen.findByRole("button", { name: "Use your password" })).toBeTruthy();
		await press("Email me a new link");
		type("Email", EMAIL);
		await press("Email me a sign-in link");
		expect(mocks.magicLink).toHaveBeenCalledTimes(1);
		expect(heading().textContent).toBe("Check your email");
	});

	it("does not swap the button of a dead link", async () => {
		const status = later();
		mocks.setupStatus.mockReturnValue(status.promise);
		await open("/admin/login?error=INVALID_TOKEN");
		const [first] = screen.getAllByRole("button");
		expect(first?.getAttribute("aria-busy")).toBe("true");
		expect(first?.textContent).toContain("Checking…");
		await status.answer(setupStatus());
		await waitFor(() => expect(first?.getAttribute("aria-busy")).toBeNull());
		expect(first?.isConnected).toBe(true);
		expect(first?.textContent).toContain("Email me a new link");
	});

	it("opens the password from a dead link before the settings answer", async () => {
		mocks.setupStatus.mockReturnValue(later().promise);
		await open("/admin/login?error=INVALID_TOKEN");
		await press("Use your password");
		expect(heading().textContent).toBe("Sign in");
	});

	it("asks for the password when two-factor sign-in blocks the link", async () => {
		await open("/admin/login?error=failed_to_create_session");
		expect(heading().textContent).toBe("Enter your password");
		expect(document.activeElement).toBe(heading());
		expect(
			screen.getByText("Two-factor sign-in is on, so an email link can't sign you in."),
		).toBeTruthy();
		expect(field("Password")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /sign-in link/ })).toBeNull();
		expect(window.location.search).toBe("");
	});
});
