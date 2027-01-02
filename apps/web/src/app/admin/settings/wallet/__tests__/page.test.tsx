import { SECRET_MASK } from "@linkden/validators/settings-registry";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
	config: vi.fn(),
	preview: vi.fn(),
	signing: vi.fn(),
	keys: vi.fn(),
	update: vi.fn(),
	updateKeys: vi.fn(),
}));
const toast = vi.hoisted(() => ({
	success: vi.fn((_text: string, _options: { action?: { onClick: () => void } }) => "toast-id"),
	error: vi.fn(),
	dismiss: vi.fn(),
}));
const previewSlot = vi.hoisted(() => vi.fn());
vi.mock("@linkden/env/web", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://example.com" } }));
vi.mock("@/utils/trpc", () => {
	const query = (name: string, queryFn: () => unknown) => ({
		queryOptions: () => ({ queryKey: ["wallet", name], queryFn }),
	});
	return {
		trpc: {
			wallet: {
				getConfig: query("config", api.config),
				generatePreview: query("preview", api.preview),
				getSigningStatus: query("signing", api.signing),
				getSigningKeys: query("keys", api.keys),
				updateConfig: { mutationOptions: () => ({ mutationFn: api.update }) },
				updateSigningKeys: { mutationOptions: () => ({ mutationFn: api.updateKeys }) },
			},
		},
	};
});
vi.mock("@/components/admin/preview-slot", () => ({ usePreviewSlot: previewSlot }));
// Image slots pull in the upload/crop stack, which these tests don't exercise.
vi.mock("@/components/admin/wallet/pass-image-slots", () => ({ PassImageSlots: () => null }));
vi.mock("sonner", () => ({ toast }));
const reportSignedOut = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-admin-session", () => ({ reportSignedOut }));
// The real one still runs.
vi.mock("@/lib/save-file", { spy: true });

import { saveFile } from "@/lib/save-file";
import { SAVE_TIMEOUT_MS } from "@/lib/save-result";
import WalletSettingsPage from "../page";

const CERT_PEM =
	"-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUQ2VydGlmaWNhdGVGaXh0dXJl\n-----END CERTIFICATE-----";

let client: QueryClient;
const source = {
	signerCert: "settings",
	signerKey: "settings",
	wwdrCert: "settings",
	teamId: "settings",
	passTypeId: "settings",
};
const ready = {
	signerCert: true,
	signerKey: true,
	wwdrCert: true,
	teamId: true,
	passTypeId: true,
	source,
};
const notReady = { ...ready, signerKey: false, source: { ...source, signerKey: "missing" } };
const savedKeys = {
	hasSignerCert: false,
	hasSignerKey: true,
	hasWwdrCert: true,
	teamId: "ABC123DEF4",
	passTypeId: "pass.com.example",
};

beforeEach(() => {
	vi.clearAllMocks();
	api.config.mockReset().mockResolvedValue({ wallet_pass_enabled: "true" });
	api.preview.mockReset().mockResolvedValue({});
	api.signing.mockReset().mockResolvedValue(ready);
	api.keys.mockReset().mockResolvedValue(savedKeys);
	api.update.mockReset().mockResolvedValue({ success: true });
	api.updateKeys.mockReset().mockResolvedValue({ success: true });
	client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
});
afterEach(() => {
	const unanswered = client.isMutating();
	cleanup();
	client.clear();
	// A save gives up after SAVE_TIMEOUT_MS and then reads the design, in whichever test runs by then.
	expect(unanswered, "every save must have its answer before the test ends").toBe(0);
});

const renderPage = () =>
	render(
		<QueryClientProvider client={client}>
			<WalletSettingsPage />
		</QueryClientProvider>,
	);
const downloads = () => screen.findByRole("switch", { name: "Allow downloads" });
const type = (label: string, value: string) =>
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** The visible button of the bar, not the hidden one that lets Enter save. */
const press = (name: string) =>
	act(async () => {
		fireEvent.click(screen.getByRole("button", { name }));
	});
const undo = () => act(() => toast.success.mock.lastCall?.[1].action?.onClick());
/** The number of ready signing items has an element of its own, so the line is found by its paragraph. */
const line = (text: string) => (_: string, element: Element | null) =>
	element?.tagName === "P" && element.textContent === text;

describe("Allow downloads", () => {
	it("waits for the signing check, and can't be turned on while it runs again", async () => {
		api.config.mockResolvedValue({ wallet_pass_enabled: "false" });
		let fail!: (error: Error) => void;
		api.signing.mockImplementationOnce(
			() =>
				new Promise((_, reject) => {
					fail = reject;
				}),
		);
		renderPage();
		await waitFor(() => expect(api.signing).toHaveBeenCalled());
		expect(await screen.findByText("Loading your Wallet pass…")).toBeTruthy();
		expect(screen.queryByRole("switch", { name: "Allow downloads" })).toBeNull();

		await act(async () => fail(new Error("offline")));
		expect(await screen.findByText("Unavailable")).toBeTruthy();
		api.signing.mockImplementation(() => new Promise(() => {}));
		await press("Try again");
		expect(await screen.findByText("Checking setup")).toBeTruthy();
		expect(screen.queryByText("Not set up")).toBeNull();
		expect(await downloads()).toHaveAttribute("aria-disabled", "true");
		fireEvent.click(await downloads());
		expect(api.update).not.toHaveBeenCalled();
		expect(screen.queryByRole("link", { name: "Download pass" })).toBeNull();
	});

	it("says Needs attention when a saved key can't be used", async () => {
		api.config.mockResolvedValue({ wallet_pass_enabled: "false" });
		api.signing.mockResolvedValue({
			...ready,
			signerCert: false,
			problem: { signerCert: "expired" },
		});
		renderPage();
		expect(await screen.findByText("Needs attention")).toBeTruthy();
		expect(await downloads()).toHaveAccessibleDescription(/first fix the signing keys below/);
	});

	it.each([
		["missing", notReady, /the pass can't be signed yet\. Finish the signing keys below/],
		["failed", new Error("offline"), /couldn't be checked, so there is no download right now/],
	])(
		"says why there is no download while downloads are on and signing is not ready (%s)",
		async (_, answer, text) => {
			if (answer instanceof Error) api.signing.mockRejectedValue(answer);
			else api.signing.mockResolvedValue(answer);
			renderPage();
			expect(await downloads()).toHaveAccessibleDescription(text);
			expect(await downloads()).not.toHaveAttribute("aria-disabled", "true");
			expect(screen.queryByRole("link", { name: "Download pass" })).toBeNull();
		},
	);

	it("says that the file has the saved design while something is unsaved", async () => {
		api.config.mockResolvedValue({
			wallet_pass_enabled: "true",
			wallet_secondary_fields: JSON.stringify([{ key: "a", label: "Role", value: "Owner" }]),
		});
		renderPage();
		const link = await screen.findByRole("link", { name: "Download pass" });
		// With large text the words wrap: jsdom has no layout, so this asks for the classes.
		expect(link).toHaveClass("h-auto", "max-w-full", "whitespace-normal");
		expect(link).not.toHaveClass("whitespace-nowrap");
		expect(link).not.toHaveAccessibleDescription();
		type("Organization", "Studio");
		expect(link).toHaveAccessibleDescription(
			"You have unsaved changes. The file has your last saved design, not what the preview shows.",
		);
		await press("Discard");
		expect(link).not.toHaveAccessibleDescription();
	});

	const profile = { name: "Ada Lovelace", email: "ada@example.com" };
	const atRow = /^No fields yet.*the email you sign in with, ada@example\.com\. To keep it off/;
	const atDownload = /^This pass has the email you sign in with, ada@example\.com\./;
	const UNNAMED =
		"This pass has the email you sign in with. To keep it off, add a field to the second row.";

	it.each(["slow", "failed"])(
		"says at the download that the pass has the sign-in email, also with a %s preview",
		async (preview) => {
			api.preview.mockImplementation(() =>
				preview === "slow" ? new Promise(() => {}) : Promise.reject(new Error("offline")),
			);
			renderPage();
			const link = await screen.findByRole("link", { name: "Download pass" });
			expect(link).toHaveAccessibleDescription(UNNAMED);
			expect(
				screen.getByText(/Until then the pass shows the email you sign in with\. To/),
			).toBeTruthy();
			type("Organization", "Studio");
			expect(link).toHaveAccessibleDescription(
				`You have unsaved changes. The file has your last saved design, not what the preview shows. ${UNNAMED}`,
			);
		},
	);

	it("says nothing about the email when the saved settings keep it off", async () => {
		api.config.mockResolvedValue({ wallet_pass_enabled: "true", wallet_show_email: "false" });
		renderPage();
		expect(
			await screen.findByRole("link", { name: "Download pass" }),
		).not.toHaveAccessibleDescription();
		expect(screen.queryByText(/the email you sign in with/)).toBeNull();
		expect(
			screen.getByText("No fields. Until you add some, the pass shows your account name."),
		).toBeTruthy();
	});

	it("says that the pass has the sign-in email, at the row and at the download", async () => {
		api.preview.mockResolvedValue({ profile, showName: true, showEmail: true });
		renderPage();
		expect(await screen.findByText(atRow)).toBeTruthy();
		expect(screen.getByText(atDownload)).toBeTruthy();
		// A field that isn't saved yet is not in the file.
		fireEvent.click(screen.getByRole("button", { name: "Add Second row field" }));
		expect(screen.queryByText(atRow)).toBeNull();
		expect(screen.getByText(atDownload)).toBeTruthy();
	});

	it("says nothing once the second row has a field", async () => {
		api.config.mockResolvedValue({
			wallet_pass_enabled: "true",
			wallet_secondary_fields: JSON.stringify([{ key: "a", label: "Role", value: "Owner" }]),
		});
		api.preview.mockResolvedValue({ profile, showName: true, showEmail: true });
		renderPage();
		await screen.findByText(/the name on your account/);
		expect(screen.queryByText(atRow)).toBeNull();
		expect(screen.queryByText(atDownload)).toBeNull();
	});

	it("can't be turned on before signing is ready, and says why", async () => {
		api.config.mockResolvedValue({ wallet_pass_enabled: "false" });
		api.signing.mockResolvedValue(notReady);
		renderPage();
		expect(await screen.findByText("Not set up")).toBeTruthy();
		const toggle = await downloads();
		expect(toggle).toHaveAttribute("aria-disabled", "true");
		expect(toggle).toHaveAccessibleDescription(/first add the signing keys below/);
	});

	it("can always be turned off, also when the check fails, and recovers on retry", async () => {
		client.setQueryData(["wallet", "signing"], ready);
		api.signing.mockRejectedValueOnce(new Error("Network unavailable"));
		renderPage();
		expect(await screen.findByText("Unavailable")).toBeTruthy();
		expect(screen.getByRole("alert").textContent).toContain("Couldn't check your signing keys");
		expect(screen.queryByRole("link", { name: "Download pass" })).toBeNull();
		expect(await downloads()).not.toHaveAttribute("aria-disabled", "true");

		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Ready")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Download pass" })).toBeTruthy();
		api.config.mockResolvedValue({ wallet_pass_enabled: "false" });
		fireEvent.click(await downloads());
		await waitFor(() =>
			expect(api.update).toHaveBeenCalledWith({ enabled: false }, expect.anything()),
		);
		await waitFor(async () => expect(await downloads()).toHaveAttribute("aria-checked", "false"));
	});

	it("sits outside the form and never makes the page unsaved", async () => {
		renderPage();
		const toggle = await downloads();
		expect(toggle.closest("form")).toBeNull();
		api.config.mockResolvedValue({ wallet_pass_enabled: "false" });
		fireEvent.click(toggle);
		expect(toggle).toHaveAttribute("aria-checked", "false");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(screen.queryByText("Unsaved changes")).toBeNull();
	});

	it.each([
		["true", "Couldn't turn downloads off. Try again."],
		["false", "Couldn't turn downloads on. Try again."],
	])("goes back when the change fails (was on: %s)", async (was, message) => {
		api.config.mockResolvedValue({ wallet_pass_enabled: was });
		api.update.mockRejectedValue(new Error("offline"));
		renderPage();
		const toggle = await downloads();
		await waitFor(() => expect(toggle).not.toHaveAttribute("aria-disabled", "true"));
		fireEvent.click(toggle);
		await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message, expect.anything()));
		expect(toggle).toHaveAttribute("aria-checked", was);
	});
});

describe("Allow downloads, pressed again or refused", () => {
	/** A server that keeps the choice. `fail` says whether a write arrives before its answer is lost. */
	const serve = (start: boolean, ...fail: Array<"lost" | "refused" | null>) => {
		const server = { stored: start };
		const answers: Array<() => void> = [];
		api.config.mockImplementation(async () => ({ wallet_pass_enabled: String(server.stored) }));
		api.update.mockImplementation(
			({ enabled }: { enabled: boolean }) =>
				new Promise((resolve, reject) => {
					const how = fail.shift() ?? null;
					answers.push(() => {
						if (how !== "refused") server.stored = enabled;
						if (how) reject(new TypeError("Failed to fetch"));
						else resolve({ success: true });
					});
				}),
		);
		return {
			server,
			answer: async (index: number) => {
				await waitFor(() => expect(answers.length).toBeGreaterThan(index));
				await act(async () => answers[index]?.());
			},
		};
	};
	const isOn = async () => (await downloads()).getAttribute("aria-checked");

	it.each(["lost", "refused"] as const)(
		"sends the newer choice when the first request ends without an answer (%s)",
		async (how) => {
			const { server, answer } = serve(false, how);
			renderPage();
			const toggle = await downloads();
			fireEvent.click(toggle);
			fireEvent.click(toggle);
			await answer(0);
			await answer(1);
			expect(api.update.mock.calls.map(([input]) => input)).toEqual([
				{ enabled: true },
				{ enabled: false },
			]);
			await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
			expect(toast.success.mock.calls[0]?.[0]).toBe("Downloads are off");
			expect(toast.error).not.toHaveBeenCalled();
			expect(server.stored).toBe(false);
			await waitFor(async () => expect(await isOn()).toBe("false"));
		},
	);

	it("says what could not be done when the newer choice fails too, and shows what is stored", async () => {
		const { answer } = serve(false, "lost", "refused");
		renderPage();
		const toggle = await downloads();
		fireEvent.click(toggle);
		fireEvent.click(toggle);
		await answer(0);
		await answer(1);
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
		expect(toast.error.mock.calls[0]?.[0]).toBe("Couldn't turn downloads off. Try again.");
		expect(toast.success).not.toHaveBeenCalled();
		await waitFor(async () => expect(await isOn()).toBe("true"));
	});

	it("reads what is stored before it says that a single change failed", async () => {
		const { answer } = serve(false, "lost");
		renderPage();
		fireEvent.click(await downloads());
		await answer(0);
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(toast.success.mock.calls[0]?.[0]).toBe("Downloads are on");
		expect(toast.error).not.toHaveBeenCalled();
		expect(await isOn()).toBe("true");
	});

	it("says it doesn't know when that can't be read, and only asks again on Try again", async () => {
		const { answer } = serve(false, "lost");
		renderPage();
		fireEvent.click(await downloads());
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		api.config.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await answer(0);
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
		const [text, options] = toast.error.mock.calls[0] ?? [];
		expect(text).toBe("Couldn't check whether downloads are on.");
		const { action } = options as { action: { onClick: () => void } };
		await act(async () => action.onClick());
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(toast.success.mock.calls[0]?.[0]).toBe("Downloads are on");
		expect(api.update).toHaveBeenCalledTimes(1);
		expect(await isOn()).toBe("true");
	});

	it("lets the pressed toast leave before one with the same id takes its place", async () => {
		const { answer } = serve(false, "lost");
		renderPage();
		fireEvent.click(await downloads());
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		api.config.mockRejectedValue(new TypeError("Failed to fetch"));
		await answer(0);
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
		const [, options] = toast.error.mock.calls[0] ?? [];
		const { action } = options as { action: { onClick: () => void } };
		const reads = api.config.mock.calls.length;
		let saidAt = 0;
		toast.error.mockImplementationOnce(() => {
			saidAt = performance.now();
		});
		const pressedAt = performance.now();
		await act(async () => action.onClick());
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
		expect(api.config.mock.calls.length).toBeGreaterThan(reads);
		// Sonner takes 200ms and two animation frames (33ms each on a slow screen) to remove a
		// pressed toast, and everything with its id.
		expect(saidAt - pressedAt).toBeGreaterThan(300);
		expect(toast.error.mock.calls[1]?.[0]).toBe("Couldn't check whether downloads are on.");
	});

	/** Holds the next read of the design; the ones after it answer at once. */
	const slowConfig = () => {
		let finish!: (answer: object) => void;
		api.config.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		return (answer: object) => act(async () => finish(answer));
	};

	it("doesn't take a read that began before the press for what is stored", async () => {
		const { server, answer } = serve(true, null, "lost");
		renderPage();
		const toggle = await downloads();
		const refresh = slowConfig();
		fireEvent.click(toggle);
		await answer(0);
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		// The refresh after "off" is still running when downloads are turned on again.
		await waitFor(() => expect(api.config).toHaveBeenCalledTimes(2));
		fireEvent.click(toggle);
		await answer(1);
		await refresh({ wallet_pass_enabled: "false" });
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
		expect(toast.success.mock.calls[1]?.[0]).toBe("Downloads are on");
		expect(toast.error).not.toHaveBeenCalled();
		expect(server.stored).toBe(true);
		expect(await isOn()).toBe("true");
	});

	it("still finds out what is stored when a design save reads at the same time", async () => {
		const { server, answer } = serve(false, "lost");
		renderPage();
		fireEvent.click(await downloads());
		type("Organization", "New name");
		const read = slowConfig();
		await answer(0);
		await waitFor(() => expect(api.config).toHaveBeenCalledTimes(2));
		await press("Save changes");
		await read({ wallet_pass_enabled: "true" });
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(toast.success.mock.calls[0]?.[0]).toBe("Downloads are on");
		expect(toast.error).not.toHaveBeenCalled();
		expect(server.stored).toBe(true);
		await answer(1);
		await waitFor(() => expect(toast.success.mock.lastCall?.[0]).toBe("Changes saved"));
	});

	it("ends with the last choice when it is pressed again during the request", async () => {
		const answers: Array<() => void> = [];
		api.update.mockImplementation(
			() => new Promise((resolve) => answers.push(() => resolve({ success: true }))),
		);
		renderPage();
		const toggle = await downloads();
		fireEvent.click(toggle);
		fireEvent.click(toggle);
		expect(toggle).toHaveAttribute("aria-checked", "true");
		await waitFor(() => expect(answers).toHaveLength(1));
		await act(async () => answers[0]?.());
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
		await act(async () => answers[1]?.());
		expect(api.update.mock.calls.map(([input]) => input)).toEqual([
			{ enabled: false },
			{ enabled: true },
		]);
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(toast.success.mock.calls[0]?.[0]).toBe("Downloads are on");
	});

	it("sends one choice at a time, also after leaving the page and coming back", async () => {
		const { answer } = serve(true);
		const { unmount } = renderPage();
		fireEvent.click(await downloads());
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		unmount();
		renderPage();
		const toggle = await downloads();
		fireEvent.click(toggle);
		fireEvent.click(toggle);
		// Long enough for a request that doesn't wait to go out.
		await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
		expect(api.update).toHaveBeenCalledTimes(1);
		await answer(0);
		await answer(1);
		await waitFor(() => expect(api.update.mock.lastCall?.[0]).toEqual({ enabled: true }));
		await answer(2);
		await waitFor(() => expect(toast.success.mock.lastCall?.[0]).toBe("Downloads are on"));
	});

	/** Long enough for a request that should not go out, or an answer nobody should see. */
	const settle = (ms = 50) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

	it.each([null, "lost"] as const)(
		"drops a choice that waited from before leaving once it is pressed again (first answer: %s)",
		async (how) => {
			const { server, answer } = serve(true, how);
			const { unmount } = renderPage();
			const old = await downloads();
			fireEvent.click(old);
			fireEvent.click(old);
			await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
			unmount();
			renderPage();
			fireEvent.click(await downloads());
			await answer(0);
			await answer(1);
			await settle();
			expect(api.update.mock.calls.map(([input]) => input)).toEqual([
				{ enabled: false },
				{ enabled: false },
			]);
			expect(server.stored).toBe(false);
			expect(toast.success.mock.calls.map(([text]) => text)).toEqual(["Downloads are off"]);
			expect(toast.error).not.toHaveBeenCalled();
			expect(await isOn()).toBe("false");
		},
	);

	it("still sends the choice that waited when nobody presses again after leaving", async () => {
		const { server, answer } = serve(true);
		const { unmount } = renderPage();
		const toggle = await downloads();
		fireEvent.click(toggle);
		fireEvent.click(toggle);
		unmount();
		await answer(0);
		await answer(1);
		expect(api.update.mock.lastCall?.[0]).toEqual({ enabled: true });
		expect(server.stored).toBe(true);
	});

	it("says nothing from a Try again of before leaving once the switch is pressed again", async () => {
		const { answer } = serve(false, "lost");
		const { unmount } = renderPage();
		fireEvent.click(await downloads());
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		api.config.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await answer(0);
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
		const [, options] = toast.error.mock.calls[0] ?? [];
		const { action } = options as { action: { onClick: () => void } };
		unmount();
		renderPage();
		const toggle = await downloads();
		await waitFor(() => expect(toggle).toHaveAttribute("aria-checked", "true"));
		await act(async () => action.onClick());
		fireEvent.click(toggle);
		await settle(500);
		expect(toast.success).not.toHaveBeenCalled();
		await answer(1);
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(toast.success.mock.calls[0]?.[0]).toBe("Downloads are off");
	});

	it("goes back and says so when the person is signed out", async () => {
		api.update.mockRejectedValue({ message: "UNAUTHORIZED", data: { httpStatus: 401 } });
		renderPage();
		const toggle = await downloads();
		fireEvent.click(toggle);
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith("You're signed out.", expect.anything()),
		);
		expect(toggle).toHaveAttribute("aria-checked", "true");
	});
});

describe("Download pass", () => {
	const answers = vi.fn();
	const blobUrl = vi.fn(() => "blob:pass");
	const names: string[] = [];
	beforeEach(() => {
		names.length = 0;
		answers.mockReset();
		vi.stubGlobal("fetch", answers);
		// jsdom has neither, and opens no address.
		vi.stubGlobal(
			"URL",
			Object.assign(class extends URL {}, { createObjectURL: blobUrl, revokeObjectURL: vi.fn() }),
		);
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
			this: HTMLAnchorElement,
		) {
			names.push(this.download);
		});
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});
	const refuse = (status: number, body = "", type = "text/plain;charset=UTF-8") =>
		new Response(body, { status, headers: { "Content-Type": type } });
	const ADDRESS = "The site address is wrong. Check CORS_ORIGIN on the server.";
	const link = () => screen.findByRole("link", { name: "Download pass" });

	it.each([
		["a wrong site address", refuse(503, ADDRESS), ADDRESS],
		["a 503 of the bridge", refuse(503, "{}", "application/json"), "Try again."],
		["a full limit", refuse(429, "Too many requests"), "Wait a minute and try again."],
		["a server error", refuse(500, "stack"), "Try again."],
		["no connection", new TypeError("Failed to fetch"), "Check your connection and try again."],
		["the end of the session", refuse(401), "You're signed out."],
	])("says why the pass could not be downloaded (%s)", async (_, answer, why) => {
		if (answer instanceof Error) answers.mockRejectedValue(answer);
		else answers.mockResolvedValue(answer);
		renderPage();
		// False: the browser doesn't follow the link as well.
		expect(fireEvent.click(await link())).toBe(false);
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith(
				`Couldn't download the pass. ${why}`,
				expect.anything(),
			),
		);
		expect(blobUrl).not.toHaveBeenCalled();
		await waitFor(() => expect(reportSignedOut).toHaveBeenCalledTimes(why.includes("out") ? 1 : 0));
	});

	it("gives up a download that gets no answer, and sends the next press", async () => {
		const limit = new AbortController();
		const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
		answers.mockImplementationOnce(
			(_: string, { signal }: RequestInit) =>
				new Promise((_resolve, reject) => {
					signal?.addEventListener("abort", () => reject(signal.reason));
				}),
		);
		answers.mockResolvedValue(refuse(429));
		renderPage();
		const pass = await link();
		fireEvent.click(pass);
		expect(timeout).toHaveBeenCalledWith(SAVE_TIMEOUT_MS);
		limit.abort();
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith(
				"Couldn't download the pass. Check your connection and try again.",
				expect.anything(),
			),
		);
		fireEvent.click(pass);
		expect(answers).toHaveBeenCalledTimes(2);
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
	});

	it("lets the last refusal leave before a quick second one takes its place", async () => {
		answers.mockImplementation(async () => refuse(429));
		renderPage();
		const pass = await link();
		fireEvent.click(pass);
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
		let saidAt = 0;
		toast.error.mockImplementationOnce(() => {
			saidAt = performance.now();
		});
		const pressedAt = performance.now();
		fireEvent.click(pass);
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
		expect(answers).toHaveBeenCalledTimes(2);
		// As for the switch: Sonner is still removing the dismissed toast, and everything with its id.
		expect(saidAt - pressedAt).toBeGreaterThan(300);
	});

	it("reads the settings again when downloads were turned off elsewhere, and goes to the switch", async () => {
		answers.mockResolvedValue(refuse(404));
		renderPage();
		(await link()).focus();
		api.config.mockResolvedValue({ wallet_pass_enabled: "false" });
		fireEvent.click(await link());
		await waitFor(() => expect(screen.queryByRole("link", { name: "Download pass" })).toBeNull());
		expect(await downloads()).toHaveFocus();
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith(
				"Couldn't download the pass. Turn on Allow downloads, then try again.",
				expect.anything(),
			),
		);
	});

	it("saves the file under the server's name, once for two presses, and says nothing", async () => {
		answers.mockImplementation(async () => {
			return new Response("pass", {
				headers: { "Content-Disposition": 'attachment; filename="ada.pkpass"' },
			});
		});
		renderPage();
		const pass = await link();
		fireEvent.click(pass);
		fireEvent.click(pass);
		await waitFor(() => expect(names).toEqual(["ada.pkpass"]));
		expect(answers).toHaveBeenCalledTimes(1);
		expect(blobUrl).toHaveBeenCalledTimes(1);
		expect(saveFile).toHaveBeenCalledWith(expect.anything(), "ada.pkpass");
		expect(toast.error).not.toHaveBeenCalled();
		// It can be pressed again.
		fireEvent.click(pass);
		await waitFor(() => expect(names).toHaveLength(2));
	});

	it("leaves a press with a modifier key to the browser", async () => {
		renderPage();
		expect(fireEvent.click(await link(), { metaKey: true })).toBe(true);
		expect(answers).not.toHaveBeenCalled();
	});
});

describe("First visit", () => {
	const cards = () =>
		screen
			.getAllByRole("heading", { level: 2 })
			.map((heading) => heading.textContent)
			.filter((text) => text === "Pass design" || text === "Signing keys");
	const keysFirst = ["Signing keys", "Pass design"];

	it("says what the pass is for, what Apple needs and where to start", async () => {
		api.signing.mockResolvedValue(notReady);
		renderPage();
		expect(await screen.findByRole("heading", { level: 3, name: "Set it up once" })).toBeTruthy();
		// The guide has seven steps, of which the signing keys are step 5.
		expect(
			screen.getByText(
				"You need a paid Apple Developer Program membership and a Mac. The first five steps of the guide get you the signing files. You do them once, and again when the certificate expires.",
			),
		).toBeTruthy();
		expect(
			screen.getByText(
				"Start with step 1, a pass type ID. Step 5 brings you back to Signing keys below.",
			),
		).toBeTruthy();
		expect(screen.getByRole("link", { name: /^Open the setup guide/ })).toHaveAttribute(
			"href",
			"https://mrdemonwolf.github.io/linkden/docs/guide/apple-wallet#setup-guide",
		);
		expect(screen.getByText(line("4 of 5 signing items are ready."))).toBeTruthy();
		expect(screen.getByText("4 of 5")).toHaveClass("font-medium", "text-foreground");
		expect(screen.getByRole("link", { name: "contact card" })).toHaveAttribute(
			"href",
			"/admin/design/branding",
		);
	});

	it("leaves the setup help out when signing is ready at the start", async () => {
		renderPage();
		await downloads();
		expect(screen.getByText(/^A card for Apple Wallet with your contact details/)).toBeTruthy();
		expect(screen.queryByText("Set it up once")).toBeNull();
		expect(screen.queryByText(/signing items are ready/)).toBeNull();
	});

	it("puts the signing keys first while setup is incomplete, also when the check fails", async () => {
		api.signing.mockResolvedValue(notReady);
		renderPage();
		await downloads();
		expect(cards()).toEqual(keysFirst);
		cleanup();
		client.clear();
		api.signing.mockRejectedValue(new Error("offline"));
		renderPage();
		await downloads();
		expect(cards()).toEqual(keysFirst);
		expect(screen.queryByText(/signing items are ready/)).toBeNull();
	});

	it("keeps that order after the keys are saved and the check says ready", async () => {
		api.config.mockResolvedValue({ wallet_pass_enabled: "false" });
		api.signing.mockResolvedValueOnce(notReady);
		renderPage();
		await downloads();
		type("Team ID", "NEWTEAM123");
		await press("Save changes");
		expect(
			await screen.findByText(
				line("All 5 signing items are ready. Turn on Allow downloads to get your pass."),
			),
		).toBeTruthy();
		expect(screen.getByText("Ready")).toBeTruthy();
		expect(cards()).toEqual(keysFirst);
	});

	it("puts the design first when signing is ready at the start", async () => {
		renderPage();
		await downloads();
		expect(cards()).toEqual(["Pass design", "Signing keys"]);
	});
});

describe("One save", () => {
	const edit = async () => {
		await screen.findByLabelText("Team ID");
		type("Signing certificate", CERT_PEM);
		type("Organization", "Studio");
	};
	/** `fireEvent.change` gives a text field one line, so the breaks are gone. */
	const oneLine = CERT_PEM.replaceAll("\n", "");

	it("shows one save bar for the pass and the keys", async () => {
		renderPage();
		await edit();
		expect(screen.getAllByRole("button", { name: "Save changes" })).toHaveLength(1);
		expect(screen.getAllByRole("button", { name: "Discard" })).toHaveLength(1);
	});

	it("sends the keys first, then the design, and says it once", async () => {
		const order: string[] = [];
		api.updateKeys.mockImplementation(async () => order.push("keys"));
		api.update.mockImplementation(async () => order.push("design"));
		renderPage();
		await edit();
		await press("Save changes");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(order).toEqual(["keys", "design"]);
		expect(api.updateKeys.mock.calls[0]?.[0]).toEqual({ signerCert: oneLine });
		expect(api.update.mock.calls[0]?.[0]).toEqual({ organizationName: "Studio" });
		expect(toast.success).toHaveBeenCalledTimes(1);
		expect(toast.success.mock.calls[0]?.[0]).toBe("Changes saved");
	});

	it("checks both halves before the first request, and opens the tab of the design's error", async () => {
		renderPage();
		await edit();
		type("Background color", "teal");
		await press("Save changes");
		expect(screen.getByRole("tab", { name: "Background" })).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await waitFor(() =>
			expect(document.activeElement).toBe(screen.getByLabelText("Background color")),
		);
		expect(api.updateKeys).not.toHaveBeenCalled();
		expect(api.update).not.toHaveBeenCalled();
		expect(screen.getByRole("button", { name: "1 field needs fixing" })).toBeTruthy();
	});

	it.each([
		["the design comes first", ready, "Text color"],
		["the keys come first", notReady, "Signing certificate"],
	])(
		"focuses the first error on the page when both halves have one (%s)",
		async (_, status, first) => {
			api.signing.mockResolvedValue(status);
			renderPage();
			await screen.findByLabelText("Team ID");
			type("Signing certificate", "not a certificate");
			type("Text color", "teal");
			await press("Save changes");
			await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(first)));
			expect(screen.getByRole("button", { name: "2 fields need fixing" })).toBeTruthy();
		},
	);

	it("reads out a refused key file while a design error is open, and again the second time", async () => {
		renderPage();
		await screen.findByLabelText("Team ID");
		type("Text color", "teal");
		fireEvent.blur(screen.getByLabelText("Text color"));
		const status = () =>
			screen
				.getAllByRole("status")
				.map((line) => line.textContent)
				.join("|");
		await waitFor(() => expect(status()).toContain("Text color: Enter a color code"));

		const said: boolean[] = [];
		const text = "Signing key: That file is empty. Choose another one.";
		const observer = new MutationObserver(() => {
			const isSaid = status().includes(text);
			if (said.at(-1) !== isSaid) said.push(isSaid);
		});
		observer.observe(document.body, { childList: true, characterData: true, subtree: true });
		for (let i = 0; i < 2; i++) {
			await act(async () => {
				fireEvent.change(screen.getByLabelText("Signing key file"), {
					target: { files: [new File([""], "key.pem")] },
				});
			});
			await waitFor(() => expect(status()).toContain(text));
		}
		observer.disconnect();
		expect(said.filter(Boolean)).toHaveLength(2);
	});

	it("puts the same refusal in again as a new element, also after a newer design error", async () => {
		renderPage();
		const input = await screen.findByLabelText("Signing key");
		type("Description", "A card");
		const text = "Signing key: This isn't an RSA private key in PEM format.";
		const paste = () => fireEvent.paste(input, { clipboardData: { getData: () => "no key" } });
		const region = () =>
			screen.getAllByRole("status").find((line) => line.textContent?.startsWith(text));
		paste();
		const first = region();
		const words = first?.firstElementChild;
		expect(words).toBeTruthy();
		paste();
		expect(region()).toBe(first);
		expect(region()?.firstElementChild).not.toBe(words);
		const second = region()?.firstElementChild;
		type("Description", "No event");
		expect(region()?.firstElementChild).toBe(second);

		type("Text color", "teal");
		fireEvent.blur(screen.getByLabelText("Text color"));
		await waitFor(() => expect(first?.textContent).toMatch(/^Text color: /));
		paste();
		expect(region()).toBe(first);
	});

	it("says the keys are saved when the design fails, and then sends only the design", async () => {
		api.update.mockRejectedValueOnce({ message: "boom", data: { httpStatus: 500 } });
		const { container } = renderPage();
		await edit();
		api.keys.mockResolvedValue({ ...savedKeys, hasSignerCert: true });
		await press("Save changes");
		const text = "Signing keys saved. Couldn't save the pass design. The server had a problem.";
		await waitFor(() => expect(screen.getAllByText(text).length).toBeGreaterThan(0));
		expect(toast.success).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Signing certificate")).toHaveValue(SECRET_MASK);
		const values = [...container.querySelectorAll("input")].map((input) => input.value);
		expect(values.join() + container.innerHTML).not.toContain("BEGIN CERTIFICATE");

		await press("Try again");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(api.updateKeys).toHaveBeenCalledTimes(1);
		expect(api.update).toHaveBeenCalledTimes(2);
	});

	it("sends nothing more when the keys fail", async () => {
		api.updateKeys.mockRejectedValueOnce({ message: "boom", data: { httpStatus: 500 } });
		renderPage();
		await edit();
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		expect(api.update).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Signing certificate")).toHaveValue(SECRET_MASK);
		await press("Try again");
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		expect(api.updateKeys).toHaveBeenCalledTimes(2);
	});

	it("says so when a field edited here also changed elsewhere, but never for the keys", async () => {
		renderPage();
		await edit();
		api.keys.mockResolvedValue({ ...savedKeys, teamId: "THEIRS1234" });
		await act(() => client.invalidateQueries({ queryKey: ["wallet", "keys"] }));
		await waitFor(() => expect(screen.getByLabelText("Team ID")).toHaveValue("THEIRS1234"));
		expect(screen.queryByText(/Also changed in another tab/)).toBeNull();
		api.config.mockResolvedValue({ wallet_organization_name: "Theirs" });
		await act(() => client.invalidateQueries({ queryKey: ["wallet", "config"] }));
		await waitFor(() =>
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
		);
	});

	it.each([
		["another valid name", "Stu"],
		["one that is too long", "S".repeat(101)],
	])("sends the design as it was at the press, and keeps %s typed meanwhile", async (_, typed) => {
		let finishKeys!: () => void;
		api.updateKeys.mockImplementation(
			() =>
				new Promise((resolve) => {
					finishKeys = () => resolve({ success: true });
				}),
		);
		renderPage();
		await edit();
		await press("Save changes");
		type("Organization", typed);
		await act(async () => finishKeys());
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		expect(api.update.mock.calls[0]?.[0]).toEqual({ organizationName: "Studio" });
		expect(screen.getByLabelText("Organization")).toHaveValue(typed);
		expect(screen.getAllByText("Unsaved changes").length).toBeGreaterThan(0);
	});

	it("stops for a change from elsewhere that came in while the keys were being sent", async () => {
		let finishKeys!: () => void;
		api.updateKeys.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishKeys = () => resolve({ success: true });
				}),
		);
		renderPage();
		await edit();
		await press("Save changes");
		api.config.mockResolvedValue({ wallet_organization_name: "Theirs" });
		await act(async () => {
			await client.invalidateQueries({ queryKey: ["wallet", "config"] });
			// The query tells the page a moment later.
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		// The bar says "Saving…", so nobody has read it yet.
		expect(screen.queryByText(/Also changed in another tab/)).toBeNull();
		await act(async () => finishKeys());
		await waitFor(() =>
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
		);
		expect(api.update).not.toHaveBeenCalled();
		await press("Save changes");
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
	});

	it("asks about a second field that changed elsewhere under a failure, also when the first was seen", async () => {
		renderPage();
		await edit();
		type("Description", "My words");
		api.config.mockResolvedValue({ wallet_organization_name: "Theirs" });
		await act(() => client.invalidateQueries({ queryKey: ["wallet", "config"] }));
		await waitFor(() =>
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
		);
		api.updateKeys.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		api.config.mockResolvedValue({
			wallet_organization_name: "Theirs",
			wallet_pass_description: "Their words",
		});
		await act(async () => {
			await client.invalidateQueries({ queryKey: ["wallet", "config"] });
			await new Promise((resolve) => setTimeout(resolve, 0));
		});
		await press("Try again");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(toast.success.mock.calls[0]?.[0]).toBe("Signing keys saved");
		expect(api.update).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Description")).toHaveValue("My words");

		await press("Save changes");
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		expect(api.update.mock.calls[0]?.[0]).toEqual({
			organizationName: "Studio",
			passDescription: "My words",
		});
	});

	it("asks when a place that Save holds changed elsewhere, also with the old value typed back", async () => {
		const places = (latitude: number) => ({
			wallet_locations: JSON.stringify([{ latitude, longitude: 20, relevantText: "" }]),
		});
		let finishKeys!: () => void;
		api.updateKeys.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishKeys = () => resolve({ success: true });
				}),
		);
		api.config.mockResolvedValue(places(10));
		renderPage();
		await screen.findByLabelText("Team ID");
		type("Latitude", "11");
		type("Team ID", "NEWTEAM123");
		await press("Save changes");
		type("Latitude", "10");
		api.config.mockResolvedValue(places(12));
		await act(async () => finishKeys());
		await waitFor(() =>
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
		);
		expect(api.update).not.toHaveBeenCalled();
		expect(screen.getByLabelText("Latitude")).toHaveValue("10");
		expect(toast.success.mock.calls[0]?.[0]).toBe("Signing keys saved");

		await press("Save changes");
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		expect(api.update.mock.calls[0]?.[0]).toEqual({
			locations: [{ latitude: 10, longitude: 20, relevantText: "" }],
		});
	});

	/** Holds the next answer of the signing check. */
	const slowCheck = () => {
		let finish!: (answer: object) => void;
		api.signing.mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		return (answer: object) => act(async () => finish(answer));
	};
	const list = () => screen.getByRole("list", { name: "What signing needs" });

	it("shows nothing of an older check as current after a key is removed", async () => {
		renderPage();
		expect(await screen.findByRole("link", { name: "Download pass" })).toBeTruthy();
		const answer = slowCheck();
		fireEvent.click(screen.getByRole("button", { name: "Remove Signing key" }));
		await press("Save changes");
		await waitFor(() => expect(api.signing).toHaveBeenCalledTimes(2));
		expect(screen.getByText("Checking setup")).toBeTruthy();
		expect(screen.queryByText("Ready")).toBeNull();
		expect(screen.queryByText(/^LinkDen can sign the pass/)).toBeNull();
		expect(screen.queryByRole("link", { name: "Download pass" })).toBeNull();
		expect(within(list()).getAllByText("Checking…")).toHaveLength(5);
		expect(screen.getByText("Checking signing keys…")).toBeTruthy();
		expect(await downloads()).not.toHaveAttribute("aria-disabled", "true");
		expect(await downloads()).toHaveAccessibleDescription(/Checking your signing keys…/);
		expect(screen.getByLabelText("Team ID")).not.toBeDisabled();
		await answer(notReady);
		expect(await screen.findByText("Not set up")).toBeTruthy();
		expect(within(list()).getAllByText("Missing")).toHaveLength(1);
		// How it ended is read out once.
		expect(
			screen.getByText("4 of 5 signing items are ready.").closest('[role="status"]'),
		).toBeTruthy();
	});

	it("drops an old problem and its count while the new key is checked", async () => {
		api.signing.mockResolvedValueOnce({
			...ready,
			signerKey: false,
			problem: { signerKey: "otherCertificate" },
		});
		renderPage();
		expect(await screen.findAllByText(/It doesn't belong to the signing certificate/)).toHaveLength(
			2,
		);
		expect(screen.getByText(line("4 of 5 signing items are ready."))).toBeTruthy();
		const answer = slowCheck();
		type("Signing certificate", CERT_PEM);
		await press("Save changes");
		await waitFor(() => expect(api.signing).toHaveBeenCalledTimes(2));
		expect(screen.queryByText(/It doesn't belong to the signing certificate/)).toBeNull();
		expect(screen.queryByText(/signing items are ready/)).toBeNull();
		await answer(ready);
		expect(await screen.findByText("Ready")).toBeTruthy();
	});

	it("checks again after a failed save of the keys, which may have arrived", async () => {
		renderPage();
		await screen.findByRole("link", { name: "Download pass" });
		const answer = slowCheck();
		api.updateKeys.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		fireEvent.click(screen.getByRole("button", { name: "Remove Signing key" }));
		await press("Save changes");
		await waitFor(() => expect(api.signing).toHaveBeenCalledTimes(2));
		expect(screen.queryByRole("link", { name: "Download pass" })).toBeNull();
		await answer(notReady);
		expect(await screen.findByText("Not set up")).toBeTruthy();
	});

	it("shows nothing of the older check after leaving the page and coming back", async () => {
		renderPage();
		await screen.findByRole("link", { name: "Download pass" });
		const answer = slowCheck();
		fireEvent.click(screen.getByRole("button", { name: "Remove Signing key" }));
		await press("Save changes");
		await waitFor(() => expect(api.signing).toHaveBeenCalledTimes(2));
		cleanup();
		renderPage();
		expect(await screen.findByText("Loading your Wallet pass…")).toBeTruthy();
		expect(screen.queryByText("Ready")).toBeNull();
		expect(screen.queryByRole("link", { name: "Download pass" })).toBeNull();
		await answer(notReady);
		expect(await screen.findByText("Not set up")).toBeTruthy();
	});

	it("shows nothing of it either while the keys are still being read again", async () => {
		renderPage();
		await screen.findByRole("link", { name: "Download pass" });
		const answer = slowCheck();
		let finishKeys!: () => void;
		api.keys.mockImplementation(
			() =>
				new Promise((resolve) => {
					finishKeys = () => resolve({ ...savedKeys, hasSignerKey: false });
				}),
		);
		fireEvent.click(screen.getByRole("button", { name: "Remove Signing key" }));
		await press("Save changes");
		await waitFor(() => expect(api.keys).toHaveBeenCalledTimes(2));
		cleanup();
		renderPage();
		expect(await screen.findByText("Loading your Wallet pass…")).toBeTruthy();
		expect(screen.queryByText("Ready")).toBeNull();
		expect(screen.queryByRole("link", { name: "Download pass" })).toBeNull();
		await act(async () => finishKeys());
		await answer(notReady);
		expect(await screen.findByText("Not set up")).toBeTruthy();
	});

	it("drops the answer of a check that began before the save", async () => {
		api.signing.mockRejectedValueOnce(new Error("offline"));
		renderPage();
		expect(await screen.findByText("Unavailable")).toBeTruthy();
		const oldAnswer = slowCheck();
		await press("Try again");
		await waitFor(() => expect(api.signing).toHaveBeenCalledTimes(2));
		slowCheck();
		type("Signing certificate", CERT_PEM);
		await press("Save changes");
		await waitFor(() => expect(api.signing).toHaveBeenCalledTimes(3));
		await oldAnswer(ready);
		expect(screen.getByText("Checking setup")).toBeTruthy();
		expect(screen.queryByText("Ready")).toBeNull();
	});

	it.each([
		["a second field", { wallet_pass_description: "Their words" }, "Theirs"],
		["the same field again", {}, "Theirs again"],
	])(
		"stops for %s that changed elsewhere while the keys were being sent, also after a warning",
		async (_, more, organization) => {
			let finishKeys!: () => void;
			api.updateKeys.mockImplementationOnce(
				() =>
					new Promise((resolve) => {
						finishKeys = () => resolve({ success: true });
					}),
			);
			renderPage();
			await screen.findByLabelText("Team ID");
			type("Organization", "Mine");
			type("Description", "My words");
			type("Team ID", "NEWTEAM123");
			api.config.mockResolvedValue({ wallet_organization_name: "Theirs" });
			await act(() => client.invalidateQueries({ queryKey: ["wallet", "config"] }));
			await waitFor(() =>
				expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
			);

			await press("Save changes");
			api.config.mockResolvedValue({ wallet_organization_name: organization, ...more });
			await act(async () => finishKeys());
			await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
			expect(toast.success.mock.calls[0]?.[0]).toBe("Signing keys saved");
			expect(api.update).not.toHaveBeenCalled();
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0);

			await press("Save changes");
			await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
			expect(api.update.mock.calls[0]?.[0]).toEqual({
				organizationName: "Mine",
				passDescription: "My words",
			});
		},
	);

	it("doesn't stop at its own earlier save whose answer was lost, after a warning", async () => {
		renderPage();
		await screen.findByLabelText("Team ID");
		type("Organization", "Mine");
		api.config.mockResolvedValue({ wallet_organization_name: "Theirs" });
		await act(() => client.invalidateQueries({ queryKey: ["wallet", "config"] }));
		await waitFor(() =>
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
		);
		api.update.mockRejectedValueOnce(new Error("offline"));
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		// It had arrived.
		api.config.mockResolvedValue({ wallet_organization_name: "Mine" });
		type("Organization", "Mine too");
		await press("Try again");
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
		expect(api.update.mock.calls[1]?.[0]).toEqual({ organizationName: "Mine too" });
	});

	it("still sends an old value typed back after a lost answer when the keys fail in between", async () => {
		api.config.mockResolvedValue({ wallet_organization_name: "Old" });
		renderPage();
		await screen.findByLabelText("Team ID");
		type("Organization", "New");
		api.update.mockRejectedValueOnce(new Error("offline"));
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		type("Organization", "Old");
		type("Team ID", "NEWTEAM123");
		// It had arrived.
		api.config.mockResolvedValue({ wallet_organization_name: "New" });
		api.updateKeys.mockRejectedValueOnce(new Error("offline"));
		await press("Try again");
		await waitFor(() => expect(api.updateKeys).toHaveBeenCalledTimes(1));
		expect(toast.success).not.toHaveBeenCalled();
		await screen.findByRole("button", { name: "Try again" });
		await press("Try again");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(api.update).toHaveBeenCalledTimes(2);
		expect(api.update.mock.calls[1]?.[0]).toEqual({ organizationName: "Old" });
	});

	it.each([
		["a first certificate", false, "missing"],
		["one in place of a bad one", true, "settings"],
	])(
		"says that a new key can't be used only once the check has answered about it (%s)",
		async (_, hasSignerCert, before) => {
			const unusable = { ...ready, signerCert: false };
			api.keys.mockResolvedValue({ ...savedKeys, hasSignerCert });
			api.signing.mockResolvedValueOnce({ ...unusable, source: { ...source, signerCert: before } });
			renderPage();
			const input = await screen.findByLabelText("Signing certificate");
			fireEvent.paste(input, { clipboardData: { getData: () => CERT_PEM } });

			let finishKeysRead!: () => void;
			let finishCheck!: () => void;
			api.keys.mockImplementation(
				() =>
					new Promise((resolve) => {
						finishKeysRead = () => resolve({ ...savedKeys, hasSignerCert: true });
					}),
			);
			api.signing.mockImplementation(
				() =>
					new Promise((resolve) => {
						finishCheck = () => resolve(unusable);
					}),
			);
			const saved = "Saved. Paste a new key to replace it.";
			await press("Save changes");
			await waitFor(() => expect(api.keys).toHaveBeenCalledTimes(2));
			expect(input).toHaveAccessibleDescription(saved);
			await act(async () => finishKeysRead());
			await waitFor(() => expect(api.signing).toHaveBeenCalledTimes(2));
			expect(input).toHaveAccessibleDescription(saved);
			await act(async () => finishCheck());
			await waitFor(() =>
				expect(input).toHaveAccessibleDescription(
					"Saved, but it can't be used. Replace it with a .pem, .cer or .crt certificate.",
				),
			);
		},
	);

	it("doesn't call a saved key unusable when the check never saw it", async () => {
		// Saved in another tab after this check ran.
		api.keys.mockResolvedValue({ ...savedKeys, hasSignerCert: true });
		api.signing.mockResolvedValue({
			...ready,
			signerCert: false,
			source: { ...source, signerCert: "missing" },
		});
		renderPage();
		expect(await screen.findByLabelText("Signing certificate")).toHaveAccessibleDescription(
			"Saved. Paste a new key to replace it.",
		);
	});

	it("says on every further failure that the keys are saved, until the design is dropped", async () => {
		api.update.mockRejectedValue({ message: "boom", data: { httpStatus: 500 } });
		renderPage();
		await edit();
		const partly = "Signing keys saved. Couldn't save the pass design. The server had a problem.";
		await press("Save changes");
		await waitFor(() => expect(screen.getAllByText(partly).length).toBeGreaterThan(0));
		await press("Try again");
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
		await waitFor(() => expect(screen.getAllByText(partly).length).toBeGreaterThan(0));
		expect(api.updateKeys).toHaveBeenCalledTimes(1);

		await press("Discard");
		type("Organization", "Another");
		await press("Save changes");
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(3));
		await screen.findByRole("button", { name: "Try again" });
		expect(screen.queryByText(/Signing keys saved/)).toBeNull();
	});

	it("forgets that the keys were saved once nothing is left to save", async () => {
		renderPage();
		await edit();
		api.config.mockResolvedValue({ wallet_organization_name: "Theirs" });
		await press("Save changes");
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		type("Organization", "Theirs");
		await waitFor(() => expect(screen.queryByRole("button", { name: "Discard" })).toBeNull());
		type("Organization", "Another");
		api.update.mockRejectedValue(new TypeError("Failed to fetch"));
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		expect(screen.queryByText(/Signing keys saved/)).toBeNull();
	});

	it("asks about an old value that comes back in a field the failed save did not send", async () => {
		const serve = (wallet_pass_description: string) =>
			api.config.mockResolvedValue({ wallet_pass_enabled: "true", wallet_pass_description });
		serve("Old");
		renderPage();
		await downloads();
		type("Organization", "Studio");
		api.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await press("Save changes");
		await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy());
		serve("New");
		await act(() => client.invalidateQueries({ queryKey: ["wallet", "config"] }));
		await waitFor(() => expect(screen.getByLabelText("Description")).toHaveValue("New"));
		type("Description", "Mine");
		serve("Old");
		await press("Try again");
		await waitFor(() =>
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
		);
		expect(api.update).toHaveBeenCalledTimes(1);
	});

	it("asks about an old value that comes back in a field a good save did not send", async () => {
		const answer = (wallet_pass_description: string, wallet_organization_name = "") => ({
			wallet_pass_enabled: "true",
			wallet_pass_description,
			wallet_organization_name,
		});
		api.config.mockResolvedValue(answer("Old"));
		renderPage();
		await downloads();
		type("Organization", "Studio");
		let finishSave!: () => void;
		api.update.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishSave = () => resolve({ success: true });
				}),
		);
		await press("Save changes");
		await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1));
		api.config.mockResolvedValue(answer("New"));
		await act(() => client.invalidateQueries({ queryKey: ["wallet", "config"] }));
		await waitFor(() => expect(screen.getByLabelText("Description")).toHaveValue("New"));
		type("Description", "Mine");

		// The save works, and its refresh is still on the way when "Old" comes back.
		let finishRefresh!: () => void;
		api.config.mockImplementation(
			() =>
				new Promise((resolve) => {
					finishRefresh = () => resolve(answer("Old", "Studio"));
				}),
		);
		const loads = api.config.mock.calls.length;
		await act(async () => finishSave());
		await waitFor(() => expect(api.config).toHaveBeenCalledTimes(loads + 1));
		expect(screen.queryByText(/Also changed in another tab/)).toBeNull();
		await act(async () => finishRefresh());
		await waitFor(() =>
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
		);
		expect(screen.getByLabelText("Description")).toHaveValue("Mine");
	});

	/** Longer than a millisecond after what came before, and drawn. */
	const reload = async () => {
		await new Promise((resolve) => setTimeout(resolve, 5));
		await act(async () => {
			await client.invalidateQueries({ queryKey: ["wallet", "config"] });
			await new Promise((resolve) => setTimeout(resolve, 5));
		});
	};
	const failDesign = async () => {
		renderPage();
		await downloads();
		type("Organization", "Mine");
		api.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
	};

	it("lets a field put back after a failed save follow the server once a load has answered", async () => {
		await failDesign();
		type("Organization", "");
		// The same answer as before: the failed save did not arrive.
		await reload();
		api.config.mockResolvedValue({ wallet_organization_name: "Theirs" });
		await reload();
		expect(screen.getByLabelText("Organization")).toHaveValue("Theirs");
		expect(screen.queryByText(/Also changed in another tab/)).toBeNull();
	});

	it("asks about the value of a failed save when it comes later than the first load", async () => {
		await failDesign();
		await reload();
		type("Organization", "Mine too");
		// Not from this page: the load above showed that the save did not arrive.
		api.config.mockResolvedValue({ wallet_organization_name: "Mine" });
		await press("Try again");
		await waitFor(() =>
			expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0),
		);
		expect(api.update).toHaveBeenCalledTimes(1);
	});

	it("asks about it too when that load came between Discard and its Undo", async () => {
		await failDesign();
		type("Organization", "Mine too");
		await press("Discard");
		await reload();
		undo();
		api.config.mockResolvedValue({ wallet_organization_name: "Mine" });
		await reload();
		expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0);
	});

	it("reads the design when the answer of its save is lost, and says that it is saved when it is", async () => {
		renderPage();
		const link = await screen.findByRole("link", { name: "Download pass" });
		type("Organization", "Mine");
		api.update.mockImplementationOnce(async () => {
			api.config.mockResolvedValue({
				wallet_pass_enabled: "true",
				wallet_show_email: "false",
				wallet_organization_name: "Mine",
			});
			throw new TypeError("Failed to fetch");
		});
		await press("Save changes");
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(toast.success.mock.calls[0]?.[0]).toBe("Changes saved");
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
		expect(link).not.toHaveAccessibleDescription();
		expect(api.update).toHaveBeenCalledTimes(1);
	});

	it("says at the download that it doesn't know what is saved, until a load has answered", async () => {
		renderPage();
		const link = await screen.findByRole("link", { name: "Download pass" });
		type("Organization", "Mine");
		api.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		// The read before the save works; the one after it fails.
		api.config.mockReset();
		api.config
			.mockResolvedValueOnce({ wallet_pass_enabled: "true" })
			.mockRejectedValueOnce(new TypeError("Failed to fetch"))
			.mockResolvedValue({ wallet_pass_enabled: "true" });
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		expect(link).toHaveAccessibleDescription(
			"Couldn't check whether your last changes were saved. Look at the file before you send it to anyone. The file may have the email you sign in with.",
		);
		await reload();
		expect(link).toHaveAccessibleDescription(/^You have unsaved changes\. The file has your last/);
	});

	it.each(["Discard", "a new field"])(
		"still says that the file may have the sign-in email after %s, when an empty second row may be saved",
		async (next) => {
			const stored = {
				wallet_pass_enabled: "true",
				wallet_secondary_fields: JSON.stringify([{ key: "a", label: "Role", value: "Owner" }]),
			};
			api.config.mockReset().mockResolvedValue(stored);
			renderPage();
			const link = await screen.findByRole("link", { name: "Download pass" });
			await press("More actions for Role");
			await act(async () => {
				fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
			});
			// The read before the save works; the one after it fails.
			api.config
				.mockResolvedValueOnce(stored)
				.mockRejectedValueOnce(new TypeError("Failed to fetch"));
			api.update.mockRejectedValueOnce(new TypeError("Failed to fetch"));
			await press("Save changes");
			await screen.findByRole("button", { name: "Try again" });
			const mayHave = /The file may have the email you sign in with\.$/;
			expect(link).toHaveAccessibleDescription(mayHave);
			await press(next === "Discard" ? "Discard" : "Add Second row field");
			expect(link).toHaveAccessibleDescription(mayHave);
			await reload();
			expect(link).not.toHaveAccessibleDescription(/email you sign in with/);
		},
	);

	/** A removed signing key whose save and the read after it got no answer. Then the mask is put back. */
	const loseRemoval = async () => {
		renderPage();
		await downloads();
		api.updateKeys.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		api.keys.mockRejectedValue(new TypeError("Failed to fetch"));
		await press("Remove Signing key");
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		await waitFor(() => expect(api.keys).toHaveBeenCalledTimes(2));
		await press("Undo the change to Signing key");
		expect(screen.getByLabelText("Signing key")).toHaveValue(SECRET_MASK);
	};

	it("never says that a key is saved while nobody knows what is stored", async () => {
		await loseRemoval();
		await press("Try again");
		await waitFor(() => expect(api.keys).toHaveBeenCalledTimes(3));
		expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
		expect(toast.success).not.toHaveBeenCalled();

		// The removal had arrived.
		api.keys.mockResolvedValue({ ...savedKeys, hasSignerKey: false });
		await press("Try again");
		// While the save runs, the same button is called "Saving…".
		await waitFor(() =>
			expect(screen.queryByRole("button", { name: /^(Try again|Saving…)$/ })).toBeNull(),
		);
		expect(screen.getByLabelText("Signing key")).toHaveValue("");
		expect(screen.queryByText("Unsaved changes")).toBeNull();
		expect(api.updateKeys).toHaveBeenCalledTimes(1);
	});

	it("waits for what is stored when Try again comes before the first read has answered", async () => {
		renderPage();
		await downloads();
		api.updateKeys.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		const answers: Array<(keys: object) => void> = [];
		api.keys.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
		type("Team ID", "NEWTEAM123");
		await press("Remove Signing key");
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		await waitFor(() => expect(answers).toHaveLength(1));
		await press("Undo the change to Signing key");
		await press("Try again");
		await waitFor(() => expect(answers).toHaveLength(2));
		expect(toast.success).not.toHaveBeenCalled();
		// Both had arrived, so nothing is left to send.
		const arrived = { ...savedKeys, hasSignerKey: false, teamId: "NEWTEAM123" };
		await act(async () => answers[1]?.(arrived));
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
		// The refresh after it has not answered, so this is from the read before it.
		expect(screen.getByLabelText("Signing key")).toHaveValue("");
		expect(screen.queryByRole("button", { name: "Undo the change to Signing key" })).toBeNull();
		expect(api.updateKeys).toHaveBeenCalledTimes(1);
	});

	it("reads the keys before it sends another change beside a key that may be gone", async () => {
		await loseRemoval();
		type("Team ID", "NEWTEAM123");
		await press("Try again");
		await waitFor(() => expect(api.keys).toHaveBeenCalledTimes(3));
		expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
		expect(api.updateKeys).toHaveBeenCalledTimes(1);

		// The removal had not arrived.
		api.keys.mockResolvedValue(savedKeys);
		await press("Try again");
		await waitFor(() => expect(api.updateKeys).toHaveBeenCalledTimes(2));
		expect(api.updateKeys.mock.calls[1]?.[0]).toEqual({ teamId: "NEWTEAM123" });
		expect(screen.getByLabelText("Signing key")).toHaveValue(SECRET_MASK);
	});

	it.each(["design", "keys"])(
		"keeps its own late read after a lost save out of the toast for failed refreshes (%s)",
		async (half) => {
			const quiet: unknown[] = [];
			client.getQueryCache().config.onError = (_, query) => quiet.push(query.meta?.skipErrorToast);
			renderPage();
			await downloads();
			const read = half === "design" ? api.config : api.keys;
			const write = half === "design" ? api.update : api.updateKeys;
			let fail!: () => void;
			write.mockImplementationOnce(async () => {
				read.mockImplementationOnce(
					() =>
						new Promise((_, reject) => {
							fail = () => reject(new TypeError("Failed to fetch"));
						}),
				);
				throw new TypeError("Failed to fetch");
			});
			type(half === "design" ? "Organization" : "Team ID", "NEWTEAM123");
			await press("Save changes");
			await waitFor(() => expect(fail).toBeDefined());
			// Drawn again while the read runs.
			type("Description", "My words");
			await act(async () => fail());
			await waitFor(() => expect(quiet).toEqual([true]));

			// A refresh nobody here asked for still says that it failed.
			read.mockRejectedValueOnce(new TypeError("Failed to fetch"));
			await act(() =>
				client.invalidateQueries({ queryKey: ["wallet", half === "design" ? "config" : "keys"] }),
			);
			expect(quiet).toEqual([true, false]);
		},
	);

	it("doesn't read again when the server refused the save", async () => {
		renderPage();
		await downloads();
		type("Organization", "Mine");
		api.update.mockRejectedValueOnce({ message: "No.", data: { httpStatus: 400 } });
		await press("Save changes");
		await screen.findByRole("button", { name: "Try again" });
		expect(api.config).toHaveBeenCalledTimes(2);
	});

	it("says Changes saved on Try again when a load showed that the failed save arrived", async () => {
		await failDesign();
		api.config.mockResolvedValue({ wallet_organization_name: "Mine" });
		await reload();
		await press("Try again");
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(toast.success.mock.calls[0]?.[0]).toBe("Changes saved");
		expect(api.update).toHaveBeenCalledTimes(1);
	});

	it("doesn't take the downloads switch for an answer about a failed save", async () => {
		await failDesign();
		type("Organization", "Mine too");
		await new Promise((resolve) => setTimeout(resolve, 5));
		let answer!: (config: object) => void;
		api.config.mockImplementation(
			() =>
				new Promise((resolve) => {
					answer = resolve;
				}),
		);
		fireEvent.click(await downloads());
		await waitFor(() => expect(api.config).toHaveBeenCalledTimes(4));
		await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
		// It had arrived.
		await act(async () => {
			answer({ wallet_pass_enabled: "false", wallet_organization_name: "Mine" });
			await new Promise((resolve) => setTimeout(resolve, 5));
		});
		expect(screen.queryByText(/Also changed in another tab/)).toBeNull();
	});

	it("says that the keys are saved when the design stops at a change from elsewhere", async () => {
		renderPage();
		await edit();
		api.config.mockResolvedValue({ wallet_organization_name: "Theirs" });
		await press("Save changes");
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(toast.success.mock.calls[0]?.[0]).toBe("Signing keys saved");
		expect(api.updateKeys).toHaveBeenCalledTimes(1);
		expect(api.update).not.toHaveBeenCalled();
		expect(screen.getAllByText(/Also changed in another tab/).length).toBeGreaterThan(0);
	});

	it("discards both halves, and brings both back with one Undo", async () => {
		renderPage();
		await edit();
		await press("Discard");
		expect(screen.getByLabelText("Organization")).toHaveValue("");
		expect(screen.getByLabelText("Signing certificate")).toHaveValue("");
		expect(toast.success).toHaveBeenLastCalledWith("Changes discarded", expect.anything());
		undo();
		expect(screen.getByLabelText("Organization")).toHaveValue("Studio");
		expect(screen.getByLabelText("Signing certificate")).toHaveValue(SECRET_MASK);
	});
});

describe("Loading", () => {
	it("offers a retry instead of a blank form when the keys fail to load", async () => {
		api.keys.mockRejectedValueOnce(new Error("offline"));
		renderPage();
		expect(await screen.findByText("Couldn't load your Wallet pass")).toBeTruthy();
		expect(screen.queryByLabelText("Team ID")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByLabelText("Team ID")).toHaveValue("ABC123DEF4");
	});

	it("offers a preview retry instead of displaying a fabricated pass after a preview failure", async () => {
		api.preview.mockRejectedValueOnce(new Error("Network unavailable"));
		renderPage();
		await downloads();
		const view = render(<div>{previewSlot.mock.lastCall?.[0]?.preview}</div>);
		const pane = within(view.container);
		expect(pane.getByRole("alert").textContent).toContain("Couldn't load your Wallet preview");
		expect(pane.queryByRole("group", { name: "Wallet pass preview" })).toBeNull();
		fireEvent.click(pane.getByRole("button", { name: "Try again" }));
		await waitFor(() =>
			expect(client.getQueryState(["wallet", "preview"])?.status).toBe("success"),
		);
		expect(api.preview).toHaveBeenCalledTimes(2);
	});
});

describe("Wallet preview content", () => {
	const profile = { name: "Ada Lovelace", email: "ada@example.com", image: "/ada.png" };
	const previewed = async (config: Record<string, string>, preview: object) => {
		api.config.mockResolvedValue(config);
		api.preview.mockResolvedValue({ profile, showName: true, showEmail: true, ...preview });
		renderPage();
		await downloads();
		await waitFor(() =>
			expect(client.getQueryState(["wallet", "preview"])?.status).toBe("success"),
		);
		const view = render(<div>{previewSlot.mock.lastCall?.[0]?.preview}</div>);
		return within(view.container);
	};
	const field = (value: string) => JSON.stringify([{ key: value, label: "L", value }]);

	it("fills empty groups from the profile, as the signed pass does, but never its picture", async () => {
		const pass = await previewed({ wallet_show_qr_code: "false" }, {});
		expect(pass.getByText("Ada Lovelace")).toBeTruthy();
		expect(pass.getByText("ada@example.com")).toBeTruthy();
		expect(pass.queryByRole("img")).toBeNull();
		expect(pass.queryByText("Photo")).toBeNull();
		expect(document.querySelector('[data-slot="thumbnail-empty"]')).toBeTruthy();
	});

	it("keeps the editor's own fields", async () => {
		const config = {
			wallet_primary_fields: field("Unsaved"),
			wallet_secondary_fields: field("Role"),
		};
		const pass = await previewed(config, {});
		expect(pass.getByText("Unsaved")).toBeTruthy();
		expect(pass.getByText("Role")).toBeTruthy();
		expect(pass.queryByText("Ada Lovelace")).toBeNull();
	});

	it("honours the saved show settings", async () => {
		const pass = await previewed({}, { showName: false, showEmail: false });
		expect(pass.queryByText("Ada Lovelace")).toBeNull();
		expect(pass.queryByText("ada@example.com")).toBeNull();
	});
});
