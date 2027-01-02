import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
	changeEmail: vi.fn(),
	changePassword: vi.fn(),
	enable: vi.fn(),
	verifyTotp: vi.fn(),
	disable: vi.fn(),
	user: { email: "admin@example.com", twoFactorEnabled: false } as Record<string, unknown> | null,
}));
const api = vi.hoisted(() => ({ getAll: vi.fn(), get: vi.fn(), updateBulk: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));

vi.mock("@/lib/auth-client", () => ({
	authClient: {
		useSession: () => ({ data: auth.user && { user: auth.user } }),
		changeEmail: auth.changeEmail,
		changePassword: auth.changePassword,
		twoFactor: { enable: auth.enable, verifyTotp: auth.verifyTotp, disable: auth.disable },
	},
}));
vi.mock("@/utils/trpc", () => ({
	trpc: {
		publication: {
			status: {
				queryOptions: () => ({
					queryKey: ["publication"],
					queryFn: async () => ({ mode: "direct" }),
				}),
			},
		},
		settings: {
			getAll: { queryOptions: () => ({ queryKey: ["getAll"], queryFn: api.getAll }) },
			get: {
				queryOptions: (input: { key: string }) => ({
					queryKey: ["get", input.key],
					queryFn: () => api.get(input),
				}),
			},
			updateBulk: {
				mutationOptions: () => ({ mutationFn: (input: unknown) => api.updateBulk(input) }),
			},
		},
	},
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("qrcode", () => ({ toDataURL: vi.fn(async () => "data:image/png;base64,fixture") }));

import { requestDiscard } from "@/hooks/use-unsaved-changes";
import { AccountTab } from "../account-tab";

const tree = (client: QueryClient) => (
	<QueryClientProvider client={client}>
		<AccountTab />
	</QueryClientProvider>
);
function renderTab() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	const view = render(tree(client));
	return { ...view, client, again: () => view.rerender(tree(client)) };
}
const refused = (code: string, status = 400) => ({
	data: null,
	error: { code, status, message: "RAW LIBRARY TEXT" },
});
const press = async (name: string, scope: HTMLElement = document.body) => {
	await act(async () => {
		fireEvent.click(within(scope).getByRole("button", { name }));
	});
};
const type = (label: string, value: string) =>
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
const form = (name: string) => screen.getByRole("form", { name });
const links = () => screen.findByRole("switch", { name: "Email sign-in links" });
/** Opens the email form. Its button works once the settings have said that email is set up. */
const openEmailForm = async () => {
	const change = screen.getByRole("button", { name: "Change email" });
	await waitFor(() => expect(change).not.toHaveAttribute("aria-disabled"));
	await press("Change email");
};

describe("AccountTab", { timeout: 30_000 }, () => {
	beforeEach(() => {
		vi.clearAllMocks();
		for (const method of [
			auth.changeEmail,
			auth.changePassword,
			auth.enable,
			auth.verifyTotp,
			auth.disable,
		]) {
			method.mockReset().mockResolvedValue({ data: {}, error: null });
		}
		auth.user = { email: "admin@example.com", twoFactorEnabled: false };
		api.getAll
			.mockReset()
			.mockResolvedValue({ email_api_key: "••••••", email_from: "me@example.com" });
		api.get.mockReset().mockResolvedValue(null);
		api.updateBulk.mockReset().mockResolvedValue({ success: true });
	});
	afterEach(cleanup);

	it("shows current preferences without login customization controls", async () => {
		api.getAll.mockResolvedValue({
			branding_login_logo_url: "https://example.com/legacy-logo.png",
			branding_login_bg_mode: "custom",
			branding_login_bg_custom_url: "https://example.com/legacy-background.png",
		});
		renderTab();
		// By text while it waits: each try by role reads the whole page, which is slow on a busy machine.
		await screen.findByText('Show "Powered by LinkDen"');
		expect(screen.getByRole("switch", { name: 'Show "Powered by LinkDen"' })).toBeTruthy();
		expect(screen.getByRole("combobox", { name: "Time zone" })).toBeTruthy();
		expect(screen.queryByText(/Login (page|logo|background)/i)).toBeNull();
	});

	it("says where the time zone is used", async () => {
		renderTab();
		expect(await screen.findByRole("combobox", { name: "Time zone" })).toHaveAccessibleDescription(
			"Used in your Inbox, for publishing and for nightly copies. Block schedules and the Wallet pass date use this device's time zone.",
		);
	});

	describe("what waits for Save", () => {
		it("keeps the editor footer switch until Save, and sends only that", async () => {
			renderTab();
			fireEvent.click(await screen.findByRole("switch", { name: 'Show "Powered by LinkDen"' }));
			expect(api.updateBulk).not.toHaveBeenCalled();
			await press("Save changes");
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
			expect(api.updateBulk).toHaveBeenCalledWith([
				{ key: "admin_branding_enabled", value: "false" },
			]);
		});

		it("never sends or clears an open password or email form with the save bar", async () => {
			renderTab();
			fireEvent.click(await screen.findByRole("switch", { name: 'Show "Powered by LinkDen"' }));
			await press("Change password");
			await openEmailForm();
			type("New password", "next-password");
			type("New email address", "new@example.com");
			await press("Save changes");
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalled());
			expect(auth.changePassword).not.toHaveBeenCalled();
			expect(auth.changeEmail).not.toHaveBeenCalled();
			expect(screen.getByLabelText("New password")).toHaveValue("next-password");
			expect(screen.getByLabelText("New email address")).toHaveValue("new@example.com");
		});

		it("takes the newest time zone when only the footer switch was changed here", async () => {
			const { client } = renderTab();
			fireEvent.click(await screen.findByRole("switch", { name: 'Show "Powered by LinkDen"' }));
			api.getAll.mockResolvedValue({ timezone: "Asia/Tokyo" });
			await act(() => client.invalidateQueries());
			await waitFor(() =>
				expect(screen.getByRole("combobox", { name: "Time zone" })).toHaveTextContent("Tokyo"),
			);
			expect(screen.getByRole("switch", { name: 'Show "Powered by LinkDen"' })).not.toBeChecked();
			expect(screen.queryAllByText(/^Also changed in another tab/)).toHaveLength(0);
		});
	});

	describe("email", () => {
		it("asks for the change with the landing page for the first link", async () => {
			renderTab();
			await openEmailForm();
			const field = screen.getByLabelText("New email address");
			expect(field).toHaveAttribute("name", "email");
			expect(field).toHaveAttribute("autocomplete", "email");
			expect(field).toHaveFocus();
			type("New email address", " new@example.com ");
			await press("Change email", form("Change email"));
			expect(auth.changeEmail).toHaveBeenCalledWith({
				newEmail: "new@example.com",
				callbackURL: "/admin/login?email-change=next",
			});
			expect(toast.success).toHaveBeenCalledWith(
				"Check your current email for the first link. Your email changes after you open both links.",
				expect.anything(),
			);
			expect(screen.queryByLabelText("New email address")).toBeNull();
			expect(screen.getByRole("button", { name: "Change email" })).toHaveFocus();
		});

		it("reports a refused email change instead of 'sent', and keeps the form open", async () => {
			auth.changeEmail.mockResolvedValue(refused("SOMETHING"));
			renderTab();
			await openEmailForm();
			type("New email address", "new@example.com");
			await press("Change email", form("Change email"));
			expect(await screen.findByRole("alert")).toHaveTextContent(
				"Couldn't change your email. Try again.",
			);
			expect(document.body.textContent).not.toContain("RAW LIBRARY TEXT");
			expect(toast.success).not.toHaveBeenCalled();
			expect(toast.error).not.toHaveBeenCalled();
			expect(screen.getByLabelText("New email address")).toHaveValue("new@example.com");
		});

		it("clears the validation error when an email change is cancelled", async () => {
			renderTab();
			await openEmailForm();
			type("New email address", "not-an-email");
			fireEvent.blur(screen.getByLabelText("New email address"));
			await waitFor(() =>
				expect(screen.getByLabelText("New email address")).toHaveAttribute("aria-invalid", "true"),
			);
			await press("Cancel", form("Change email"));
			await press("Change email");
			expect(screen.getByLabelText("New email address")).not.toHaveAttribute("aria-invalid");
		});

		it("says when the new address is the one you sign in with", async () => {
			renderTab();
			await openEmailForm();
			const field = screen.getByLabelText("New email address");
			type("New email address", "Admin@example.com");
			fireEvent.blur(field);
			await waitFor(() =>
				expect(field).toHaveAccessibleDescription(/You already sign in with this address\.$/),
			);
		});

		it("won't open the form until the settings answer", async () => {
			let fail = (_: Error) => {};
			api.getAll.mockReturnValue(new Promise((_, reject) => (fail = reject)));
			renderTab();
			const change = screen.getByRole("button", { name: "Change email" });
			expect(change).toHaveAccessibleDescription("Checking your email settings…");
			await press("Change email");
			expect(screen.queryByRole("form", { name: "Change email" })).toBeNull();
			await act(async () => fail(new Error("down")));
			await waitFor(() =>
				expect(change).toHaveAccessibleDescription(/^Couldn't check your email settings\./),
			);
			expect(screen.queryByRole("form", { name: "Change email" })).toBeNull();
		});

		it("won't send from an open form once email isn't set up", async () => {
			const { client } = renderTab();
			await openEmailForm();
			type("New email address", "new@example.com");
			await act(async () => client.setQueryData(["getAll"], {}));
			await screen.findAllByRole("link", { name: "Set up email" });
			fireEvent.submit(form("Change email"));
			await waitFor(() =>
				expect(screen.getByRole("alert")).toHaveTextContent("Set up email to change your address."),
			);
			expect(auth.changeEmail).not.toHaveBeenCalled();
			expect(screen.getByLabelText("New email address")).toHaveValue("new@example.com");
			expect(within(form("Change email")).getByRole("button", { name: "Cancel" })).toBeEnabled();

			await act(async () =>
				client.setQueryData(["getAll"], {
					email_api_key: "••••••",
					email_from: "me@example.com",
				}),
			);
			await waitFor(() => expect(screen.queryByRole("link", { name: "Set up email" })).toBeNull());
			fireEvent.submit(form("Change email"));
			await waitFor(() => expect(auth.changeEmail).toHaveBeenCalledTimes(1));
		});

		it("says why the address can't be changed without email", async () => {
			api.getAll.mockResolvedValue({});
			renderTab();
			await waitFor(() =>
				expect(screen.getByRole("button", { name: "Change email" })).toHaveAccessibleDescription(
					"Set up email to change your address.",
				),
			);
			// On touch the link's area must not lie over the address above it.
			const reason = screen
				.getByRole("button", { name: "Change email" })
				.getAttribute("aria-describedby");
			expect(document.getElementById(reason ?? "")).toHaveClass("pointer-coarse:pt-3");
		});
	});

	it("stacks a row when its text has no room, and wraps the buttons of the forms", async () => {
		renderTab();
		const row = screen.getByRole("button", { name: "Change password" }).parentElement
			?.parentElement as HTMLElement;
		expect(row).toHaveClass("flex-wrap");
		expect(row.firstElementChild).toHaveClass("basis-36");
		await press("Change password");
		await openEmailForm();
		for (const name of ["Change password", "Change email"]) {
			const submit = within(form(name)).getByRole("button", { name });
			expect(submit).toHaveClass("whitespace-normal", "bg-card");
			// The fill of a switched-off button.
			expect(submit).not.toHaveClass("bg-secondary");
		}
	});

	it.each([true, false])("offers new backup codes only with two-factor on (%s)", (isOn) => {
		auth.user = { email: "admin@example.com", twoFactorEnabled: isOn };
		renderTab();
		expect(screen.queryAllByRole("button", { name: "Get new codes" })).toHaveLength(isOn ? 1 : 0);
	});

	describe("password", () => {
		it("has the names and autofill values password managers need", async () => {
			renderTab();
			await press("Change password");
			const fields = ["Current password", "New password", "Confirm new password"].map((label) => {
				const input = screen.getByLabelText(label);
				return [input.getAttribute("name"), input.getAttribute("autocomplete")];
			});
			expect(fields).toEqual([
				["password", "current-password"],
				["new-password", "new-password"],
				["confirm-password", "new-password"],
			]);
		});

		it("doesn't treat an unrelated account update as a password-change date", async () => {
			auth.user = { ...auth.user, updatedAt: new Date().toISOString() };
			renderTab();
			expect(screen.queryByText(/changed today|never changed|last changed/i)).toBeNull();
		});

		it("shows what is wrong at each field and sends nothing", async () => {
			renderTab();
			await press("Change password");
			type("New password", "short");
			type("Confirm new password", "other");
			await press("Change password", form("Change password"));
			expect(auth.changePassword).not.toHaveBeenCalled();
			expect(screen.getByLabelText("Current password")).toHaveAccessibleDescription(
				"Enter your current password.",
			);
			expect(screen.getByLabelText("New password")).toHaveAccessibleDescription(
				/Use at least 8 characters\.$/,
			);
			expect(screen.getByLabelText("Confirm new password")).toHaveAccessibleDescription(
				"The two new passwords don't match.",
			);
			await waitFor(() => expect(screen.getByLabelText("Current password")).toHaveFocus());
			expect(within(form("Change password")).getByRole("status")).toHaveTextContent(
				"3 fields need fixing",
			);
		});

		it("counts the wrong fields again on each try", async () => {
			renderTab();
			await press("Change password");
			const status = within(form("Change password")).getByRole("status");
			await press("Change password", form("Change password"));
			expect(status).toHaveTextContent("3 fields need fixing");
			type("Current password", "current-password");
			await press("Change password", form("Change password"));
			expect(status).toHaveTextContent("2 fields need fixing");
		});

		it("shows a wrong current password at its field", async () => {
			auth.changePassword.mockResolvedValue(refused("INVALID_PASSWORD"));
			renderTab();
			await press("Change password");
			type("Current password", "wrong-password");
			type("New password", "next-password");
			type("Confirm new password", "next-password");
			await press("Change password", form("Change password"));
			const field = screen.getByLabelText("Current password");
			await waitFor(() =>
				expect(field).toHaveAccessibleDescription("That isn't your current password."),
			);
			await waitFor(() => expect(field).toHaveFocus());
			expect(document.body.textContent).not.toContain("RAW LIBRARY TEXT");
		});

		it("keeps all entered values for another try when the server can't be reached", async () => {
			auth.changePassword.mockRejectedValue(new Error("PRIVATE_TRANSPORT_PAYLOAD"));
			renderTab();
			await press("Change password");
			type("Current password", "current-password");
			type("New password", "next-password");
			type("Confirm new password", "next-password");
			await press("Change password", form("Change password"));
			expect(await screen.findByRole("alert")).toBeTruthy();
			expect(document.body.textContent).not.toContain("PRIVATE_TRANSPORT_PAYLOAD");
			expect(screen.getByLabelText("Current password")).toHaveValue("current-password");
			expect(screen.getByLabelText("New password")).toHaveValue("next-password");
			expect(screen.getByLabelText("Confirm new password")).toHaveValue("next-password");
			auth.changePassword.mockResolvedValue({ data: {}, error: null });
			await press("Change password", form("Change password"));
			expect(auth.changePassword.mock.calls[1]?.[0]).toEqual({
				currentPassword: "current-password",
				newPassword: "next-password",
				revokeOtherSessions: true,
			});
			expect(toast.success).toHaveBeenCalledWith("Password changed", expect.anything());
		});
	});

	it("keeps the backup codes on screen while the session loads again", async () => {
		auth.enable.mockResolvedValue({
			data: { method: "totp", totpURI: "otpauth://totp/x?secret=ABCD", backupCodes: ["code-one"] },
			error: null,
		});
		const { again } = renderTab();
		expect(screen.getByText("Off")).toBeTruthy();
		await press("Turn on two-factor sign-in");
		type("Current password", "secret-password");
		await press("Continue");
		await screen.findByLabelText("Code from the app");
		type("Code from the app", "123456");
		await press("Turn on");
		await screen.findByText("code-one");
		for (const user of [null, { email: "admin@example.com", twoFactorEnabled: true }]) {
			auth.user = user;
			again();
			expect(screen.getByText("code-one")).toBeTruthy();
		}
		expect(screen.getByText("On")).toBeTruthy();
	});

	describe("email sign-in links", () => {
		it("takes effect right away, without the save bar", async () => {
			api.updateBulk.mockImplementation(async () => {
				api.getAll.mockResolvedValue({
					email_api_key: "••••••",
					email_from: "me@example.com",
					magic_link_enabled: "true",
				});
				return { success: true };
			});
			renderTab();
			const toggle = await links();
			await waitFor(() =>
				expect(toggle).toHaveAccessibleDescription(
					"Get a link by email instead of typing your password. Takes effect right away.",
				),
			);
			await waitFor(() => expect(toggle).not.toHaveAttribute("data-disabled"));
			fireEvent.click(toggle);
			await waitFor(() =>
				expect(api.updateBulk).toHaveBeenCalledWith([{ key: "magic_link_enabled", value: "true" }]),
			);
			await waitFor(() => expect(toggle).toBeChecked());
			expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
		});

		it("goes back when the save fails", async () => {
			api.updateBulk.mockRejectedValue(new Error("network"));
			renderTab();
			const toggle = await links();
			await waitFor(() => expect(toggle).not.toHaveAttribute("data-disabled"));
			fireEvent.click(toggle);
			await waitFor(() =>
				expect(toast.error).toHaveBeenCalledWith(
					"Couldn't change email sign-in links. Try again.",
					expect.anything(),
				),
			);
			expect(toggle).not.toBeChecked();
		});

		/** A server that keeps the switch. Each write waits for `answer`: "ok", "refused" (nothing
		 * stored) or "lost" (stored, but no answer). */
		const serve = () => {
			let stored = false;
			const waiting: ((how: "ok" | "refused" | "lost") => void)[] = [];
			const all = { email_api_key: "••••••", email_from: "me@example.com" };
			api.getAll.mockImplementation(async () => ({ ...all, magic_link_enabled: String(stored) }));
			api.get.mockImplementation(async () => ({
				key: "magic_link_enabled",
				value: String(stored),
			}));
			api.updateBulk.mockImplementation(
				([entry]: { value: string }[]) =>
					new Promise((resolve, reject) => {
						waiting.push((how) => {
							if (how !== "refused") stored = entry?.value === "true";
							if (how === "ok") resolve({ success: true });
							else if (how === "lost") reject(new TypeError("Failed to fetch"));
							else reject(Object.assign(new Error("No"), { data: { httpStatus: 400 } }));
						});
					}),
			);
			return {
				answer: async (how: "ok" | "refused" | "lost") => {
					await waitFor(() => expect(waiting).toHaveLength(1));
					await act(async () => waiting.shift()?.(how));
				},
				isStored: () => stored,
			};
		};
		const ready = async () => {
			const toggle = await links();
			await waitFor(() => expect(toggle).not.toHaveAttribute("data-disabled"));
			return toggle;
		};
		const said = (kind: "success" | "error") => toast[kind].mock.calls.map(([text]) => text);

		it("sends a press made after coming back only when the first one is answered", async () => {
			const server = serve();
			const { client, unmount } = renderTab();
			fireEvent.click(await ready());
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
			unmount();
			render(tree(client));
			fireEvent.click(await ready());
			await act(async () => {});
			expect(api.updateBulk).toHaveBeenCalledTimes(1);
			await server.answer("ok");
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(2));
			await server.answer("ok");
			expect(server.isStored()).toBe(true);
			await waitFor(async () => expect(await links()).toBeChecked());
		});

		it.each(["ok", "lost", "refused"] as const)(
			"drops a press that still waits when a newer one is made after coming back (first answer %s)",
			async (first) => {
				const server = serve();
				const { client, unmount } = renderTab();
				const toggle = await ready();
				fireEvent.click(toggle);
				await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
				fireEvent.click(toggle);
				unmount();
				render(tree(client));
				fireEvent.click(await ready());
				await server.answer(first);
				await server.answer("ok");
				await waitFor(() => expect(said("success")).toEqual(["Email sign-in links are on"]));
				await act(async () => {});
				expect(api.updateBulk.mock.calls.map(([[entry]]) => entry.value)).toEqual(["true", "true"]);
				expect(server.isStored()).toBe(true);
				expect(await links()).toBeChecked();
				expect(toast.error).not.toHaveBeenCalled();
			},
		);

		it("ignores Try again from before leaving the page while a newer press is saved", async () => {
			const server = serve();
			const { client, unmount } = renderTab();
			fireEvent.click(await ready());
			api.get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
			await server.answer("lost");
			await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
			const options = toast.error.mock.calls[0]?.[1] as { action: { onClick: () => void } };
			unmount();
			render(tree(client));
			const toggle = await ready();
			const reads = api.get.mock.calls.length;
			fireEvent.click(toggle);
			await act(async () => options.action.onClick());
			expect(api.get).toHaveBeenCalledTimes(reads);
			await server.answer("ok");
			await waitFor(() => expect(said("success")).toHaveLength(1));
		});

		it("drops a slow Try again from before leaving the page once a newer press is saved", async () => {
			const server = serve();
			const { client, unmount } = renderTab();
			fireEvent.click(await ready());
			api.get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
			await server.answer("lost");
			await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
			const options = toast.error.mock.calls[0]?.[1] as { action: { onClick: () => void } };
			unmount();
			render(tree(client));
			const toggle = await ready();
			await waitFor(() => expect(toggle).toBeChecked());
			await act(async () => options.action.onClick());
			fireEvent.click(toggle);
			await server.answer("ok");
			await waitFor(() => expect(said("success")).toEqual(["Email sign-in links are off"]));
			// Try again itself waits 400ms.
			await act(() => new Promise((resolve) => setTimeout(resolve, 450)));
			expect(said("success")).toEqual(["Email sign-in links are off"]);
			expect(toggle).not.toBeChecked();
		});

		it("shows what is stored when the answer to a change is lost", async () => {
			const server = serve();
			renderTab();
			const toggle = await ready();
			fireEvent.click(toggle);
			await server.answer("lost");
			await waitFor(() => expect(said("success")).toEqual(["Email sign-in links are on"]));
			expect(toggle).toBeChecked();
			expect(toast.error).not.toHaveBeenCalled();
		});

		it("says it doesn't know when that can't be read either, and asks again on Try again", async () => {
			const server = serve();
			renderTab();
			const toggle = await ready();
			fireEvent.click(toggle);
			api.get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
			await server.answer("lost");
			await waitFor(() =>
				expect(said("error")).toEqual(["Couldn't check whether email sign-in links are on."]),
			);
			const options = toast.error.mock.calls[0]?.[1] as {
				action: { label: string; onClick: () => void };
			};
			expect(options.action.label).toBe("Try again");
			await act(async () => options.action.onClick());
			await waitFor(() => expect(toggle).toBeChecked());
			expect(said("success")).toEqual(["Email sign-in links are on"]);
			expect(api.updateBulk).toHaveBeenCalledTimes(1);
		});

		it("says it again only when the pressed message is gone, or Sonner drops both", async () => {
			const server = serve();
			renderTab();
			fireEvent.click(await ready());
			api.get.mockRejectedValue(new TypeError("Failed to fetch"));
			await server.answer("lost");
			await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
			const options = toast.error.mock.calls[0]?.[1] as { action: { onClick: () => void } };
			let saidAt = 0;
			toast.error.mockImplementationOnce(() => {
				saidAt = performance.now();
			});
			const pressedAt = performance.now();
			await act(async () => options.action.onClick());
			await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
			expect(said("error")[1]).toBe("Couldn't check whether email sign-in links are on.");
			// Sonner takes 200ms and two animation frames (33ms each on a slow screen) to remove a
			// pressed toast, and everything with its id.
			expect(saidAt - pressedAt).toBeGreaterThan(300);
		});

		it.each(["ok", "lost", "refused"] as const)(
			"takes a second press while it saves, and the last choice wins (first answer %s)",
			async (first) => {
				const server = serve();
				renderTab();
				const toggle = await ready();
				toggle.focus();
				fireEvent.click(toggle);
				expect(toggle).toBeChecked();
				fireEvent.click(toggle);
				expect(toggle).not.toBeChecked();
				await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
				await server.answer(first);
				await server.answer("ok");
				await waitFor(() => expect(said("success")).toEqual(["Email sign-in links are off"]));
				expect(server.isStored()).toBe(false);
				expect(toggle).not.toBeChecked();
				expect(toggle).toHaveFocus();
				expect(toast.error).not.toHaveBeenCalled();
			},
		);

		describe("after Try again, while its read is slow", () => {
			/** On is stored, but its answer and the read after it were lost. Try again reads "on". */
			const slowTryAgain = async () => {
				const server = serve();
				renderTab();
				const toggle = await ready();
				fireEvent.click(toggle);
				api.get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
				await server.answer("lost");
				await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
				const options = toast.error.mock.calls[0]?.[1] as { action: { onClick: () => void } };
				toast.error.mockClear();
				let arrive = () => {};
				api.get.mockImplementationOnce(
					() =>
						new Promise((resolve) => {
							arrive = () => resolve({ key: "magic_link_enabled", value: "true" });
						}),
				);
				const reads = api.get.mock.calls.length;
				await act(async () => options.action.onClick());
				await waitFor(() => expect(api.get).toHaveBeenCalledTimes(reads + 1));
				const press = async (isOn: boolean, how: "ok" | "lost") => {
					fireEvent.click(toggle);
					await server.answer(how);
					await waitFor(() =>
						expect(said("success").at(-1)).toBe(`Email sign-in links are ${isOn ? "on" : "off"}`),
					);
				};
				/** The slow read ends. Its answer is older than every press. Try again itself waits 400ms. */
				const late = async () => {
					await act(async () => {
						arrive();
						await new Promise((resolve) => setTimeout(resolve, 450));
					});
				};
				return { server, toggle, press, late };
			};

			it("keeps what later presses stored", async () => {
				const { server, toggle, press, late } = await slowTryAgain();
				await press(true, "ok");
				await press(false, "ok");
				await late();
				expect(server.isStored()).toBe(false);
				expect(toggle).not.toBeChecked();
				expect(said("success").at(-1)).toBe("Email sign-in links are off");
				expect(toast.error).not.toHaveBeenCalled();
			});

			it("reads again for a press whose answer is lost", async () => {
				const { server, toggle, press, late } = await slowTryAgain();
				await press(true, "ok");
				await press(false, "lost");
				await late();
				expect(server.isStored()).toBe(false);
				expect(toggle).not.toBeChecked();
				expect(toast.error).not.toHaveBeenCalled();
			});
		});

		it("leaves the answer to the running change when Try again is pressed meanwhile", async () => {
			const server = serve();
			renderTab();
			const toggle = await ready();
			fireEvent.click(toggle);
			api.get.mockRejectedValueOnce(new TypeError("Failed to fetch"));
			await server.answer("lost");
			await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
			const options = toast.error.mock.calls[0]?.[1] as { action: { onClick: () => void } };
			const reads = api.get.mock.calls.length;
			fireEvent.click(toggle);
			await act(async () => options.action.onClick());
			expect(api.get).toHaveBeenCalledTimes(reads);
			await server.answer("ok");
			await waitFor(() => expect(said("success")).toEqual(["Email sign-in links are on"]));
			expect(toggle).toBeChecked();
		});

		it("won't turn on without email, and says where to set it up", async () => {
			api.getAll.mockResolvedValue({});
			renderTab();
			const toggle = await links();
			await waitFor(() => expect(toggle).toHaveAccessibleDescription("Set up email to use this."));
			expect(toggle).toHaveAttribute("data-disabled");
		});

		it("keeps the setup link clear of the switch's label", async () => {
			api.getAll.mockResolvedValue({});
			renderTab();
			const toggle = await links();
			await waitFor(() => expect(toggle).toHaveAccessibleDescription("Set up email to use this."));
			const hint = document.getElementById(toggle.getAttribute("aria-describedby") ?? "");
			const link = hint?.querySelector("a");
			expect(link?.closest("span.block")).toHaveClass("pointer-coarse:pt-2");
		});

		it.each([
			["a key without a from address", { email_api_key: "••••••" }],
			[
				"a service LinkDen can't send with",
				{ email_provider: "sendgrid", email_api_key: "••••••", email_from: "me@example.com" },
			],
			[
				"Brevo with only a Resend key",
				{ email_provider: "brevo", email_api_key: "••••••", email_from: "me@example.com" },
			],
		])("counts %s as no email, for both rows that need it", async (_name, saved) => {
			api.getAll.mockResolvedValue(saved);
			renderTab();
			const toggle = await links();
			await waitFor(() => expect(toggle).toHaveAccessibleDescription("Set up email to use this."));
			expect(screen.getByRole("button", { name: "Change email" })).toHaveAccessibleDescription(
				"Set up email to change your address.",
			);
		});

		it.each([
			{ email_provider: "brevo", brevo_api_key: "••••••" },
			{
				email_provider: "cloudflare",
				cloudflare_email_token: "••••••",
				cloudflare_account_id: "a".repeat(32),
			},
		])("counts $email_provider with its own key as set up", async (saved) => {
			api.getAll.mockResolvedValue({ ...saved, email_from: "me@example.com" });
			renderTab();
			const toggle = await links();
			await waitFor(() => expect(toggle).not.toHaveAttribute("data-disabled"));
			expect(screen.getByRole("button", { name: "Change email" })).toBeEnabled();
		});

		it("says when the settings didn't load, until Try again works", async () => {
			const working = { email_api_key: "••••••", email_from: "me@example.com" };
			api.getAll.mockRejectedValue(new Error("down"));
			renderTab();
			const toggle = await links();
			expect(toggle).toHaveAccessibleDescription("Checking your email settings…");
			const words = "Couldn't check your email settings. Choose Try again under Preferences.";
			await waitFor(() => expect(toggle).toHaveAccessibleDescription(words));
			expect(toggle).toHaveAttribute("data-disabled");
			const change = screen.getByRole("button", { name: "Change email" });
			expect(change).toHaveAccessibleDescription(words);
			await press("Change email");
			expect(screen.queryByRole("form", { name: "Change email" })).toBeNull();

			api.getAll.mockResolvedValue(working);
			await press("Try again");
			await waitFor(() =>
				expect(toggle).toHaveAccessibleDescription(
					"Get a link by email instead of typing your password. Takes effect right away.",
				),
			);
			expect(change).not.toHaveAccessibleDescription();
		});

		it("won't turn on while two-factor sign-in is on", async () => {
			auth.user = { email: "admin@example.com", twoFactorEnabled: true };
			renderTab();
			const toggle = await links();
			await waitFor(() =>
				expect(toggle).toHaveAccessibleDescription("Not available while two-factor sign-in is on."),
			);
			expect(toggle).toHaveAttribute("data-disabled");
		});

		it("says that they are paused, and lets them be switched off, with two-factor on", async () => {
			auth.user = { email: "admin@example.com", twoFactorEnabled: true };
			api.getAll.mockResolvedValue({
				email_api_key: "••••••",
				email_from: "me@example.com",
				magic_link_enabled: "true",
			});
			renderTab();
			const toggle = await links();
			await waitFor(() => expect(toggle).toBeChecked());
			expect(toggle).toHaveAccessibleDescription(
				"Paused while two-factor sign-in is on. They work again when you turn two-factor off, unless you switch this off.",
			);
			fireEvent.click(toggle);
			await waitFor(() =>
				expect(api.updateBulk).toHaveBeenCalledWith([
					{ key: "magic_link_enabled", value: "false" },
				]),
			);
		});
	});

	describe("a request that takes long", () => {
		afterEach(() => {
			vi.useRealTimers();
		});
		const hold = (method: typeof auth.changeEmail) => {
			const held = { answer: (_: unknown) => {} };
			method.mockReturnValue(new Promise((resolve) => Object.assign(held, { answer: resolve })));
			return held;
		};

		it.each([
			[
				"Change password",
				auth.changePassword,
				[
					["Current password", "current-password"],
					["New password", "next-password"],
					["Confirm new password", "next-password"],
				],
				"INVALID_PASSWORD",
				"Couldn't change your password. That isn't your current password.",
			],
			[
				"Change password",
				auth.changePassword,
				[
					["Current password", "current-password"],
					["New password", "next-password"],
					["Confirm new password", "next-password"],
				],
				"PASSWORD_TOO_LONG",
				"Couldn't change your password. Shorten this to 128 characters or fewer.",
			],
			[
				"Change email",
				auth.changeEmail,
				[["New email address", "new@example.com"]],
				"SOMETHING",
				"Couldn't change your email. Try again.",
			],
		] as const)(
			"%s: what was sent can't be edited, and after 20 seconds the form can be closed",
			async (name, method, fields, code, words) => {
				const held = hold(method);
				renderTab();
				await (name === "Change email" ? openEmailForm() : press(name));
				for (const [label, value] of fields) type(label, value);
				vi.useFakeTimers({ shouldAdvanceTime: true });
				await press(name, form(name));
				for (const [label] of fields) {
					expect(screen.getByLabelText(label)).toHaveAttribute("readonly");
				}
				expect(within(form(name)).getByRole("button", { name: "Cancel" })).toBeDisabled();
				// Leaving can't stop it, so the question doesn't promise that.
				const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
				expect(await requestDiscard("page")).toBe(false);
				expect(confirm).toHaveBeenCalledWith(
					"Leave this page now? A save may still finish. Changes it doesn't save will be lost.",
				);
				confirm.mockRestore();
				await act(async () => vi.advanceTimersByTime(20_000));
				await press("Close", form(name));
				expect(screen.queryByRole("form", { name })).toBeNull();
				await act(async () => held.answer(refused(code)));
				expect(toast.error).toHaveBeenCalledWith(words, expect.anything());
			},
		);

		it("doesn't close a form that was opened again when the first answer comes", async () => {
			const held = hold(auth.changeEmail);
			renderTab();
			await openEmailForm();
			type("New email address", "new@example.com");
			vi.useFakeTimers({ shouldAdvanceTime: true });
			await press("Change email", form("Change email"));
			await act(async () => vi.advanceTimersByTime(20_000));
			await press("Close", form("Change email"));
			await press("Change email");
			await act(async () => held.answer({ data: {}, error: null }));
			expect(form("Change email")).toBeTruthy();
			expect(toast.success).toHaveBeenCalledTimes(1);
		});
	});
});
