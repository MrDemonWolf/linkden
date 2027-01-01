import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
	enable: vi.fn(),
	verifyTotp: vi.fn(),
	disable: vi.fn(),
	generateBackupCodes: vi.fn(),
}));
const toast = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	info: vi.fn(),
	dismiss: vi.fn(),
}));
vi.mock("@/lib/auth-client", () => ({ authClient: { twoFactor: auth } }));
vi.mock("@/hooks/use-admin-session", () => ({ reportSignedOut: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/save-file", () => ({ saveFile: vi.fn() }));
vi.mock("qrcode", () => ({ toDataURL: vi.fn(async () => "data:image/png;base64,fixture") }));

import { requestDiscard, useAnyUnsaved } from "@/hooks/use-unsaved-changes";
import { saveFile } from "@/lib/save-file";
import { TwoFactorDialog, type TwoFactorMode } from "../two-factor-dialog";

const changed = vi.fn();
let rerender = () => {};
function Host({ mode }: { mode: TwoFactorMode }) {
	const [open, setOpen] = useState(false);
	const [, setTick] = useState(0);
	rerender = () => setTick((n) => n + 1);
	return (
		<>
			<button type="button" onClick={() => setOpen(true)}>
				open
			</button>
			<output>{String(useAnyUnsaved())}</output>
			<TwoFactorDialog mode={mode} open={open} onOpenChange={setOpen} onChange={changed} />
		</>
	);
}

const SETUP = {
	data: {
		method: "totp",
		totpURI: "otpauth://totp/LinkDen:admin?secret=ABCDEFGHIJ&issuer=LinkDen",
		backupCodes: ["code-one", "code-two"],
	},
	error: null,
};
const refused = (code: string, status = 400) => ({
	data: null,
	error: { code, status, message: "RAW LIBRARY TEXT" },
});
const press = async (name: string) => {
	await act(async () => {
		fireEvent.click(screen.getByRole("button", { name }));
	});
};
const type = (label: string, value: string) =>
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
const start = async (mode: TwoFactorMode = "on") => {
	render(<Host mode={mode} />);
	await press("open");
};
const toCodeStep = async () => {
	await start();
	type("Current password", "secret-password");
	await press("Continue");
	await screen.findByLabelText("Code from the app");
};
const toSaveStep = async () => {
	await toCodeStep();
	type("Code from the app", "123456");
	await press("Turn on");
	await screen.findByRole("dialog", { name: "Save your backup codes" });
};
const CHECK_FIRST = "Check the box after you save your codes.";
const expectAsked = async () => {
	const box = screen.getByRole("checkbox", { name: "I saved these codes" });
	expect(box).toHaveAccessibleDescription(CHECK_FIRST);
	expect(box).toHaveAttribute("aria-invalid", "true");
	await waitFor(() => expect(box).toHaveFocus());
	expect(screen.getByRole("dialog", { name: "Save your backup codes" })).toBeTruthy();
};

beforeEach(() => {
	vi.clearAllMocks();
	auth.enable.mockReset().mockResolvedValue(SETUP);
	auth.verifyTotp.mockReset().mockResolvedValue({ data: {}, error: null });
	auth.disable.mockReset().mockResolvedValue({ data: {}, error: null });
	auth.generateBackupCodes.mockReset().mockResolvedValue({
		data: { status: true, backupCodes: ["new-one", "new-two"] },
		error: null,
	});
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("Turning two-factor sign-in on", () => {
	it("goes through password, key and code, then backup codes", async () => {
		await start();
		const first = screen.getByRole("dialog", { name: "Turn on two-factor sign-in" });
		expect(first).toHaveAccessibleDescription(
			/^Step 1 of 3\..* Devices that are already signed in stay signed in\. To sign them out, change your password\.$/,
		);
		const password = screen.getByLabelText("Current password");
		expect(password).toHaveAttribute("name", "password");
		expect(password).toHaveAttribute("autocomplete", "current-password");
		type("Current password", "secret-password");
		await press("Continue");
		expect(auth.enable).toHaveBeenCalledWith({ password: "secret-password" });

		const code = await screen.findByLabelText("Code from the app");
		const second = screen.getByRole("dialog", { name: "Turn on two-factor sign-in" });
		// The field shows no example, so the step says how long the code is.
		expect(second).toHaveAccessibleDescription(/^Step 2 of 3\..* 6-digit code/);
		expect(code).toHaveAttribute("name", "code");
		expect(code).toHaveAttribute("autocomplete", "one-time-code");
		expect(code).toHaveAttribute("inputmode", "numeric");
		// The codes are held back until the app's code is accepted.
		expect(document.body.textContent).not.toContain("code-one");
		expect(changed).not.toHaveBeenCalled();

		type("Code from the app", "123 456");
		await press("Turn on");
		expect(auth.verifyTotp).toHaveBeenCalledWith({ code: "123456" });
		const third = await screen.findByRole("dialog", { name: "Save your backup codes" });
		expect(third).toHaveAccessibleDescription(
			"Step 3 of 3. Two-factor sign-in is on. Save these codes in case you lose your phone. Each one works once, and LinkDen won't show them again.",
		);
		expect(changed).toHaveBeenCalledWith(true);
		expect(screen.getByText("code-one")).toBeTruthy();
		expect(screen.getByText("code-two")).toBeTruthy();
		expect(third).toHaveTextContent(
			"If you lose these codes, choose Get new codes under Settings, Account. If you lose your phone too, you can only get back in with a command in your LinkDen folder.",
		);
		expect(screen.getByRole("link", { name: /^How to get back in/ })).toHaveAttribute(
			"href",
			expect.stringMatching(/\/docs\/guide\/security#account-recovery$/),
		);

		fireEvent.click(screen.getByRole("checkbox", { name: "I saved these codes" }));
		await press("Done");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(document.body.textContent).not.toContain("code-one");
	});

	it("accepts a code pasted with a hyphen", async () => {
		await toCodeStep();
		type("Code from the app", " 123-456 ");
		await press("Turn on");
		expect(auth.verifyTotp).toHaveBeenCalledWith({ code: "123456" });
	});

	it("shows a wrong password at its field, in LinkDen's words", async () => {
		auth.enable.mockResolvedValue(refused("INVALID_PASSWORD"));
		await start();
		type("Current password", "wrong");
		await press("Continue");
		const field = screen.getByLabelText("Current password");
		await waitFor(() =>
			expect(field).toHaveAccessibleDescription("That isn't your current password."),
		);
		await waitFor(() => expect(field).toHaveFocus());
		expect(document.body.textContent).not.toContain("RAW LIBRARY TEXT");
		type("Current password", "wrong2");
		expect(field).not.toHaveAttribute("aria-invalid");
	});

	it("shows a wrong code at its field, keeps the focus there and keeps the key", async () => {
		auth.verifyTotp.mockResolvedValue(refused("INVALID_CODE", 401));
		await toCodeStep();
		type("Code from the app", "000000");
		await press("Turn on");
		const field = screen.getByLabelText("Code from the app");
		await waitFor(() =>
			expect(field).toHaveAccessibleDescription(
				"That code didn't work. Try the newest one in your app.",
			),
		);
		await waitFor(() => expect(field).toHaveFocus());
		expect(field).toHaveValue("000000");
		expect(screen.getByText("ABCD EFGH IJ")).toBeTruthy();
		expect(document.body.textContent).not.toContain("RAW LIBRARY TEXT");
		expect(changed).not.toHaveBeenCalled();
	});

	it("doesn't send a code that is too short", async () => {
		await toCodeStep();
		type("Code from the app", "12345");
		await press("Turn on");
		expect(auth.verifyTotp).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Code from the app")).toHaveAccessibleDescription(
			"Enter the 6-digit code.",
		);
	});

	it("keeps the code and the key when the server can't be reached", async () => {
		auth.verifyTotp.mockRejectedValue(new Error("PRIVATE_TRANSPORT_PAYLOAD"));
		await toCodeStep();
		type("Code from the app", "123456");
		await press("Turn on");
		expect(await screen.findByRole("alert")).toBeTruthy();
		expect(document.body.textContent).not.toContain("PRIVATE_TRANSPORT_PAYLOAD");
		expect(screen.getByLabelText("Code from the app")).toHaveValue("123456");
		await press("Turn on");
		expect(auth.verifyTotp).toHaveBeenCalledTimes(2);
		expect(auth.enable).toHaveBeenCalledTimes(1);
	});

	it.each(["Cancel", "Escape"])("leaves it off after %s on the code step", async (way) => {
		await toCodeStep();
		if (way === "Cancel") await press("Cancel");
		else fireEvent.keyDown(screen.getByLabelText("Code from the app"), { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(changed).not.toHaveBeenCalled();
		expect(auth.verifyTotp).not.toHaveBeenCalled();
	});

	it.each([
		["a mouse", false, "Can't scan it? Type this key instead"],
		["touch", true, "Copy this key into your authenticator app"],
	])("puts the QR code and the key in order for %s", async (_name, isTouch, words) => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: isTouch && query === "(pointer: coarse)",
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		await toCodeStep();
		const picture = await screen.findByRole("img", { name: "QR code for your authenticator app" });
		// Square at any text size: a fixed size would stretch where the dialog is narrower.
		expect(picture).toHaveClass("aspect-square", "h-auto", "w-full", "max-w-50");
		const order = picture.compareDocumentPosition(screen.getByText(words));
		expect(order).toBe(
			isTouch ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING,
		);
		if (isTouch) {
			expect(screen.getByText("Setting up on another device? Scan this code")).toBeTruthy();
		}
	});

	it("copies the key without spaces", async () => {
		const writeText = vi.fn(async () => {});
		vi.stubGlobal(
			"navigator",
			Object.assign(Object.create(navigator), { clipboard: { writeText } }),
		);
		await toCodeStep();
		await press("Copy key");
		expect(writeText).toHaveBeenCalledWith("ABCDEFGHIJ");
		expect(screen.getByText("Key copied")).toHaveAttribute("role", "status");
		writeText.mockRejectedValue(new Error("refused"));
		await press("Copy key");
		expect(screen.getByText("Couldn't copy. Select the key and copy it yourself.")).toHaveAttribute(
			"role",
			"status",
		);
	});
});

describe("New backup codes", () => {
	const NO_ANSWER =
		"LinkDen didn't get an answer, so your old backup codes may no longer work. Try again to get new ones.";
	const ask = async () => {
		await start("renew");
		type("Current password", "secret-password");
		await press("Continue");
	};

	it("shows the new codes after the password, and leaves two-factor sign-in on", async () => {
		await start("renew");
		expect(
			screen.getByRole("dialog", { name: "Get new backup codes" }),
		).toHaveAccessibleDescription(
			"Enter your current password. Your old backup codes stop working as soon as you get new ones.",
		);
		type("Current password", "secret-password");
		await press("Continue");
		expect(auth.generateBackupCodes).toHaveBeenCalledWith({ password: "secret-password" });
		const codes = await screen.findByRole("dialog", { name: "Save your backup codes" });
		expect(codes).toHaveAccessibleDescription(/^Your old backup codes no longer work\./);
		expect(screen.getByText("new-one")).toBeTruthy();
		await press("Done");
		await expectAsked();
		fireEvent.click(screen.getByRole("checkbox", { name: "I saved these codes" }));
		await press("Done");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(toast.success).toHaveBeenCalledWith("Your new backup codes work now", expect.anything());
		expect(auth.enable).not.toHaveBeenCalled();
		expect(auth.disable).not.toHaveBeenCalled();
		expect(changed).not.toHaveBeenCalled();
	});

	it("shows a wrong password at its field", async () => {
		auth.generateBackupCodes.mockResolvedValue(refused("INVALID_PASSWORD"));
		await ask();
		await waitFor(() =>
			expect(screen.getByLabelText("Current password")).toHaveAccessibleDescription(
				"That isn't your current password.",
			),
		);
	});

	it("says the old codes may be gone when no answer came", async () => {
		auth.generateBackupCodes.mockRejectedValue(new Error("PRIVATE_TRANSPORT_PAYLOAD"));
		await ask();
		expect(await screen.findByRole("alert")).toHaveTextContent(NO_ANSWER);
	});
});

describe("Backup codes step", () => {
	it("stays open for Escape, and has no Close or Cancel", async () => {
		await toSaveStep();
		const dialog = screen.getByRole("dialog");
		expect(screen.queryByRole("button", { name: /Close|Cancel/ })).toBeNull();
		fireEvent.keyDown(dialog, { key: "Escape" });
		fireEvent.pointerDown(document.body);
		fireEvent.click(document.body);
		expect(screen.getByRole("dialog", { name: "Save your backup codes" })).toBe(dialog);
	});

	it("never breaks a code over two lines, and uses the full width for its heading", async () => {
		await toCodeStep();
		const header = () => screen.getByRole("dialog").querySelector('[data-slot="dialog-header"]');
		expect(header()).toHaveClass("pe-10");
		type("Code from the app", "123456");
		await press("Turn on");
		const code = await screen.findByText("code-one");
		expect(code).toHaveClass("whitespace-nowrap");
		expect(code).not.toHaveClass("wrap-anywhere");
		expect(code.parentElement).toHaveClass("p-[10px]");
		expect(header()).toHaveClass("pe-0");
		expect(header()).not.toHaveClass("pe-10");
	});

	it("says that the codes are copied under both buttons, in a line that is always there", async () => {
		vi.stubGlobal(
			"navigator",
			Object.assign(Object.create(navigator), { clipboard: { writeText: async () => {} } }),
		);
		await toSaveStep();
		const buttons = screen.getByRole("button", { name: "Copy codes" }).parentElement;
		expect(buttons).toContainElement(screen.getByRole("button", { name: "Download codes" }));
		const line = buttons?.nextElementSibling;
		expect(line).toHaveClass("min-h-5");
		expect(line).toBeEmptyDOMElement();
		await press("Copy codes");
		expect(screen.getByText("Codes copied")).toBe(line);
		expect(line).toHaveAttribute("role", "status");
	});

	it("downloads every code in a text file", async () => {
		await toSaveStep();
		await press("Download codes");
		expect(saveFile).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), "linkden-backup-codes.txt");
		const reader = new FileReader();
		reader.readAsText(vi.mocked(saveFile).mock.lastCall?.[0] as Blob);
		await waitFor(() => expect(reader.result).toBe("LinkDen backup codes\n\ncode-one\ncode-two\n"));
	});

	it("asks for the check on Done", async () => {
		await toSaveStep();
		await press("Done");
		await expectAsked();
	});

	it("asks for the check on browser Back, and stays", async () => {
		await toSaveStep();
		await act(async () => {
			window.history.back();
			await new Promise((resolve) => setTimeout(resolve, 50));
		});
		await expectAsked();
	});

	it("counts as unsaved until Done", async () => {
		await toSaveStep();
		expect(screen.getByText("true", { selector: "output" })).toBeTruthy();
		fireEvent.click(screen.getByRole("checkbox", { name: "I saved these codes" }));
		await press("Done");
		await waitFor(() => expect(screen.getByText("false", { selector: "output" })).toBeTruthy());
	});

	it("survives a refresh of the page around it", async () => {
		await toSaveStep();
		fireEvent.click(screen.getByRole("checkbox", { name: "I saved these codes" }));
		act(() => rerender());
		expect(screen.getByText("code-one")).toBeTruthy();
		expect(screen.getByRole("checkbox", { name: "I saved these codes" })).toBeChecked();
	});
});

describe("Turning two-factor sign-in off", () => {
	it("asks for the password", async () => {
		await start("off");
		const dialog = screen.getByRole("dialog", { name: "Turn off two-factor sign-in" });
		expect(dialog).toHaveAccessibleDescription(
			"Enter your current password. After this, you sign in without a code.",
		);
		type("Current password", "secret-password");
		await press("Turn off");
		expect(auth.disable).toHaveBeenCalledWith({ password: "secret-password" });
		expect(changed).toHaveBeenCalledWith(false);
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});

	it("says it is still on when that fails, and keeps the password", async () => {
		auth.disable.mockResolvedValue(refused("SOMETHING_ELSE"));
		await start("off");
		type("Current password", "secret-password");
		await press("Turn off");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Couldn't turn off two-factor sign-in. Try again.",
		);
		expect(screen.getByLabelText("Current password")).toHaveValue("secret-password");
		expect(changed).not.toHaveBeenCalled();
		expect(document.body.textContent).not.toContain("RAW LIBRARY TEXT");
	});
});

describe("An answer that is late or lost", () => {
	afterEach(() => vi.useRealTimers());
	const UNSURE =
		"Step 3 of 3. LinkDen didn't get an answer, so two-factor sign-in may be on. Save these codes in case it is. Each one works once.";
	const hold = (method: typeof auth.verifyTotp) => {
		const answer = { resolve: (_: unknown) => {}, reject: (_: Error) => {} };
		method.mockReturnValueOnce(
			new Promise((resolve, reject) => Object.assign(answer, { resolve, reject })),
		);
		return answer;
	};
	const wait20 = () => act(async () => vi.advanceTimersByTime(20_000));
	const close = (way: string) =>
		act(async () => {
			if (way === "Escape") {
				fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
			} else fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0] as HTMLElement);
		});
	const codes = () => screen.getByRole("dialog", { name: "Save your backup codes" });

	it.each(["Close", "Escape"])("shows the codes when %s leaves an open check", async (way) => {
		await toCodeStep();
		const answer = hold(auth.verifyTotp);
		type("Code from the app", "123456");
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Turn on");
		await wait20();
		await close(way);
		expect(codes()).toHaveAccessibleDescription(UNSURE);
		expect(screen.getByText("code-one")).toBeTruthy();
		expect(changed).not.toHaveBeenCalled();

		// The late yes: the same step, now in its usual words.
		await act(async () => answer.resolve({ data: {}, error: null }));
		expect(changed).toHaveBeenCalledWith(true);
		expect(codes()).toHaveAccessibleDescription(/Two-factor sign-in is on\./);
		expect(screen.getByText("code-one")).toBeTruthy();
	});

	it.each([
		["Current password", "Continue", "first", auth.enable, "INVALID_PASSWORD", start],
		["Code from the app", "Turn on", "123456", auth.verifyTotp, "INVALID_CODE", toCodeStep],
	] as const)(
		"%s can't be changed while it is checked",
		async (label, submit, value, method, code, open) => {
			await open();
			const answer = hold(method);
			type(label, value);
			const field = screen.getByLabelText(label);
			expect(field).not.toHaveAttribute("readonly");
			await press(submit);
			expect(field).toHaveAttribute("readonly");
			// Leaving can't stop it, so the question doesn't promise that.
			const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
			expect(await requestDiscard("page")).toBe(false);
			expect(confirm).toHaveBeenCalledWith(
				"Leave this page now? A save may still finish. Changes it doesn't save will be lost.",
			);
			confirm.mockRestore();
			await act(async () => answer.resolve(refused(code, 401)));
			await waitFor(() => expect(field).toHaveFocus());
			expect(field).not.toHaveAttribute("readonly");
			expect(field).toHaveValue(value);
		},
	);

	it("goes back to the code field when the late answer is no", async () => {
		await toCodeStep();
		const answer = hold(auth.verifyTotp);
		type("Code from the app", "123456");
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Turn on");
		await wait20();
		await close("Close");
		await act(async () => answer.resolve(refused("INVALID_CODE", 401)));
		expect(screen.getByRole("dialog", { name: "Turn on two-factor sign-in" })).toBeTruthy();
		expect(screen.getByRole("alert")).toHaveTextContent("That code didn't work.");
		expect(document.body.textContent).not.toContain("code-one");
		await press("Cancel");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});

	it.each([
		["no answer", () => auth.verifyTotp.mockRejectedValueOnce(new Error("network"))],
		["a 500", () => auth.verifyTotp.mockResolvedValueOnce(refused("X", 500))],
	])("shows the codes on Cancel after %s, also when a retry is refused", async (_name, fail) => {
		fail();
		await toCodeStep();
		type("Code from the app", "123456");
		await press("Turn on");
		await screen.findByRole("alert");
		auth.verifyTotp.mockResolvedValueOnce(refused("INVALID_TWO_FACTOR_COOKIE", 401));
		await press("Turn on");
		await press("Cancel");
		expect(codes()).toHaveAccessibleDescription(UNSURE);
		fireEvent.click(screen.getByRole("checkbox", { name: "I saved these codes" }));
		await press("Done");
		expect(toast.success).not.toHaveBeenCalled();
		expect(toast.info).toHaveBeenCalledWith(
			"Reload this page to see whether two-factor sign-in is on.",
			expect.anything(),
		);
	});

	it("starts again with a new key when the password answer came after Close", async () => {
		await start();
		const answer = hold(auth.enable);
		type("Current password", "secret-password");
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Continue");
		await wait20();
		await close("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await press("open");
		await act(async () => answer.resolve(SETUP));
		expect(screen.getByLabelText("Current password")).toBeTruthy();
		type("Current password", "secret-password");
		await press("Continue");
		await screen.findByLabelText("Code from the app");
		expect(auth.enable).toHaveBeenCalledTimes(2);
	});

	it("says in a toast that the old backup codes are gone when the new ones came after Close", async () => {
		await start("renew");
		const answer = hold(auth.generateBackupCodes);
		type("Current password", "secret-password");
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Continue");
		await wait20();
		await close("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await act(async () => answer.resolve({ data: { backupCodes: ["new-one"] }, error: null }));
		expect(toast.error).toHaveBeenCalledWith(
			"Your old backup codes no longer work. Choose Get new codes to see new ones.",
			expect.anything(),
		);
	});

	it("says in a toast that turning off failed after Close", async () => {
		await start("off");
		const answer = hold(auth.disable);
		type("Current password", "secret-password");
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Turn off");
		await wait20();
		await close("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await act(async () => answer.resolve(refused("SOMETHING_ELSE")));
		expect(toast.error).toHaveBeenCalledWith(
			"Couldn't turn off two-factor sign-in. Try again.",
			expect.anything(),
		);
	});
});

it("focuses the title once it has the new step's words", async () => {
	const heard: (string | null)[] = [];
	const listen = (event: FocusEvent) => {
		const target = event.target as HTMLElement;
		if (target.tagName === "H2") heard.push(target.textContent);
	};
	document.addEventListener("focusin", listen);
	await toSaveStep();
	document.removeEventListener("focusin", listen);
	expect(heard).toEqual(["Save your backup codes"]);
	expect(screen.getByRole("heading")).toHaveClass("focus-ring");
});
