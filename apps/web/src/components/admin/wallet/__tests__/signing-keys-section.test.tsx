import { SECRET_MASK } from "@linkden/validators/settings-registry";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
	getSigningKeys: vi.fn(),
	getSigningStatus: vi.fn(),
	updateSigningKeys: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));

vi.mock("@/utils/trpc", () => ({
	trpc: {
		wallet: {
			getSigningKeys: {
				queryOptions: () => ({ queryKey: ["getSigningKeys"], queryFn: api.getSigningKeys }),
			},
			getSigningStatus: {
				queryOptions: () => ({ queryKey: ["getSigningStatus"], queryFn: api.getSigningStatus }),
			},
			updateSigningKeys: { mutationOptions: () => ({ mutationFn: api.updateSigningKeys }) },
		},
	},
}));
vi.mock("sonner", () => ({ toast }));

import { SigningKeysSection, useSigningKeys } from "../signing-keys-section";

const CERT_PEM =
	"-----BEGIN CERTIFICATE-----\nMIIBszCCAVmgAwIBAgIUQ2VydGlmaWNhdGVGaXh0dXJl\n-----END CERTIFICATE-----";

// Made up: the bodies are no certificate and no key.
const KEY_PEM =
	"-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,00\n\nMIIEowIBAAKC\n-----END RSA PRIVATE KEY-----";

const savedKeys = {
	hasSignerCert: false,
	hasSignerKey: true,
	hasWwdrCert: false,
	teamId: "ABC123DEF4",
	passTypeId: "pass.com.example",
};
const readyStatus = {
	signerCert: true,
	signerKey: true,
	wwdrCert: true,
	teamId: true,
	passTypeId: true,
	source: {
		signerCert: "settings",
		signerKey: "settings",
		wwdrCert: "env",
		teamId: "settings",
		passTypeId: "settings",
	},
};
const missingStatus = {
	signerCert: false,
	signerKey: false,
	wwdrCert: false,
	teamId: false,
	passTypeId: false,
	source: {
		signerCert: "missing",
		signerKey: "settings",
		wwdrCert: "missing",
		teamId: "missing",
		passTypeId: "missing",
	},
};

/** The page's part: it holds the form and its one Save button. */
function Harness() {
	const root = useRef<HTMLFormElement>(null);
	const keys = useSigningKeys({ root });
	return (
		<form ref={root}>
			<SigningKeysSection keys={keys} />
			<button type="button" onClick={() => void keys.save()}>
				Save changes
			</button>
			<button type="button" onClick={() => keys.reset()}>
				Discard
			</button>
			<p data-testid="failure">{keys.saveError?.text}</p>
			<p data-testid="announce">{keys.fileError ?? keys.blurError}</p>
			<p data-testid="refusals">{keys.refusalCount}</p>
			<p data-testid="edited">{String(keys.isEdited)}</p>
		</form>
	);
}

function renderSection(cachedStatus?: typeof readyStatus) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	if (cachedStatus) client.setQueryData(["getSigningStatus"], cachedStatus);
	const view = render(
		<QueryClientProvider client={client}>
			<Harness />
		</QueryClientProvider>,
	);
	return { ...view, client };
}

const save = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
const field = (name: string) => screen.findByLabelText<HTMLInputElement>(name);
const paste = (input: HTMLElement, text: string) =>
	fireEvent.paste(input, { clipboardData: { getData: () => text } });
const sent = () => api.updateSigningKeys.mock.calls[0]?.[0];
const choose = (label: string, content: string) =>
	fireEvent.change(screen.getByLabelText(`${label} file`), {
		target: { files: [new File([content], "key.pem")] },
	});

describe("SigningKeysSection", () => {
	beforeEach(() => {
		api.getSigningKeys.mockReset().mockResolvedValue(savedKeys);
		api.getSigningStatus.mockReset().mockResolvedValue(missingStatus);
		api.updateSigningKeys.mockReset().mockResolvedValue({ success: true });
	});
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	it("saves pasted PEM as raw PEM, line breaks included, and leaves the rest out", async () => {
		renderSection();
		paste(await field("Signing certificate"), `\n${CERT_PEM}\n`);
		save();
		await waitFor(() => expect(sent()).toEqual({ signerCert: CERT_PEM }));
	});

	it("takes a key from a file", async () => {
		renderSection();
		const input = await field("Signing certificate");
		choose("Signing certificate", CERT_PEM);
		await waitFor(() => expect(input.value).toBe(SECRET_MASK));
		expect(input).toHaveAccessibleDescription("Not saved yet. Paste again to replace it.");
		save();
		await waitFor(() => expect(sent()).toEqual({ signerCert: CERT_PEM }));
	});

	it("refuses pasted material the signer can't load, with the reason under the field", async () => {
		renderSection();
		const input = await field("Signing key");
		paste(input, CERT_PEM);
		expect(input).toHaveAttribute("aria-invalid", "true");
		expect(input).toHaveAccessibleDescription(/RSA private key/);
		expect(input.value).toBe(SECRET_MASK);
		expect(screen.getByTestId("announce").textContent).toMatch(/^Signing key: .*RSA private key/);
		await act(async () => save());
		expect(api.updateSigningKeys).not.toHaveBeenCalled();
	});

	it("changes nothing when only spaces are pasted or dropped", async () => {
		api.getSigningStatus.mockResolvedValue(readyStatus);
		renderSection();
		const input = await field("Signing key");
		const before = "Saved. Paste a new key to replace it.";
		// False: the browser's own paste, which would replace the selected dots, is stopped.
		expect(paste(input, "   ")).toBe(false);
		expect(fireEvent.drop(input, { dataTransfer: { getData: () => " \n " } })).toBe(false);
		expect(input.value).toBe(SECRET_MASK);
		expect(input).toHaveAccessibleDescription(before);
		expect(screen.getByTestId("edited").textContent).toBe("false");
		expect(input).not.toHaveAttribute("aria-invalid", "true");

		paste(input, KEY_PEM);
		paste(input, "   ");
		save();
		await waitFor(() => expect(sent()).toEqual({ signerKey: KEY_PEM }));
	});

	it("counts each refusal, also with the same words", async () => {
		renderSection();
		const input = await field("Signing key");
		for (const count of ["1", "2"]) {
			paste(input, "no key");
			expect(screen.getByTestId("refusals").textContent).toBe(count);
		}
		fireEvent.drop(input, { dataTransfer: { getData: () => "no key" } });
		expect(screen.getByTestId("refusals").textContent).toBe("3");
	});

	it("shows and focuses the error of text that was typed, on Save", async () => {
		renderSection();
		const input = await field("Signing certificate");
		fireEvent.change(input, { target: { value: "typed" } });
		save();
		await waitFor(() => expect(document.activeElement).toBe(input));
		expect(input).toHaveAccessibleDescription(/This isn't a certificate/);
		expect(api.updateSigningKeys).not.toHaveBeenCalled();
	});

	it("keeps the line breaks of a pasted key, also after typing in its field", async () => {
		renderSection();
		const input = await field("Signing key");
		paste(input, KEY_PEM.replaceAll("\n", "\r\n"));
		// The field has only dots, so the key isn't in the page and nothing can flatten it.
		expect(input.value).toBe(SECRET_MASK);
		fireEvent.change(input, { target: { value: `${SECRET_MASK}x` } });
		expect(input.value).toBe("x");
		paste(input, KEY_PEM);
		save();
		await waitFor(() => expect(sent()).toEqual({ signerKey: KEY_PEM }));
	});

	it("asks for the signing check only once the keys have answered", async () => {
		let finish!: (value: typeof savedKeys) => void;
		api.getSigningKeys.mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		renderSection();
		await waitFor(() => expect(api.getSigningKeys).toHaveBeenCalled());
		expect(api.getSigningStatus).not.toHaveBeenCalled();
		await act(async () => finish(savedKeys));
		await waitFor(() => expect(api.getSigningStatus).toHaveBeenCalledTimes(1));
	});

	it("takes dropped text like pasted text", async () => {
		renderSection();
		const input = await field("Signing certificate");
		fireEvent.drop(input, { dataTransfer: { getData: () => `${CERT_PEM}\n${KEY_PEM}` } });
		expect(input.value).toBe("");
		expect(input).toHaveAccessibleDescription(/more than one certificate or key/);
	});

	it("never puts a private key in a certificate field", async () => {
		const { container } = renderSection();
		const input = await field("Signing certificate");
		for (const text of [`${CERT_PEM}\n${KEY_PEM}`, `${KEY_PEM}\n${CERT_PEM}`]) {
			paste(input, text);
			expect(input).toHaveAccessibleDescription(/more than one certificate or key/);
			expect(input.value).toBe("");
			expect(screen.getByTestId("edited").textContent).toBe("false");
		}
		expect(container.innerHTML).not.toContain("PRIVATE KEY-----");
	});

	it.each(["saved", "failed", "failed, then discarded"])(
		"leaves no key in the mutation cache (%s)",
		async (outcome) => {
			if (outcome !== "saved") api.updateSigningKeys.mockRejectedValue(new Error("offline"));
			const { client } = renderSection();
			const input = await field("Signing key");
			paste(input, KEY_PEM);
			save();
			await waitFor(() => expect(api.updateSigningKeys).toHaveBeenCalled());
			if (outcome !== "saved") {
				await waitFor(() => expect(screen.getByTestId("failure").textContent).not.toBe(""));
			}
			if (outcome.endsWith("discarded")) {
				fireEvent.click(screen.getByRole("button", { name: "Discard" }));
			}
			await waitFor(() =>
				expect(
					JSON.stringify(
						client
							.getMutationCache()
							.getAll()
							.map(({ state }) => state),
					),
				).not.toContain("PRIVATE KEY"),
			);
		},
	);

	describe("a file read that ends late", () => {
		/** A file whose content arrives when the test says so. */
		function slowFile(content: string) {
			const file = new File([content], "key.pem");
			let finish!: () => void;
			const bytes = new TextEncoder().encode(content).buffer;
			file.arrayBuffer = () =>
				new Promise((resolve) => {
					finish = () => resolve(bytes);
				});
			return { file, finish: () => act(async () => finish()) };
		}
		const chooseSlow = (file: File) =>
			fireEvent.change(screen.getByLabelText("Signing certificate file"), {
				target: { files: [file] },
			});
		const other = CERT_PEM.replace("MIIB", "MIIC");

		it("stays out after Discard, and leaves focus alone", async () => {
			renderSection();
			const input = await field("Signing certificate");
			const { file, finish } = slowFile(CERT_PEM);
			chooseSlow(file);
			expect(document.activeElement).toBe(
				screen.getByRole("button", { name: "Choose a file… Signing certificate" }),
			);
			fireEvent.click(screen.getByRole("button", { name: "Discard" }));
			const teamId = screen.getByLabelText("Team ID");
			teamId.focus();
			await finish();
			expect(input.value).toBe("");
			expect(screen.getByTestId("edited").textContent).toBe("false");
			expect(document.activeElement).toBe(teamId);
		});

		it("doesn't replace a newer file or paste", async () => {
			renderSection();
			const input = await field("Signing certificate");
			const first = slowFile(CERT_PEM);
			const second = slowFile(other);
			chooseSlow(first.file);
			chooseSlow(second.file);
			await second.finish();
			await first.finish();
			const third = slowFile(CERT_PEM);
			chooseSlow(third.file);
			paste(input, other);
			await third.finish();
			save();
			await waitFor(() => expect(sent()).toEqual({ signerCert: other }));
		});

		it("doesn't take away the error of a newer paste", async () => {
			renderSection();
			const input = await field("Signing certificate");
			const { file, finish } = slowFile(CERT_PEM);
			chooseSlow(file);
			paste(input, "no certificate");
			await finish();
			expect(input).toHaveAccessibleDescription(/This isn't a certificate/);
			expect(screen.getByTestId("edited").textContent).toBe("false");
		});
	});

	it("refuses a file over 20 KB without reading it", async () => {
		renderSection();
		await field("Signing key");
		const file = new File(["A".repeat(20_001)], "big.pem");
		const read = vi.spyOn(file, "arrayBuffer");
		fireEvent.change(screen.getByLabelText("Signing key file"), { target: { files: [file] } });
		const button = screen.getByRole("button", { name: "Choose a file… Signing key" });
		await waitFor(() =>
			expect(button).toHaveAccessibleDescription(
				".pem or .key, RSA only, up to 20 KB. Too large for one certificate or key. Choose another file.",
			),
		);
		expect(document.activeElement).toBe(button);
		expect(read).not.toHaveBeenCalled();
	});

	it("says the same file error again the second time", async () => {
		renderSection();
		await field("Signing key");
		const said: Array<string | null> = [];
		const line = screen.getByTestId("announce");
		const observer = new MutationObserver(() => said.push(line.textContent));
		observer.observe(line, { childList: true, characterData: true, subtree: true });
		for (let i = 0; i < 2; i++) {
			await act(async () => choose("Signing key", CERT_PEM));
			await waitFor(() => expect(line.textContent).toMatch(/RSA private key/));
		}
		await waitFor(() => expect(said).toHaveLength(3));
		expect(said[1]).toBe("");
		observer.disconnect();
	});

	it("shows why a file can't be used under its button, with focus on it and no toast", async () => {
		renderSection();
		await field("Signing key");
		choose("Signing key", CERT_PEM);
		const button = screen.getByRole("button", { name: "Choose a file… Signing key" });
		await waitFor(() => expect(button).toHaveAccessibleDescription(/RSA private key/));
		expect(document.activeElement).toBe(button);
		expect(screen.getByTestId("announce").textContent).toMatch(/^Signing key: .*RSA private key/);
		expect(screen.getByTestId("edited").textContent).toBe("false");
		expect(toast.error).not.toHaveBeenCalled();

		choose("Signing key", "");
		await waitFor(() =>
			expect(button).toHaveAccessibleDescription(/That file is empty. Choose another one./),
		);
	});

	it("removes a saved key with an empty string so the env value applies", async () => {
		api.getSigningStatus.mockResolvedValue(readyStatus);
		renderSection();
		const input = await field("Signing key");
		expect(input.value).toBe(SECRET_MASK);
		expect(input).toHaveAccessibleDescription("Saved. Paste a new key to replace it.");
		fireEvent.click(screen.getByRole("button", { name: "Remove Signing key" }));
		expect(input).toHaveAccessibleDescription(/Will be removed when you save/);
		save();
		await waitFor(() => expect(sent()).toEqual({ signerKey: "" }));
	});

	it("puts a changed key back with Undo", async () => {
		renderSection();
		const input = await field("Signing key");
		fireEvent.change(input, { target: { value: "typed" } });
		fireEvent.click(screen.getByRole("button", { name: "Undo the change to Signing key" }));
		expect(input.value).toBe(SECRET_MASK);
		expect(screen.getByTestId("edited").textContent).toBe("false");
	});

	it("can't take a removal back while it is being saved", async () => {
		let finishSave!: () => void;
		api.updateSigningKeys.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishSave = () => resolve({ success: true });
				}),
		);
		renderSection();
		const input = await field("Signing key");
		fireEvent.click(screen.getByRole("button", { name: "Remove Signing key" }));
		const undo = screen.getByRole("button", { name: "Undo the change to Signing key" });
		save();
		await waitFor(() => expect(sent()).toEqual({ signerKey: "" }));
		expect(undo).toHaveAttribute("aria-disabled", "true");
		fireEvent.click(undo);
		expect(input.value).toBe("");
		api.getSigningKeys.mockResolvedValue({ ...savedKeys, hasSignerKey: false });
		await act(async () => finishSave());
		await waitFor(() => expect(screen.getByTestId("edited").textContent).toBe("false"));
		expect(input.value).toBe("");
		save();
		await act(async () => {});
		expect(input.value).toBe("");
		expect(api.updateSigningKeys).toHaveBeenCalledTimes(1);
	});

	it("shows that a key is gone when only the answer of its removal was lost, also after Undo", async () => {
		renderSection();
		const input = await field("Signing key");
		let finishRead!: (keys: object) => void;
		api.getSigningKeys.mockImplementation(
			() =>
				new Promise((resolve) => {
					finishRead = resolve;
				}),
		);
		api.updateSigningKeys.mockRejectedValueOnce(new TypeError("Failed to fetch"));
		fireEvent.click(screen.getByRole("button", { name: "Remove Signing key" }));
		save();
		await waitFor(() => expect(screen.getByTestId("failure").textContent).not.toBe(""));
		fireEvent.click(screen.getByRole("button", { name: "Undo the change to Signing key" }));
		expect(input.value).toBe(SECRET_MASK);
		await waitFor(() => expect(api.getSigningKeys).toHaveBeenCalledTimes(2));
		await act(async () => finishRead({ ...savedKeys, hasSignerKey: false }));
		await waitFor(() => expect(input.value).toBe(""));
		expect(screen.getByTestId("edited").textContent).toBe("false");
	});

	it("shows the router's reason when the save is refused, and keeps what was typed", async () => {
		api.updateSigningKeys.mockRejectedValue({
			message: "WWDR certificate must be a PEM or DER X.509 certificate",
			data: { httpStatus: 400 },
		});
		renderSection();
		const teamId = await field("Team ID");
		fireEvent.change(teamId, { target: { value: "NEWTEAM123" } });
		save();
		await waitFor(() =>
			expect(screen.getByTestId("failure").textContent).toContain(
				"WWDR certificate must be a PEM or DER X.509 certificate",
			),
		);
		expect(sent()).toEqual({ teamId: "NEWTEAM123" });
		expect(teamId.value).toBe("NEWTEAM123");
	});

	it("keeps edited IDs across a refetch while refreshing untouched IDs", async () => {
		const { client } = renderSection();
		const teamId = await field("Team ID");
		fireEvent.change(teamId, { target: { value: "NEWTEAM123" } });
		act(() => {
			client.setQueryData(["getSigningKeys"], {
				...savedKeys,
				teamId: "SERVER1234",
				passTypeId: "pass.com.updated",
			});
		});
		await waitFor(() =>
			expect(screen.getByLabelText("Pass type ID")).toHaveValue("pass.com.updated"),
		);
		expect(teamId.value).toBe("NEWTEAM123");
		save();
		await waitFor(() => expect(sent()).toEqual({ teamId: "NEWTEAM123" }));
	});

	it.each([false, true])(
		"shows a retry for failed signing status instead of missing or stale ready keys (cached: %s)",
		async (cached) => {
			api.getSigningStatus
				.mockRejectedValueOnce(new Error("offline"))
				.mockResolvedValue(readyStatus);
			renderSection(cached ? readyStatus : undefined);
			expect(await screen.findByText("Couldn't check your signing keys")).toBeTruthy();
			expect(screen.queryByText(/^(Missing|Added)$/)).toBeNull();
			const teamId = await field("Team ID");
			fireEvent.change(teamId, { target: { value: "NEWTEAM123" } });
			fireEvent.click(screen.getByRole("button", { name: "Try again" }));
			await waitFor(() =>
				expect(screen.queryByText("Couldn't check your signing keys")).toBeNull(),
			);
			await waitFor(() => expect(screen.getAllByText("Added")).toHaveLength(4));
			expect(screen.getAllByText("From environment")).toHaveLength(1);
			expect(teamId.value).toBe("NEWTEAM123");
		},
	);

	it("tells a key that can't be used from a missing one", async () => {
		renderSection();
		expect(await screen.findAllByText("Missing")).toHaveLength(4);
		expect(screen.getAllByText("Can't be used")).toHaveLength(1);
	});

	const items = {
		signerCert: "Signing certificate",
		signerKey: "Signing key",
		wwdrCert: "Apple WWDR certificate",
		teamId: "Team ID",
		passTypeId: "Pass type ID",
	};
	const rowOf = async (item: keyof typeof items) =>
		(await screen.findByRole("list", { name: "What signing needs" })).children[
			Object.keys(items).indexOf(item)
		];

	it.each([
		["signerCert", "unreadable", "Replace it with a .pem, .cer or .crt certificate."],
		["signerCert", "expired", "Make a new one at Apple, then replace the certificate and the key."],
		["signerCert", "notYet", "It isn't valid yet."],
		["signerKey", "unreadable", "A .p12 file won't work."],
		["signerKey", "password", "Check WALLET_SIGNER_KEY_PASSPHRASE on the server"],
		["signerKey", "otherCertificate", "It doesn't belong to the signing certificate."],
		["wwdrCert", "expired", "Replace it with Apple's current WWDR certificate."],
		["wwdrCert", "otherIssuer", "It isn't the one your signing certificate needs."],
		["teamId", "otherTeam", "It isn't the team of your signing certificate."],
		["passTypeId", "otherPassType", "It isn't the identifier of your signing certificate."],
	] as const)("says why a key can't be used (%s, %s)", async (item, code, reason) => {
		api.getSigningStatus.mockResolvedValue({
			...readyStatus,
			[item]: false,
			problem: { [item]: code },
		});
		renderSection();
		const row = await rowOf(item);
		expect(row?.textContent).toContain(reason);
		expect(row?.textContent).toContain("Can't be used");
		// Nothing is missing, so nothing asks for it.
		expect(screen.queryByText(/Add what is missing/)).toBeNull();
	});

	it("gives a reason without a code, and says it at the field too", async () => {
		renderSection();
		expect((await rowOf("signerKey"))?.textContent).toContain(
			"Replace it with an RSA private key in PEM format.",
		);
		expect(await field("Signing key")).toHaveAccessibleDescription(
			"Saved, but it can't be used. Replace it with an RSA private key in PEM format. A .p12 file won't work.",
		);
	});

	it.each([
		["signerKey", "otherCertificate", "Export both together again, then replace both."],
		["teamId", "otherTeam", "Check it under Membership details at Apple."],
		["passTypeId", "otherPassType", "Use the one you made the certificate for."],
	] as const)("says why at the field, until it is changed (%s, %s)", async (item, code, reason) => {
		api.getSigningKeys.mockResolvedValue({ ...savedKeys, hasSignerKey: true });
		api.getSigningStatus.mockResolvedValue({
			...readyStatus,
			source: { ...readyStatus.source, [item]: "settings" },
			[item]: false,
			problem: { [item]: code },
		});
		renderSection();
		await screen.findByText("Can't be used");
		const input = await field(items[item]);
		const start = "Saved, but it can't be used. It ";
		expect(input).toHaveAccessibleDescription(expect.stringContaining(start));
		expect(input).toHaveAccessibleDescription(expect.stringContaining(reason));
		expect(input).not.toHaveAttribute("aria-invalid", "true");
		fireEvent.change(input, { target: { value: "ABCDE12345" } });
		expect(input).not.toHaveAccessibleDescription(expect.stringContaining(start));
	});

	it("asks only for what is missing", async () => {
		renderSection();
		expect(await screen.findByText(/^Add what is missing below, or set it/)).toBeTruthy();
		cleanup();
		api.getSigningStatus.mockResolvedValue(readyStatus);
		renderSection();
		expect(await screen.findByText(/^LinkDen can sign the pass\./)).toBeTruthy();
		expect(screen.queryByText(/Add what is missing/)).toBeNull();
	});

	it("says what each file is and links the guide", async () => {
		api.getSigningKeys.mockResolvedValue({ ...savedKeys, hasSignerKey: false });
		renderSection();
		expect(await field("Signing certificate")).toHaveAccessibleDescription(/signer_cert\.pem/);
		expect(await field("Signing key")).toHaveAccessibleDescription(/signer_key\.pem/);
		expect(await field("Apple WWDR certificate")).toHaveAccessibleDescription(/AppleWWDRCAG4\.cer/);
		const link = await screen.findByRole("link", {
			name: /^How to make these files ?\(opens in new tab\)$/,
		});
		expect(link).toHaveAttribute(
			"href",
			"https://mrdemonwolf.github.io/linkden/docs/guide/apple-wallet#4-extract-pem-files",
		);
		expect(link).toHaveClass("py-1.25", "pointer-coarse:py-3.75");
		expect(link).not.toHaveClass("pointer-coarse:inline-flex");
	});

	it("refuses a changed ID that can't be right, and leaves an old saved one alone", async () => {
		api.getSigningKeys.mockResolvedValue({ ...savedKeys, teamId: "old " });
		renderSection();
		const passTypeId = await field("Pass type ID");
		fireEvent.change(passTypeId, { target: { value: "com.example" } });
		save();
		await waitFor(() =>
			expect(passTypeId).toHaveAccessibleDescription(
				/ Enter an identifier that starts with "pass\.", like pass\.com\.example\.linkden$/,
			),
		);
		fireEvent.change(passTypeId, { target: { value: "pass.com.example.card" } });
		save();
		await waitFor(() => expect(sent()).toEqual({ passTypeId: "pass.com.example.card" }));
	});

	it("saves a Team ID in capitals", async () => {
		renderSection();
		const teamId = await field("Team ID");
		fireEvent.change(teamId, { target: { value: "NEW" } });
		save();
		await waitFor(() =>
			expect(teamId).toHaveAccessibleDescription(
				/ Enter the 10 letters and numbers of your Team ID\.$/,
			),
		);
		fireEvent.change(teamId, { target: { value: " newteam123 " } });
		save();
		await waitFor(() => expect(sent()).toEqual({ teamId: "NEWTEAM123" }));
	});

	it("keeps the signing check pending without reporting keys as missing", async () => {
		api.getSigningStatus.mockImplementationOnce(() => new Promise(() => {}));
		renderSection();
		expect(await screen.findByText("Checking signing keys…")).toBeTruthy();
		expect(screen.queryByText("Missing")).toBeNull();
	});

	it("empties a saved key from the page and keeps one typed during the save", async () => {
		let finishSave!: (value: { success: boolean }) => void;
		api.updateSigningKeys.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					finishSave = resolve;
				}),
		);
		const { container } = renderSection();
		const cert = await field("Signing certificate");
		const key = await field("Signing key");
		paste(cert, CERT_PEM);
		save();
		await waitFor(() => expect(api.updateSigningKeys).toHaveBeenCalled());
		expect(key).not.toBeDisabled();
		fireEvent.change(key, { target: { value: "typed meanwhile" } });
		api.getSigningKeys.mockResolvedValue({ ...savedKeys, hasSignerCert: true });
		await act(async () => finishSave({ success: true }));
		await waitFor(() => expect(cert.value).toBe(SECRET_MASK));
		const values = [...container.querySelectorAll("input")].map((input) => input.value);
		expect(values.join() + container.innerHTML).not.toContain("BEGIN CERTIFICATE");
		expect(key.value).toBe("typed meanwhile");
		expect(screen.getByTestId("edited").textContent).toBe("true");
		expect(sent()).toEqual({ signerCert: CERT_PEM });
	});
});
