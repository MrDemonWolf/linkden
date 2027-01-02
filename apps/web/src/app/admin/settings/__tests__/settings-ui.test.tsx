import "@testing-library/jest-dom/vitest";
import { SECRET_MASK } from "@linkden/validators/settings-registry";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getAll: vi.fn(), updateBulk: vi.fn(), sendTestEmail: vi.fn() }));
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
			getAll: { queryOptions: () => ({ queryKey: ["settings"], queryFn: api.getAll }) },
			updateBulk: { mutationOptions: () => ({ mutationFn: api.updateBulk }) },
			sendTestEmail: { mutationOptions: () => ({ mutationFn: () => api.sendTestEmail() }) },
		},
	},
}));
vi.mock("sonner", () => ({
	toast: { success: vi.fn(), info: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));

import { toast } from "sonner";
import EmailSettingsPage from "../email/page";
import SpamProtectionPage from "../integrations/page";

/** The service and the site key as the page sends them: together, each with the value it read. */
const pair = (provider: string, siteKey: string, was = [provider, siteKey]) => [
	{ key: "captcha_provider", value: provider, was: was[0] },
	{ key: "captcha_site_key", value: siteKey, was: was[1] },
];

function renderPage(page: React.ReactNode) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
	return client;
}

beforeEach(() => {
	vi.mocked(toast.info).mockClear();
	vi.mocked(toast.success).mockClear();
	api.getAll.mockReset();
	api.sendTestEmail.mockReset();
	api.updateBulk.mockReset().mockResolvedValue({ success: true });
});
afterEach(cleanup);

const KEYS_SAVED = "Your key and from address are saved. Send a test email to check them.";
const RESEND_SAVED = { email_api_key: SECRET_MASK, email_from: "me@example.com" };
const tile = (name: string) => screen.getByRole("radio", { name });
const type = (label: string, value: string) =>
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pressSave = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

describe("supported Settings controls", () => {
	it.each(["resend", ""])(
		"shows the supported email provider for %j without a disabled future-provider choice",
		async (emailProvider) => {
			api.getAll.mockResolvedValue({ email_provider: emailProvider });
			renderPage(<EmailSettingsPage />);
			expect(await screen.findByLabelText("Resend API key")).toHaveAccessibleDescription(
				"It has re_ at the start.",
			);
			expect(screen.getByLabelText("From address")).toBeTruthy();
			expect(tile("Resend")).toBeChecked();
			expect(screen.queryByLabelText(/^Brevo API/)).toBeNull();
			expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
			expect(api.updateBulk).not.toHaveBeenCalled();
		},
	);

	it("keeps an old service on an unrelated save until another one is chosen", async () => {
		const old = { email_api_key: SECRET_MASK, email_from: "old@example.com" };
		api.getAll.mockResolvedValue({ ...old, email_provider: "sendgrid" });
		renderPage(<EmailSettingsPage />);
		const words = "LinkDen can't send with the email service saved here.";
		await screen.findByText(`${words} Choose one below.`);
		for (const radio of screen.getAllByRole("radio", { name: /^(Resend|Brevo|Cloudflare)$/ })) {
			expect(radio).not.toBeChecked();
		}
		expect(screen.queryByLabelText(/API key$/)).toBeNull();
		expect(screen.queryByText(/^Email isn't set up|^Your key and from/)).toBeNull();
		type("From address", "new@example.com");
		pressSave();
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
		expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
			{ key: "email_from", value: "new@example.com" },
		]);
		await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());

		fireEvent.click(tile("Resend"));
		expect(screen.getByText(`${words} Save your changes to switch to Resend.`)).toBeTruthy();
		// Nobody knows whose key is saved, so it is not used, and not removed either.
		const key = screen.getByLabelText("Resend API key");
		expect(key).toHaveValue("");
		expect(key).toHaveAccessibleDescription(
			"The key saved earlier may be from another service, so LinkDen won't use it. Paste a key from Resend. It has re_ at the start.",
		);
		pressSave();
		await waitFor(() =>
			expect(key).toHaveAccessibleDescription(
				/Paste your Resend API key\. LinkDen can't send email without it\.$/,
			),
		);
		expect(api.updateBulk).toHaveBeenCalledTimes(1);
		type("Resend API key", "re_new");
		pressSave();
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(2));
		expect(api.updateBulk.mock.calls[1]?.[0]).toEqual([
			{ key: "email_provider", value: "resend" },
			{ key: "email_api_key", value: "re_new" },
		]);
	});

	it("refuses a switch without the new service's key, then sends only that service's fields", async () => {
		api.getAll.mockResolvedValue(RESEND_SAVED);
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		type("Resend API key", "re_half");
		fireEvent.click(tile("Brevo"));
		expect(screen.queryByLabelText("Resend API key")).toBeNull();
		expect(screen.getByText("Email still goes through Resend until you save.")).toBeTruthy();
		expect(screen.getByLabelText("From address")).toHaveAccessibleDescription(
			/This address was set up for Resend\. Check that Brevo can send from it too\.$/,
		);
		pressSave();
		await waitFor(() =>
			expect(screen.getByLabelText("Brevo API key")).toHaveAccessibleDescription(
				/Paste your Brevo API key\. LinkDen can't send email without it\.$/,
			),
		);
		expect(api.updateBulk).not.toHaveBeenCalled();
		type("Brevo API key", "xkeysib-new");
		pressSave();
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
		expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
			{ key: "email_provider", value: "brevo" },
			{ key: "brevo_api_key", value: "xkeysib-new" },
		]);
	});

	it("keeps a typed key while another tile is looked at, and drops it on Discard", async () => {
		api.getAll.mockResolvedValue(RESEND_SAVED);
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		fireEvent.click(tile("Brevo"));
		type("Brevo API key", "xkeysib-once");
		fireEvent.click(tile("Cloudflare"));
		expect(screen.queryByLabelText("Brevo API key")).toBeNull();
		fireEvent.click(tile("Brevo"));
		expect(screen.getByLabelText("Brevo API key")).toHaveValue("xkeysib-once");
		fireEvent.click(screen.getByRole("button", { name: "Discard" }));
		expect(tile("Resend")).toBeChecked();
		fireEvent.click(tile("Brevo"));
		expect(screen.getByLabelText("Brevo API key")).toHaveValue("");
		type("Brevo API key", "xkeysib-hidden");
		fireEvent.click(tile("Cloudflare"));
		pressSave();
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
		expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
			{ key: "email_provider", value: "cloudflare" },
		]);
		await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
		fireEvent.click(tile("Brevo"));
		expect(screen.getByLabelText("Brevo API key")).toHaveValue("");
	});

	it("brings back a key typed for a tile not chosen with the Undo of Discard", async () => {
		api.getAll.mockResolvedValue(RESEND_SAVED);
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		type("Resend API key", "re_half");
		fireEvent.click(tile("Brevo"));
		type("Brevo API key", "xkeysib-once");
		fireEvent.click(screen.getByRole("button", { name: "Discard" }));
		expect(tile("Resend")).toBeChecked();
		const undo = vi.mocked(toast.success).mock.lastCall?.[1]?.action as unknown as {
			onClick: () => void;
		};
		await act(async () => undo.onClick());
		expect(screen.getByLabelText("Brevo API key")).toHaveValue("xkeysib-once");
		fireEvent.click(tile("Resend"));
		expect(screen.getByLabelText("Resend API key")).toHaveValue("re_half");
	});

	it("keeps a typed key when Enter or Try again finds nothing unsaved", async () => {
		api.getAll.mockResolvedValue(RESEND_SAVED);
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		fireEvent.click(tile("Brevo"));
		type("Brevo API key", "xkeysib-once");
		fireEvent.click(tile("Resend"));
		expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
		const form = screen.getByLabelText("From address").closest("form") as HTMLFormElement;
		await act(async () => void fireEvent.submit(form));
		expect(api.updateBulk).not.toHaveBeenCalled();
		fireEvent.click(tile("Brevo"));
		expect(screen.getByLabelText("Brevo API key")).toHaveValue("xkeysib-once");
		fireEvent.click(tile("Resend"));

		// A failed save whose old value is typed back is clean too, and Try again still answers.
		api.updateBulk.mockRejectedValueOnce(new Error("offline"));
		type("From address", "new@example.com");
		pressSave();
		const retry = await screen.findByRole("button", { name: "Try again" });
		type("From address", RESEND_SAVED.email_from);
		let arrive = () => {};
		api.getAll.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					arrive = () => resolve(RESEND_SAVED);
				}),
		);
		fireEvent.click(retry);
		// Enter while that runs joins it, and is no edit either.
		await waitFor(() => expect(tile("Resend")).toHaveAttribute("aria-disabled", "true"));
		fireEvent.submit(form);
		await act(async () => arrive());
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
		fireEvent.click(tile("Brevo"));
		expect(screen.getByLabelText("Brevo API key")).toHaveValue("xkeysib-once");
	});

	it("keeps the service tiles locked while a save runs, so the saved key and typed ones stay", async () => {
		api.getAll.mockResolvedValue(RESEND_SAVED);
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		type("Resend API key", "re_half");
		fireEvent.click(tile("Brevo"));
		type("Brevo API key", "xkeysib-new");
		const requests: Array<{ arrive: () => void; fail: () => void }> = [];
		api.updateBulk.mockImplementation(
			() =>
				new Promise((resolve, reject) => {
					requests.push({
						arrive: () => {
							api.getAll.mockResolvedValue({
								...RESEND_SAVED,
								email_provider: "brevo",
								brevo_api_key: SECRET_MASK,
							});
							resolve({ success: true });
						},
						fail: () => reject(new Error("offline")),
					});
				}),
		);
		const pickDuringSave = async (count: number) => {
			tile("Brevo").focus();
			fireEvent.click(screen.getByRole("button", { name: /^(Save changes|Try again)$/ }));
			await waitFor(() => expect(requests).toHaveLength(count));
			fireEvent.click(tile("Cloudflare"));
			expect(tile("Brevo")).toBeChecked();
			expect(tile("Cloudflare")).toHaveAttribute("aria-disabled", "true");
			expect(tile("Brevo")).toHaveFocus();
		};

		// A failed save drops nothing that was typed.
		await pickDuringSave(1);
		await act(async () => requests[0]?.fail());
		await waitFor(() => expect(tile("Brevo")).not.toHaveAttribute("aria-disabled"));
		expect(tile("Brevo")).toHaveFocus();
		fireEvent.click(tile("Resend"));
		expect(screen.getByLabelText("Resend API key")).toHaveValue("re_half");
		fireEvent.click(tile("Brevo"));

		await pickDuringSave(2);
		await act(async () => requests[1]?.arrive());
		await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
		expect(tile("Brevo")).toHaveFocus();
		fireEvent.click(tile("Cloudflare"));
		expect(tile("Cloudflare")).toBeChecked();
		fireEvent.click(tile("Brevo"));
		expect(screen.getByLabelText("Brevo API key")).toHaveValue(SECRET_MASK);
		expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
	});

	it("never sends a typed key whose service another tab switched off", async () => {
		api.getAll.mockResolvedValue({
			...RESEND_SAVED,
			email_provider: "brevo",
			brevo_api_key: SECRET_MASK,
		});
		const client = renderPage(<EmailSettingsPage />);
		await screen.findByLabelText("Brevo API key");
		type("Brevo API key", "xkeysib-hidden");
		api.getAll.mockResolvedValue({ ...RESEND_SAVED, brevo_api_key: SECRET_MASK });
		await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
		await screen.findByLabelText("Resend API key");
		type("From address", "new@example.com");
		pressSave();
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
		expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
			{ key: "email_from", value: "new@example.com" },
		]);
		fireEvent.click(tile("Brevo"));
		expect(screen.getByLabelText("Brevo API key")).toHaveValue("xkeysib-hidden");
	});

	it("asks for the key again on the way back to Resend", async () => {
		api.getAll.mockResolvedValue({
			...RESEND_SAVED,
			email_provider: "brevo",
			brevo_api_key: SECRET_MASK,
		});
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		fireEvent.click(tile("Resend"));
		const key = screen.getByLabelText("Resend API key");
		expect(key).toHaveValue("");
		expect(key).toHaveAccessibleDescription(
			/^The key saved earlier may be from another service, so LinkDen won't use it\. Paste a key from Resend\./,
		);
		pressSave();
		await waitFor(() => expect(key).toHaveAccessibleDescription(/Paste your Resend API key\./));
		expect(api.updateBulk).not.toHaveBeenCalled();
		type("Resend API key", "re_again");
		pressSave();
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
		expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
			{ key: "email_provider", value: "resend" },
			{ key: "email_api_key", value: "re_again" },
		]);
	});

	it.each([
		["resend", "Resend", "email_api_key"],
		["brevo", "Brevo", "brevo_api_key"],
	])("keeps the guide link, without the steps, once %s is set up", async (id, name, key) => {
		const from = { email_provider: id, email_from: "me@example.com" };
		api.getAll.mockResolvedValue({ ...from, [key]: SECRET_MASK });
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		expect(
			screen.getByRole("link", { name: new RegExp(`^How to set up ${name}`) }),
		).toHaveAttribute("href", expect.stringMatching(new RegExp(`contact-form#set-up-${id}$`)));
		expect(screen.queryByRole("list", { name: `Connect ${name}` })).toBeNull();
	});

	it("shows the warning but no key field for Cloudflare, and the Workers Free rule once, before and after the save", async () => {
		const saved = { email_provider: "cloudflare", email_from: "me@example.com" };
		const limit =
			"On the Workers Free plan, Cloudflare sends only to addresses you verified there. If you change your sign-in address, verify the new one first.";
		const expectWarning = () => {
			const guide = screen.getByRole("link", { name: /^the LinkDen guide/ });
			expect(guide).toHaveAttribute(
				"href",
				expect.stringMatching(/contact-form#set-up-cloudflare$/),
			);
			expect(guide.closest("p")).toHaveTextContent(
				/a rule that makes other mail from it bounce\.$/,
			);
			expect(screen.getAllByText(/On the Workers Free plan/)).toHaveLength(1);
			expect(screen.queryByLabelText(/key|token|account ID/i)).toBeNull();
		};
		api.getAll.mockResolvedValue({ ...saved, email_from: "" });
		const client = renderPage(<EmailSettingsPage />);
		await screen.findByText(/^Email isn't set up\./);
		expectWarning();
		expect(screen.getByRole("list", { name: "Connect Cloudflare" })).toHaveTextContent(
			/because Cloudflare sends only to addresses you verified\./,
		);
		expect(screen.queryByText(limit)).toBeNull();

		api.getAll.mockResolvedValue(saved);
		await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
		await screen.findByText(
			"Your from address is saved. Send a test email to check that Cloudflare can send from it.",
		);
		expectWarning();
		expect(screen.getByText(limit)).toBeTruthy();
		expect(screen.queryByRole("list", { name: "Connect Cloudflare" })).toBeNull();
	});

	it("warns that an empty from address turns Cloudflare's email off", async () => {
		const off =
			"Saving now turns email off. Password resets, sign-in links and message alerts then stop.";
		api.getAll.mockResolvedValue({ email_provider: "cloudflare", email_from: "me@example.com" });
		renderPage(<EmailSettingsPage />);
		const from = await screen.findByLabelText("From address");
		expect(from).toHaveAccessibleDescription(/^Use a domain you added to Email Sending\./);
		type("From address", "");
		expect(from).toHaveAccessibleDescription(off);
		// Another service is then asked for an address, so nothing is turned off.
		fireEvent.click(tile("Brevo"));
		expect(from).not.toHaveAccessibleDescription(off);
		fireEvent.click(tile("Cloudflare"));
		pressSave();
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
		expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([{ key: "email_from", value: "" }]);
	});

	it.each([
		["Resend", ["https://resend.com/domains", "https://resend.com/api-keys"]],
		[
			"Brevo",
			[
				"https://account.brevo.com/senders",
				"https://app.brevo.com/settings/keys/api",
				"https://help.brevo.com/hc/en-us/articles/5740111683858",
			],
		],
		[
			"Cloudflare",
			[
				"https://dash.cloudflare.com/?to=/:account/email-service/sending",
				"https://developers.cloudflare.com/email-service/configuration/destination-addresses/",
			],
		],
	])("lists the steps to connect %s, one link each", async (name, hrefs) => {
		api.getAll.mockResolvedValue({});
		renderPage(<EmailSettingsPage />);
		await screen.findByLabelText("From address");
		fireEvent.click(tile(name));
		const steps = within(screen.getByRole("list", { name: `Connect ${name}` }));
		const links = steps.getAllByRole("listitem").map((step) => within(step).getByRole("link"));
		expect(links.map((link) => link.getAttribute("href"))).toEqual(hrefs);
		for (const link of links) expect(link).toHaveAccessibleName(/\(opens in new tab\)$/);
	});

	it("reminds of the privacy policy from the switch until after the save, when a text is in use", async () => {
		const policy = { branding_pp_mode: "text", branding_pp_text: "Our policy" };
		const reminder = () => screen.queryByText(/^Your privacy policy may still name Resend\./);
		api.getAll.mockResolvedValue({ ...RESEND_SAVED, ...policy });
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		expect(reminder()).toBeNull();
		fireEvent.click(tile("Brevo"));
		expect(reminder()).toBeTruthy();
		expect(screen.getByRole("link", { name: "Design, Branding" })).toHaveAttribute(
			"href",
			"/admin/design/branding#privacy-policy-and-terms",
		);
		type("Brevo API key", "xkeysib-new");
		api.updateBulk.mockImplementation(async () => {
			api.getAll.mockResolvedValue({
				...RESEND_SAVED,
				...policy,
				email_provider: "brevo",
				brevo_api_key: SECRET_MASK,
			});
			return { success: true };
		});
		pressSave();
		await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
		await screen.findByText(KEYS_SAVED);
		expect(reminder()).toBeTruthy();
		cleanup();

		api.getAll.mockResolvedValue({ ...RESEND_SAVED, ...policy, branding_pp_mode: "url" });
		renderPage(<EmailSettingsPage />);
		await screen.findByText(KEYS_SAVED);
		fireEvent.click(tile("Brevo"));
		expect(reminder()).toBeNull();
	});

	describe("the test email", () => {
		const button = () => screen.queryByRole("button", { name: /^(Send a test email|Sending…)$/ });

		it("is there only once the saved service is complete, and waits for a save", async () => {
			api.getAll.mockResolvedValue({ email_from: "me@example.com" });
			const client = renderPage(<EmailSettingsPage />);
			await screen.findByLabelText("From address");
			expect(button()).toBeNull();
			api.getAll.mockResolvedValue(RESEND_SAVED);
			await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
			await waitFor(() => expect(button()).toBeTruthy());
			type("From address", "new@example.com");
			expect(button()).toHaveAttribute("aria-disabled", "true");
			expect(button()).toHaveAccessibleDescription(
				"Save or discard your changes first. The test uses what is saved.",
			);
			fireEvent.click(button() as HTMLElement);
			expect(api.sendTestEmail).not.toHaveBeenCalled();
		});

		it("shows it is busy, then the answer until the next save", async () => {
			api.getAll.mockResolvedValue(RESEND_SAVED);
			let answer = (_: unknown) => {};
			api.sendTestEmail.mockReturnValue(new Promise((resolve) => (answer = resolve)));
			renderPage(<EmailSettingsPage />);
			await waitFor(() => expect(button()).toBeTruthy());
			fireEvent.click(button() as HTMLElement);
			await waitFor(() => expect(button()).toHaveAttribute("aria-busy", "true"));
			fireEvent.click(button() as HTMLElement);
			const message = "Resend refused the key. Paste a new one.";
			await act(async () => answer({ result: "failed", message }));
			expect((await screen.findByText(message)).closest('[role="status"]')).toHaveClass(
				"text-destructive",
			);
			expect(api.sendTestEmail).toHaveBeenCalledTimes(1);
			type("Resend API key", "re_new");
			expect(screen.getByText(message)).toBeTruthy();
			pressSave();
			await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
			expect(screen.queryByText(message)).toBeNull();

			const sent = "Sent to me@example.com. Check your inbox and spam folder.";
			api.sendTestEmail.mockResolvedValue({ result: "sent", message: sent });
			fireEvent.click(button() as HTMLElement);
			expect((await screen.findByText(sent)).closest('[role="status"]')).not.toHaveClass(
				"text-destructive",
			);
		});

		it("says when LinkDen itself refuses", async () => {
			api.getAll.mockResolvedValue(RESEND_SAVED);
			api.sendTestEmail.mockRejectedValue(
				Object.assign(new Error("Too many requests. Wait a minute and try again."), {
					data: { httpStatus: 429 },
				}),
			);
			renderPage(<EmailSettingsPage />);
			await waitFor(() => expect(button()).toBeTruthy());
			fireEvent.click(button() as HTMLElement);
			expect(
				await screen.findByText(
					"Couldn't send the test email. Too many requests. Wait a minute and try again.",
				),
			).toBeTruthy();
		});
	});

	it("saves only CAPTCHA changes while retaining hidden legacy MapKit configuration", async () => {
		api.getAll.mockResolvedValue({
			captcha_provider: "turnstile",
			captcha_site_key: "old-site-key",
			captcha_secret_key: "••••••",
			mapkit_enabled: "true",
			mapkit_token: "retained-token".repeat(100),
		});
		renderPage(<SpamProtectionPage />);
		fireEvent.change(await screen.findByLabelText("Site key"), {
			target: { value: "new-site-key" },
		});
		expect(screen.queryByText(/MapKit|Apple Maps/)).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
		expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
			...pair("turnstile", "new-site-key", ["turnstile", "old-site-key"]),
		]);
	});

	it("never puts a saved key in the page, and doesn't send its mask", async () => {
		api.getAll.mockResolvedValue({ email_api_key: SECRET_MASK, email_from: "me@example.com" });
		renderPage(<EmailSettingsPage />);
		const key = await screen.findByLabelText("Resend API key");
		expect(key).toHaveValue(SECRET_MASK);
		expect(key).toHaveAccessibleDescription("Saved. Paste a new key to replace it.");
		fireEvent.change(screen.getByLabelText("From address"), {
			target: { value: "new@example.com" },
		});
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
		expect(JSON.stringify(api.updateBulk.mock.calls[0]?.[0])).not.toContain("email_api_key");
	});

	it.each(["the same masked answer", "a failed refresh"])(
		"takes a replaced key out of the page after the save, with %s",
		async (kind) => {
			api.getAll.mockImplementation(async () => ({
				email_api_key: SECRET_MASK,
				email_from: "me@example.com",
			}));
			api.updateBulk.mockImplementation(async () => {
				if (kind === "a failed refresh") api.getAll.mockRejectedValue(new Error("network"));
				return { success: true };
			});
			renderPage(<EmailSettingsPage />);
			const key = await screen.findByLabelText("Resend API key");
			fireEvent.change(key, { target: { value: "re_new_key" } });
			fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
			await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
			expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
				{ key: "email_api_key", value: "re_new_key" },
			]);
			expect(key).toHaveValue(SECRET_MASK);
			expect(key).toHaveAccessibleDescription("Saved. Paste a new key to replace it.");
		},
	);

	const NOT_SET_UP =
		"Email isn't set up. LinkDen can't send password resets, sign-in links or message alerts.";
	it.each([
		[{}, NOT_SET_UP],
		[{ email_from: "me@example.com" }, NOT_SET_UP],
		[{ email_api_key: SECRET_MASK }, NOT_SET_UP],
		[RESEND_SAVED, KEYS_SAVED],
		[{ ...RESEND_SAVED, email_provider: "brevo" }, NOT_SET_UP],
		[{ ...RESEND_SAVED, email_provider: "brevo", brevo_api_key: SECRET_MASK }, KEYS_SAVED],
	])("says whether email is set up, from what is saved (%j)", async (saved, words) => {
		api.getAll.mockResolvedValue(saved);
		renderPage(<EmailSettingsPage />);
		expect(await screen.findByText(words)).toBeTruthy();
		fireEvent.change(screen.getByLabelText(/API key$/), { target: { value: "typed" } });
		expect(screen.getByText(words)).toBeTruthy();
		// How to connect a service is for before it is connected.
		const steps = screen.queryByRole("list", { name: /^Connect/ });
		if (words === NOT_SET_UP) expect(steps).toBeTruthy();
		else expect(steps).toBeNull();
	});

	it("says when a key is not a Resend key", async () => {
		api.getAll.mockResolvedValue({ email_from: "me@example.com" });
		renderPage(<EmailSettingsPage />);
		const key = await screen.findByLabelText("Resend API key");
		for (const value of ["nonsense", "re_"]) {
			fireEvent.change(key, { target: { value } });
			fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
			await waitFor(() =>
				expect(key).toHaveAccessibleDescription(/ Paste the whole key from Resend\.$/),
			);
			expect(api.updateBulk).not.toHaveBeenCalled();
		}
		fireEvent.change(key, { target: { value: "re_new" } });
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() =>
			expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
				{ key: "email_api_key", value: "re_new" },
			]),
		);
	});

	it("changes nothing when only spaces are entered, over a saved key or a new one", async () => {
		api.getAll.mockResolvedValue({ email_api_key: SECRET_MASK, email_from: "me@example.com" });
		renderPage(<EmailSettingsPage />);
		const key = await screen.findByLabelText("Resend API key");
		for (const value of ["   ", `${SECRET_MASK} `, `•• ${SECRET_MASK.slice(2)}`]) {
			fireEvent.change(key, { target: { value } });
			expect(key).toHaveValue(SECRET_MASK);
			expect(key).toHaveAccessibleDescription("Saved. Paste a new key to replace it.");
			expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
		}
		fireEvent.change(key, { target: { value: " re_new " } });
		expect(key).toHaveValue("re_new");
		fireEvent.change(key, { target: { value: "  " } });
		expect(key).toHaveValue("re_new");
	});

	it("keeps the email form on the spacing scale", async () => {
		api.getAll.mockResolvedValue({});
		renderPage(<EmailSettingsPage />);
		const status = await screen.findByText(NOT_SET_UP);
		expect(status.parentElement).toHaveClass("space-y-4");
	});

	it("names the card for what it holds", async () => {
		api.getAll.mockResolvedValue({});
		renderPage(<SpamProtectionPage />);
		expect(
			await screen.findByRole("heading", { level: 2, name: "Contact form check" }),
		).toBeTruthy();
		expect(screen.queryByRole("heading", { level: 2, name: "Spam protection" })).toBeNull();
	});

	it("says what removing the key does", async () => {
		api.getAll.mockResolvedValue({ email_api_key: SECRET_MASK, email_from: "me@example.com" });
		renderPage(<EmailSettingsPage />);
		const key = await screen.findByLabelText("Resend API key");
		fireEvent.change(key, { target: { value: "" } });
		expect(key).toHaveValue("");
		expect(key).toHaveAccessibleDescription(
			"Saving now removes the key. Password resets, sign-in links and message alerts then stop.",
		);
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() =>
			expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([{ key: "email_api_key", value: "" }]),
		);
	});

	it("offers where messages go as one named group, and says why a choice can't work", async () => {
		api.getAll.mockResolvedValue({});
		renderPage(<EmailSettingsPage />);
		const group = await screen.findByRole("radiogroup", { name: "Send new messages to" });
		expect(group).toHaveAccessibleDescription(
			"Emails go to the address you sign in with. If one can't be sent, the message is kept in your Inbox.",
		);
		fireEvent.click(screen.getByRole("radio", { name: /Inbox and email/ }));
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
		await waitFor(() =>
			expect(group).toHaveAccessibleDescription(
				/Finish setting up email above, or choose Inbox only\.$/,
			),
		);
		expect(api.updateBulk).not.toHaveBeenCalled();
	});

	it("says when a field edited here also changed on the server", async () => {
		api.getAll.mockResolvedValue({ email_from: "me@example.com" });
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
		});
		render(
			<QueryClientProvider client={client}>
				<EmailSettingsPage />
			</QueryClientProvider>,
		);
		fireEvent.change(await screen.findByLabelText("From address"), {
			target: { value: "here@example.com" },
		});
		api.getAll.mockResolvedValue({ email_from: "there@example.com" });
		await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
		expect(
			(
				await screen.findAllByText(
					"Also changed in another tab or on another device. Saving keeps what you see here.",
				)
			).length,
		).toBeGreaterThan(0);
		expect(screen.getByLabelText("From address")).toHaveValue("here@example.com");
	});

	describe("the two keys of a spam protection service", () => {
		const service = () => screen.getByLabelText("Service", { selector: "button" });
		// By label, and without the check for hidden parents: those are slow on a busy machine.
		const pick = async (name: string) => {
			fireEvent.click(service());
			const option = await screen.findByRole("option", { name, hidden: true });
			await act(async () => {
				fireEvent.pointerDown(option, { pointerType: "mouse" });
				fireEvent.mouseMove(option);
				fireEvent.click(option);
			});
		};
		const isInvalid = (label: string) =>
			screen.getByLabelText(label).getAttribute("aria-invalid") === "true";

		it("start without an error, even after a failed Save", async () => {
			api.getAll.mockResolvedValue({});
			renderPage(<SpamProtectionPage />);
			await screen.findByLabelText("Service");
			await pick("hCaptcha");
			expect(isInvalid("Site key")).toBe(false);
			expect(isInvalid("Secret key")).toBe(false);

			fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
			await waitFor(() => expect(isInvalid("Site key")).toBe(true));
			expect(screen.getByLabelText("Site key")).toHaveAccessibleDescription("Enter the site key.");
			expect(screen.getByLabelText("Secret key")).toHaveAccessibleDescription(
				"Enter the secret key.",
			);
			expect(screen.getByRole("button", { name: "2 fields need fixing" })).toBeTruthy();

			await pick("None");
			expect(screen.queryByLabelText("Site key")).toBeNull();
			await pick("Cloudflare Turnstile");
			expect(isInvalid("Site key")).toBe(false);
			expect(isInvalid("Secret key")).toBe(false);
			expect(screen.queryByRole("button", { name: /need fixing/ })).toBeNull();
			expect(api.updateBulk).not.toHaveBeenCalled();
		});

		const SAVED = {
			captcha_provider: "turnstile",
			captcha_site_key: "0x4SITE",
			captcha_secret_key: SECRET_MASK,
		};
		const site = () => screen.getByLabelText("Site key");
		const secret = () => screen.getByLabelText("Secret key");
		const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

		it("belong to one service: another one needs its own pair", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			await screen.findByLabelText("Site key");
			await pick("hCaptcha");
			expect(site()).toHaveValue("");
			expect(secret()).toHaveValue("");
			expect(isInvalid("Site key")).toBe(false);
			expect(service()).toHaveAccessibleDescription(
				/The saved keys are for Cloudflare Turnstile\. Enter both keys from hCaptcha\.$/,
			);
			save();
			await screen.findByRole("button", { name: "2 fields need fixing" });
			expect(api.updateBulk).not.toHaveBeenCalled();

			// Back to the saved service: its pair is there again and nothing is unsaved.
			await pick("Cloudflare Turnstile");
			expect(site()).toHaveValue("0x4SITE");
			expect(secret()).toHaveValue(SECRET_MASK);
			await waitFor(() =>
				expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull(),
			);
		});

		it("come back as the saved pair, whatever was typed for the other service", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			await screen.findByLabelText("Site key");
			await pick("hCaptcha");
			fireEvent.change(site(), { target: { value: "H-SITE" } });
			// Between two services that aren't the saved one, a typed key stays.
			await pick("Google reCAPTCHA v2 (checkbox)");
			expect(site()).toHaveValue("H-SITE");
			expect(secret()).toHaveValue("");

			await pick("Cloudflare Turnstile");
			expect(site()).toHaveValue("0x4SITE");
			expect(secret()).toHaveValue(SECRET_MASK);
			await waitFor(() =>
				expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull(),
			);
		});

		it("stay when they were typed for the wrong service", async () => {
			api.getAll.mockResolvedValue({});
			renderPage(<SpamProtectionPage />);
			await screen.findByLabelText("Service");
			await pick("hCaptcha");
			fireEvent.change(site(), { target: { value: "0x4NEW" } });
			await pick("Cloudflare Turnstile");
			expect(site()).toHaveValue("0x4NEW");
		});

		it("are not sent out of sight with None, and the saved ones stay", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Site key"), { target: { value: "half" } });
			await pick("None");
			expect(service()).toHaveAccessibleDescription(
				/Saving turns spam protection off\. The Cloudflare Turnstile keys stay saved\.$/,
			);
			save();
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalled());
			expect(api.updateBulk.mock.calls[0]?.[0]).toEqual(
				pair("none", "0x4SITE", ["turnstile", "0x4SITE"]),
			);
		});

		it("don't move on when they were typed for the saved service", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Site key"), { target: { value: "0x4NEW" } });
			await pick("hCaptcha");
			expect(site()).toHaveValue("");
			expect(secret()).toHaveValue("");
			save();
			await screen.findByRole("button", { name: "2 fields need fixing" });
			expect(api.updateBulk).not.toHaveBeenCalled();
		});

		/** hCaptcha and its two keys are on their way, over a saved Turnstile. The server keeps what it gets. */
		const sendHcaptcha = async () => {
			let stored: Record<string, string> = SAVED;
			let arrive = () => {};
			let fail = () => {};
			api.getAll.mockImplementation(async () => ({ ...stored }));
			api.updateBulk.mockImplementationOnce(
				(entries: { key: string; value: string }[]) =>
					new Promise((resolve, reject) => {
						arrive = () => {
							stored = Object.fromEntries(entries.map(({ key, value }) => [key, value]));
							stored.captcha_secret_key = SECRET_MASK;
							resolve({ success: true });
						};
						fail = () => reject(new Error("network"));
					}),
			);
			renderPage(<SpamProtectionPage />);
			await screen.findByLabelText("Site key");
			await pick("hCaptcha");
			fireEvent.change(site(), { target: { value: "H-SITE" } });
			fireEvent.change(secret(), { target: { value: "H-SECRET" } });
			save();
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
			return { arrive: () => act(async () => arrive()), fail: () => act(async () => fail()) };
		};

		it.each(["Cloudflare Turnstile", "Google reCAPTCHA v2 (checkbox)"])(
			"are needed again for %s, picked while hCaptcha is being saved",
			async (other) => {
				const { arrive } = await sendHcaptcha();
				await pick(other);
				await arrive();
				await waitFor(() =>
					expect(service()).toHaveAccessibleDescription(
						/The saved keys are for hCaptcha\. Enter both keys from/,
					),
				);
				expect(site()).toHaveValue("");
				expect(secret()).toHaveValue("");
				expect(isInvalid("Site key")).toBe(false);
				save();
				await screen.findByRole("button", { name: "2 fields need fixing" });
				expect(api.updateBulk).toHaveBeenCalledTimes(1);
			},
		);

		it("are not sent with None, picked while hCaptcha is being saved", async () => {
			const { arrive } = await sendHcaptcha();
			await pick("None");
			await arrive();
			await waitFor(() =>
				expect(service()).toHaveAccessibleDescription(/The hCaptcha keys stay saved\.$/),
			);
			save();
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(2));
			expect(api.updateBulk.mock.calls[1]?.[0]).toEqual(
				pair("none", "H-SITE", ["hcaptcha", "H-SITE"]),
			);
		});

		it("stay when they were typed for the service picked while hCaptcha is being saved", async () => {
			const { arrive } = await sendHcaptcha();
			await pick("Google reCAPTCHA v2 (checkbox)");
			fireEvent.change(site(), { target: { value: "G-SITE" } });
			fireEvent.change(secret(), { target: { value: "G-SECRET" } });
			await arrive();
			await waitFor(() => expect(service()).toHaveAccessibleDescription(/are for hCaptcha\./));
			expect(site()).toHaveValue("G-SITE");
			expect(secret()).toHaveValue("G-SECRET");
		});

		it("are the saved pair again when the save fails after the way back", async () => {
			const { fail } = await sendHcaptcha();
			await pick("Cloudflare Turnstile");
			await fail();
			expect(site()).toHaveValue("0x4SITE");
			expect(secret()).toHaveValue(SECRET_MASK);
		});

		it("don't move on to a service picked while the save runs", async () => {
			const { arrive } = await sendHcaptcha();
			await pick("Google reCAPTCHA v2 (checkbox)");
			// Before the save ends: with only one key replaced, the other would stay and be sent.
			expect(site()).toHaveValue("");
			expect(secret()).toHaveValue("");
			await arrive();
		});

		it("stay when a newer one is typed while they are being saved", async () => {
			const { arrive } = await sendHcaptcha();
			fireEvent.change(secret(), { target: { value: "H-SECRET-2" } });
			await arrive();
			await screen.findByText(/^hCaptcha is on\./);
			expect(secret()).toHaveValue("H-SECRET-2");
			save();
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(2));
			expect(api.updateBulk.mock.calls[1]?.[0]).toEqual([
				...pair("hcaptcha", "H-SITE"),
				{ key: "captcha_secret_key", value: "H-SECRET-2" },
			]);
			expect(toast.info).not.toHaveBeenCalled();
		});

		const ELSEWHERE = {
			captcha_provider: "hcaptcha",
			captcha_site_key: "THEIR-SITE",
			captcha_secret_key: SECRET_MASK,
		};
		/** The form follows the service saved in another tab, and says what happened to the typed key. */
		const expectTheirPair = async () => {
			await waitFor(() =>
				expect(toast.info).toHaveBeenCalledWith(
					"The service was changed in another tab or on another device. What you typed was for Cloudflare Turnstile, so it wasn't saved.",
					expect.anything(),
				),
			);
			expect(toast.info).toHaveBeenCalledTimes(1);
			await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
			expect(service()).toHaveTextContent("hCaptcha");
			expect(site()).toHaveValue("THEIR-SITE");
			expect(secret()).toHaveValue(SECRET_MASK);
			expect(api.updateBulk).not.toHaveBeenCalled();
			expect(toast.success).not.toHaveBeenCalled();
		};

		it.each(["Site key", "Secret key"])(
			"are not sent to a service saved in another tab (%s)",
			async (label) => {
				api.getAll.mockResolvedValue(SAVED);
				renderPage(<SpamProtectionPage />);
				fireEvent.change(await screen.findByLabelText(label), { target: { value: "T-NEW" } });
				api.getAll.mockResolvedValue(ELSEWHERE);
				save();
				await expectTheirPair();
			},
		);

		it("make room for the pair of another tab as soon as it loads", async () => {
			api.getAll.mockResolvedValue(SAVED);
			const client = renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Secret key"), { target: { value: "T-NEW" } });
			api.getAll.mockResolvedValue(ELSEWHERE);
			await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
			await expectTheirPair();
		});

		it("are never sent after a read that shows the service of another tab", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Secret key"), { target: { value: "T-NEW" } });
			// The other tab saves while the reads of this save are on their way.
			const reads = [SAVED, ELSEWHERE];
			let lastRead = "";
			api.getAll.mockImplementation(async () => {
				const answer = reads.shift() ?? ELSEWHERE;
				lastRead = answer.captcha_provider;
				return { ...answer };
			});
			const lastReadAtSend = vi.fn();
			api.updateBulk.mockImplementation(async () => lastReadAtSend(lastRead));
			save();
			await waitFor(() => expect(lastReadAtSend).toHaveBeenCalledTimes(1));
			expect(lastReadAtSend).toHaveBeenCalledWith("turnstile");
		});

		it("stop the first Save when another tab replaced the site key under a typed secret", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Secret key"), { target: { value: "T-NEW" } });
			let answer = (_: Record<string, string>) => {};
			api.getAll.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						answer = resolve;
					}),
			);
			const theirs = { ...SAVED, captcha_site_key: "0x4THEIRS" };
			api.getAll.mockResolvedValue(theirs);
			save();
			await waitFor(() => expect(api.getAll).toHaveBeenCalledTimes(2));
			await act(async () => answer(theirs));
			await screen.findAllByText(
				"Also changed in another tab or on another device. Saving keeps what you see here.",
			);
			expect(site()).toHaveValue("0x4THEIRS");
			expect(secret()).toHaveValue("T-NEW");
			const words =
				"The site key was changed in another tab or on another device. Check that your secret key goes with the site key shown here, then save.";
			expect(secret()).toHaveAccessibleDescription(words);
			await waitFor(() =>
				expect(screen.getAllByRole("status").map((line) => line.textContent)).toContain(words),
			);
			expect(api.updateBulk).not.toHaveBeenCalled();

			save();
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
			expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
				...pair("turnstile", "0x4THEIRS"),
				{ key: "captcha_secret_key", value: "T-NEW" },
			]);
			await waitFor(() =>
				expect(secret()).toHaveAccessibleDescription("Saved. Paste a new key to replace it."),
			);
		});

		it("ask for the secret again when the site key was changed here and in another tab", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Site key"), { target: { value: "0x4MINE" } });
			api.getAll.mockResolvedValue({ ...SAVED, captcha_site_key: "0x4THEIRS" });
			save();
			await waitFor(() => expect(secret()).toHaveValue(""));
			expect(site()).toHaveValue("0x4MINE");
			expect(isInvalid("Secret key")).toBe(false);
			expect(secret()).toHaveAccessibleDescription(
				"The site key was changed in another tab or on another device. Paste the secret key that goes with the site key shown here, then save.",
			);
			save();
			await waitFor(() => expect(isInvalid("Secret key")).toBe(true));
			expect(api.updateBulk).not.toHaveBeenCalled();
			fireEvent.change(secret(), { target: { value: "MY-SECRET" } });
			save();
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
			expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
				...pair("turnstile", "0x4MINE", ["turnstile", "0x4THEIRS"]),
				{ key: "captcha_secret_key", value: "MY-SECRET" },
			]);
		});

		describe("after the page emptied the secret, because both sides changed the site key", () => {
			const THEIRS = "0x4THEIRS";
			const emptied = async () => {
				api.getAll.mockResolvedValue(SAVED);
				renderPage(<SpamProtectionPage />);
				await screen.findByLabelText("Site key");
				fireEvent.change(site(), { target: { value: "0x4MINE" } });
				api.getAll.mockResolvedValue({ ...SAVED, captcha_site_key: THEIRS });
				save();
				await waitFor(() => expect(secret()).toHaveValue(""));
			};
			const typeTheirs = () => fireEvent.change(site(), { target: { value: THEIRS } });
			const isClean = () =>
				waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());

			it("bring it back once the site key is theirs again", async () => {
				await emptied();
				typeTheirs();
				await waitFor(() => expect(secret()).toHaveValue(SECRET_MASK));
				await isClean();
				expect(api.updateBulk).not.toHaveBeenCalled();
			});

			it("bring it back after Discard and Undo too", async () => {
				await emptied();
				fireEvent.click(screen.getByRole("button", { name: "Discard" }));
				await waitFor(() => expect(secret()).toHaveValue(SECRET_MASK));
				const undo = vi.mocked(toast.success).mock.lastCall?.[1]?.action as unknown as {
					onClick: () => void;
				};
				await act(async () => undo.onClick());
				expect(site()).toHaveValue("0x4MINE");
				expect(secret()).toHaveValue("");
				typeTheirs();
				await waitFor(() => expect(secret()).toHaveValue(SECRET_MASK));
				await isClean();
			});

			it("leave it empty when the person emptied it", async () => {
				await emptied();
				typeTheirs();
				await waitFor(() => expect(secret()).toHaveValue(SECRET_MASK));
				fireEvent.change(secret(), { target: { value: "" } });
				fireEvent.change(site(), { target: { value: "0x4OTHER" } });
				typeTheirs();
				await act(async () => {});
				expect(secret()).toHaveValue("");
			});

			it("keep a secret typed since", async () => {
				await emptied();
				fireEvent.change(secret(), { target: { value: "MY-SECRET" } });
				typeTheirs();
				await act(async () => {});
				expect(secret()).toHaveValue("MY-SECRET");
				fireEvent.change(secret(), { target: { value: "" } });
				await act(async () => {});
				expect(secret()).toHaveValue("");
			});
		});

		it("say what they were read beside, so the server can refuse a save another tab overtook", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Secret key"), { target: { value: "T-NEW" } });
			// The other tab lands after the read of this save and before its write.
			api.updateBulk.mockImplementationOnce(async () => {
				api.getAll.mockResolvedValue(ELSEWHERE);
				throw Object.assign(
					new Error("Your spam protection settings changed in another tab or on another device."),
					{ data: { httpStatus: 409 } },
				);
			});
			save();
			await screen.findAllByText(
				/Couldn't save\. Your spam protection settings changed in another tab or on another device\./,
			);
			expect(api.updateBulk.mock.calls[0]?.[0]).toEqual([
				...pair("turnstile", "0x4SITE"),
				{ key: "captcha_secret_key", value: "T-NEW" },
			]);
			fireEvent.click(screen.getByRole("button", { name: "Try again" }));
			await waitFor(() => expect(service()).toHaveTextContent("hCaptcha"));
			expect(site()).toHaveValue("THEIR-SITE");
			expect(secret()).toHaveValue(SECRET_MASK);
			expect(api.updateBulk).toHaveBeenCalledTimes(1);
			expect(toast.info).toHaveBeenCalledTimes(1);
		});

		it("ask for the secret key when another tab replaced the site key under a typed one", async () => {
			api.getAll.mockResolvedValue(SAVED);
			const client = renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Site key"), { target: { value: "0x4MINE" } });
			expect(secret()).toHaveAccessibleDescription("Saved. Paste a new key to replace it.");
			api.getAll.mockResolvedValue({ ...SAVED, captcha_site_key: "0x4THEIRS" });
			await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
			const changed = "The site key was changed in another tab or on another device.";
			await waitFor(() =>
				expect(secret()).toHaveAccessibleDescription(
					`${changed} Paste the secret key that goes with the site key shown here, then save.`,
				),
			);
			expect(site()).toHaveValue("0x4MINE");
			fireEvent.change(secret(), { target: { value: "T-NEW" } });
			expect(secret()).toHaveAccessibleDescription(
				`${changed} Check that your secret key goes with the site key shown here, then save.`,
			);
			fireEvent.click(screen.getByRole("button", { name: "Discard" }));
			await waitFor(() =>
				expect(secret()).toHaveAccessibleDescription("Saved. Paste a new key to replace it."),
			);
		});

		it("don't stop the first Save of None when another tab replaced the site key", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			await screen.findByLabelText("Site key");
			await pick("None");
			api.getAll.mockResolvedValue({ ...SAVED, captcha_site_key: "0x4THEIRS" });
			save();
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(1));
			expect(api.updateBulk.mock.calls[0]?.[0]).toEqual(
				pair("none", "0x4THEIRS", ["turnstile", "0x4THEIRS"]),
			);
		});

		it("are not sent out of sight when another tab turned the service off", async () => {
			api.getAll.mockResolvedValue(SAVED);
			renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Secret key"), { target: { value: "T-NEW" } });
			api.getAll.mockResolvedValue({ ...SAVED, captcha_provider: "none" });
			save();
			await screen.findByText("Spam protection is off.");
			await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
			expect(api.updateBulk).not.toHaveBeenCalled();
		});

		it("don't come back with Undo beside a service saved since", async () => {
			api.getAll.mockResolvedValue(SAVED);
			const client = renderPage(<SpamProtectionPage />);
			fireEvent.change(await screen.findByLabelText("Secret key"), { target: { value: "T-NEW" } });
			fireEvent.click(screen.getByRole("button", { name: "Discard" }));
			api.getAll.mockResolvedValue(ELSEWHERE);
			await act(() => client.invalidateQueries({ queryKey: ["settings"] }));
			await waitFor(() => expect(site()).toHaveValue("THEIR-SITE"));
			const undo = vi.mocked(toast.success).mock.lastCall?.[1]?.action as unknown as {
				onClick: () => void;
			};
			vi.mocked(toast.success).mockClear();
			await act(async () => undo.onClick());
			await expectTheirPair();
		});

		it("are sent with their service again when a failed save has arrived after all", async () => {
			const { arrive, fail } = await sendHcaptcha();
			await fail();
			await arrive();
			await pick("Cloudflare Turnstile");
			fireEvent.change(secret(), { target: { value: "T-NEW" } });
			await act(async () =>
				fireEvent.click(screen.getByRole("button", { name: /Try again|Save changes/ })),
			);
			await waitFor(() => expect(api.updateBulk).toHaveBeenCalledTimes(2));
			expect(api.updateBulk.mock.calls[1]?.[0]).toEqual([
				...pair("turnstile", "0x4SITE", ["hcaptcha", "H-SITE"]),
				{ key: "captcha_secret_key", value: "T-NEW" },
			]);
		});

		it("say so when they were saved before the service was turned off", async () => {
			api.getAll.mockResolvedValue({ ...SAVED, captcha_provider: "none" });
			renderPage(<SpamProtectionPage />);
			await screen.findByLabelText("Service");
			await pick("hCaptcha");
			expect(site()).toHaveAccessibleDescription(
				"This key and the secret key were saved earlier. Check that both are from hCaptcha.",
			);
			expect(secret()).toHaveAccessibleDescription("Saved. Paste a new key to replace it.");
		});

		const ONE_OLD =
			"This key was saved earlier. Check that it is from hCaptcha, or paste a new one.";
		it("keep saying so while one of the two is still the old one", async () => {
			api.getAll.mockResolvedValue({ ...SAVED, captcha_provider: "none" });
			renderPage(<SpamProtectionPage />);
			await screen.findByLabelText("Service");
			await pick("hCaptcha");
			fireEvent.change(site(), { target: { value: "H-SITE" } });
			expect(site()).not.toHaveAccessibleDescription();
			expect(secret()).toHaveAccessibleDescription(ONE_OLD);

			fireEvent.change(secret(), { target: { value: "H-SECRET" } });
			expect(secret()).not.toHaveAccessibleDescription();

			fireEvent.change(site(), { target: { value: "0x4SITE" } });
			expect(site()).toHaveAccessibleDescription(ONE_OLD);
		});

		it.each([
			[{}, "Spam protection is off."],
			[
				SAVED,
				"Cloudflare Turnstile is on. LinkDen hasn't tested the keys. To check them, send a message from your page. This works only while Accept messages is on in the Inbox and your page has a contact form.",
			],
			[
				{ ...SAVED, captcha_secret_key: "" },
				"Cloudflare Turnstile is on, but a key is missing. Your contact form can't take messages until you add it.",
			],
		])("are behind the line that says how things are now (%j)", async (saved, words) => {
			api.getAll.mockResolvedValue(saved);
			renderPage(<SpamProtectionPage />);
			const line = await screen.findByText(words);
			// Only the state that takes no messages is a warning.
			expect(line.closest("[data-slot=alert]") !== null).toBe(words.includes("missing"));
		});
	});
});
