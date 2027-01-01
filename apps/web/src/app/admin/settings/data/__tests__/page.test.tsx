import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import "@testing-library/jest-dom/vitest";
import { DEFAULT_RETENTION, NIGHTLY_COPY_DAYS } from "@linkden/validators/retention";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
	export: vi.fn(),
	import: vi.fn(),
	status: vi.fn(),
	nightly: vi.fn(),
	version: vi.fn(),
	deleteContent: vi.fn(),
	reset: vi.fn(),
	signOut: vi.fn(),
	push: vi.fn(),
	blocks: vi.fn(),
	requestDiscard: vi.fn(),
}));
const toast = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	info: vi.fn(),
	dismiss: vi.fn(),
}));

vi.mock("@/utils/trpc", () => {
	const query = (key: string, queryFn: unknown) => ({
		queryOptions: (_input?: unknown, options?: object) => ({
			queryKey: [key],
			queryFn: () => (queryFn as (input: unknown) => unknown)(_input),
			...options,
		}),
	});
	const mutation = (mutationFn: (input: unknown) => unknown) => ({
		mutationOptions: () => ({ mutationFn: (input: unknown) => mutationFn(input) }),
	});
	return {
		trpc: {
			version: { checkUpdate: query("version", api.version) },
			backup: {
				export: query("export", api.export),
				import: mutation(api.import),
				nightlyStatus: query("nightly", api.nightly),
			},
			blocks: { list: query("blocks", api.blocks) },
			publication: { status: query("publication", api.status) },
			settings: { get: query("timezone", async () => ({ value: "UTC" })) },
			danger: {
				deleteAllContent: mutation(api.deleteContent),
				resetEverything: mutation(api.reset),
			},
		},
	};
});
vi.mock("@/hooks/use-unsaved-changes", async (original) => ({
	...(await original<object>()),
	requestDiscard: api.requestDiscard,
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }));
vi.mock("@/lib/auth-client", () => ({ authClient: { signOut: api.signOut } }));
// The import dialogs have their own tests.
vi.mock("@/components/admin/settings/linkstack-import-wizard", () => ({
	LinkStackImportWizard: () => null,
}));
vi.mock("@/components/admin/settings/paste-links-dialog", () => ({
	PasteLinksDialog: () => null,
}));

import { notify } from "@/lib/notify";
import DataSettingsPage from "../page";

const DIRECT = {
	mode: "direct",
	available: false,
	recoveryRequired: false,
	current: null,
	lastGood: null,
};
const STATIC = { ...DIRECT, mode: "static", available: true };
const NIGHTLY = {
	state: "waiting",
	lastCopy: null,
	lastRunAt: null,
	missedAt: null,
	nextRunAt: "2026-12-23T03:00:00Z",
};
const NOTHING_SKIPPED = { blocks: 0, settings: 0, socialNetworks: 0, contactSubmissions: 0 };

const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
const createObjectURL = vi.fn(() => "blob:backup");
const revokeObjectURL = vi.fn();
let client: QueryClient;

beforeEach(() => {
	vi.resetAllMocks();
	createObjectURL.mockReturnValue("blob:backup");
	toast.success.mockReturnValue("id");
	api.requestDiscard.mockResolvedValue(true);
	api.version.mockResolvedValue({ status: "ok", current: "1.0.0", latest: "1.0.0" });
	api.status.mockResolvedValue(DIRECT);
	api.nightly.mockResolvedValue(NIGHTLY);
	api.import.mockResolvedValue({ skipped: NOTHING_SKIPPED });
	api.signOut.mockResolvedValue({});
	api.blocks.mockResolvedValue([]);
	Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
	Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
	client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
});

afterEach(() => {
	const unanswered = client.isMutating();
	cleanup();
	client.clear();
	// The countdown of a toast outlives its page, and would close it in whichever test runs by then.
	notify.dismiss("id");
	vi.useRealTimers();
	vi.restoreAllMocks();
	for (const [key, descriptor] of [
		["createObjectURL", originalCreate],
		["revokeObjectURL", originalRevoke],
	] as const) {
		if (descriptor) Object.defineProperty(URL, key, descriptor);
		else Reflect.deleteProperty(URL, key);
	}
	// Clearing the client fails an open download, which then raises a toast after its test.
	expect(unanswered, "every request must have its answer before the test ends").toBe(0);
});

const show = () =>
	render(
		<QueryClientProvider client={client}>
			<DataSettingsPage />
		</QueryClientProvider>,
	);
const LINKSTACK = "Choose a LinkStack file…";
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (name: string | RegExp) => {
	await act(async () => {
		fireEvent.click(button(name));
	});
};

describe("Data page", () => {
	it("has its cards in order, the two deletes last", () => {
		show();
		expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
			"Backup",
			"List of links",
			"Nightly copy",
			"Move from another service",
			"Linktree, Beacons or Stan Store",
			"LinkStack",
			"How long data is kept",
			"Version",
			"Delete",
			"Delete page content",
			"Reset LinkDen",
		]);
		const kept = screen
			.getByRole("heading", { name: "How long data is kept" })
			.closest('[data-slot="card"]');
		expect(kept).toHaveTextContent(
			"From earlier versions of LinkDen. This version doesn't record visits or clicks.",
		);
		// getByText also fails when the sentence is there twice.
		const sentence = screen.getByText(/^Your links are added below/);
		expect(sentence.closest('[data-slot="card-header"]')).not.toBeNull();
		expect(button(LINKSTACK).querySelector("svg")).not.toBeNull();
	});

	it.each(["ok", "off", "failed call"])(
		"lists how long data is kept from the real limits (nightly copy: %s)",
		async (state) => {
			if (state === "failed call") api.nightly.mockRejectedValue(new Error("bucket"));
			else api.nightly.mockResolvedValue({ ...NIGHTLY, state });
			show();
			await waitFor(() => expect(client.isFetching({ queryKey: ["nightly"] })).toBe(0));
			const card = screen
				.getByRole("heading", { name: "How long data is kept" })
				.closest('[data-slot="card"]') as HTMLElement;
			const rows = [...card.querySelectorAll("dt")].map((dt) => [
				dt.textContent,
				dt.nextElementSibling?.textContent,
			]);
			expect(rows).toEqual([
				["Messages", `${DEFAULT_RETENTION.contactsDays} days`],
				["Activity log", `${DEFAULT_RETENTION.auditDays} days`],
				["Old visit and click records", `${DEFAULT_RETENTION.analyticsDays} days`],
				["Nightly copies", `About ${NIGHTLY_COPY_DAYS} days`],
			]);
		},
	);
});

it("has no button wider than its card", () => {
	show();
	for (const name of [
		"Download backup",
		"Restore from a backup…",
		"Copy links",
		"Download CSV",
		"Paste your links…",
		LINKSTACK,
		"Check for updates",
		"Delete page content…",
		"Reset LinkDen…",
	]) {
		expect(button(name)).toHaveClass("whitespace-normal", "max-w-full");
	}
});

describe("List of links", () => {
	const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
	const writeText = vi.fn();
	beforeEach(() => {
		writeText.mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
		const link = { type: "link", isEnabled: true, status: "published" };
		api.blocks.mockResolvedValue([
			{ ...link, title: "Shop", url: "https://example.com/shop" },
			{ ...link, title: "Secret", url: "https://example.com/draft", status: "draft" },
		]);
	});
	afterEach(() => {
		if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
		else Reflect.deleteProperty(navigator, "clipboard");
	});
	const ready = () =>
		waitFor(() => expect(button("Copy links")).not.toHaveAttribute("aria-disabled", "true"));

	it("copies only the links on the page", async () => {
		show();
		await ready();
		await press("Copy links");
		expect(writeText).toHaveBeenCalledWith("Shop\nhttps://example.com/shop");
		expect(toast.success).toHaveBeenCalledWith("1 link copied", expect.anything());
	});

	it("says that unpublished changes are in the list, only on a setup that publishes", async () => {
		const unpublished = /The list includes saved changes you have not published yet\.$/;
		api.status.mockResolvedValue(STATIC);
		show();
		await waitFor(() => expect(button("Copy links")).toHaveAccessibleDescription(unpublished));
		cleanup();
		client.clear();
		api.status.mockResolvedValue(DIRECT);
		show();
		await waitFor(() => expect(client.getQueryData(["publication"])).toEqual(DIRECT));
		await ready();
		expect(button("Copy links")).toHaveAccessibleDescription(/use the backup\.$/);
	});

	it("downloads the same list as a CSV file", async () => {
		show();
		await ready();
		await press("Download CSV");
		const file = (createObjectURL.mock.calls as unknown as [Blob][])[0]?.[0];
		expect(file?.type).toBe("text/csv;charset=utf-8");
		const text = await new Promise((resolve) => {
			const reader = new FileReader();
			reader.onload = () => resolve(reader.result);
			reader.readAsText(file as Blob);
		});
		expect(text).toBe(
			'"position","section","title","url","description"\r\n"1","","Shop","https://example.com/shop",""\r\n',
		);
		expect(toast.success).toHaveBeenCalledWith("CSV file downloaded", expect.anything());
	});

	it("says when there is nothing to copy, and when copying or loading fails", async () => {
		show();
		await ready();
		writeText.mockRejectedValueOnce(new Error("denied"));
		await press("Copy links");
		expect(toast.error).toHaveBeenCalledWith(
			"Couldn't copy the links. Download the CSV file instead.",
			expect.anything(),
		);
		cleanup();
		client.clear();
		api.blocks.mockResolvedValue([]);
		show();
		await ready();
		await press("Copy links");
		expect(toast.info).toHaveBeenCalledWith(
			"There are no links on your page yet.",
			expect.anything(),
		);
		cleanup();
		client.clear();
		api.blocks.mockRejectedValue(new Error("down"));
		show();
		await ready();
		await press("Download CSV");
		expect(toast.error).toHaveBeenCalledWith(
			"Couldn't load your links. Try again.",
			expect.anything(),
		);
	});
});

describe("Version", () => {
	const result = () =>
		button("Check for updates").parentElement?.querySelector('[role="status"]')?.textContent;

	it("marks the source link like the footer does", () => {
		show();
		const source = screen.getByRole("link", { name: /^Source code on GitHub/ });
		expect(source).toHaveClass("gap-2");
		expect(source.querySelector("svg.lucide-arrow-up-right")).not.toBeNull();
	});

	it("says the version is the latest", async () => {
		show();
		await waitFor(() => expect(result()).toBe("You have the latest version"));
	});

	it("says a check is running, then names the new version with a link to it", async () => {
		show();
		await waitFor(() => expect(result()).toBe("You have the latest version"));
		let answer = (_: unknown) => {};
		api.version.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await press("Check for updates");
		expect(result()).toBe("Checking…");
		expect(api.version).toHaveBeenLastCalledWith({ force: true });
		await act(async () =>
			answer({
				status: "ok",
				current: "1.0.0",
				latest: "1.2.0",
				hasUpdate: true,
				releaseUrl: "https://github.com/MrDemonWolf/linkden/releases/v1.2.0",
			}),
		);
		await waitFor(() => expect(result()).toBe("Version 1.2.0 is available"));
		expect(screen.getByRole("link", { name: /See what's new in 1.2.0/ })).toHaveAttribute(
			"href",
			"https://github.com/MrDemonWolf/linkden/releases/v1.2.0",
		);
	});

	it.each(["no answer", "unavailable"])("says a check failed (%s)", async (kind) => {
		show();
		await waitFor(() => expect(result()).toBe("You have the latest version"));
		if (kind === "no answer") api.version.mockRejectedValueOnce(new Error("network"));
		else api.version.mockResolvedValueOnce({ status: "unavailable", current: "1.0.0" });
		await press("Check for updates");
		await waitFor(() => expect(result()).toBe("Couldn't check for updates. Try again later."));
		expect(toast.error).not.toHaveBeenCalled();
	});
});

describe("Download backup", () => {
	it("names the file after the day where the person is", async () => {
		vi.stubEnv("TZ", "America/New_York");
		vi.useFakeTimers({ now: new Date("2026-12-30T01:00:00Z"), toFake: ["Date"] });
		try {
			api.export.mockResolvedValue({ version: 1, data: {} });
			const names: string[] = [];
			vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
				this: HTMLAnchorElement,
			) {
				names.push(this.download);
			});
			show();
			await press("Download backup");
			await waitFor(() => expect(names).toEqual(["linkden-backup-2026-12-29.json"]));
		} finally {
			vi.useRealTimers();
			vi.unstubAllEnvs();
		}
	});

	it("does not download retained cached data after a failed refetch, and allows retry", async () => {
		const firstBackup = { version: 1, data: { settings: { profile_name: "First profile" } } };
		const nextBackup = { version: 1, data: { settings: { profile_name: "Updated profile" } } };
		api.export
			.mockResolvedValueOnce(firstBackup)
			.mockRejectedValueOnce(new Error("Network unavailable"))
			.mockResolvedValueOnce(nextBackup);
		const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		show();

		await press("Download backup");
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Backup downloaded", expect.anything()),
		);
		expect(download).toHaveBeenCalledTimes(1);
		expect(createObjectURL).toHaveBeenCalledTimes(1);
		expect(revokeObjectURL).toHaveBeenCalledWith("blob:backup");

		await press("Download backup");
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith(
				"Couldn't download the backup. Try again.",
				expect.anything(),
			),
		);
		expect(client.getQueryState(["export"])).toBeUndefined();
		expect(download).toHaveBeenCalledTimes(1);
		expect(createObjectURL).toHaveBeenCalledTimes(1);
		expect(toast.success).toHaveBeenCalledTimes(1);

		await press("Download backup");
		await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
		expect(api.export).toHaveBeenCalledTimes(3);
		expect(toast.success).toHaveBeenCalledTimes(2);
		expect(toast.error).toHaveBeenCalledTimes(1);
	});

	it("keeps no message in memory once the file is written, or after a failure", async () => {
		const held = () =>
			JSON.stringify([
				client
					.getQueryCache()
					.getAll()
					.map((q) => q.state),
				client
					.getMutationCache()
					.getAll()
					.map((m) => m.state),
			]).includes("PRIVATE");
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		let done: (value: unknown) => void = () => {};
		api.export.mockImplementation(
			() =>
				new Promise((resolve) => {
					done = resolve;
				}),
		);
		show();
		const backup = { data: { contactSubmissions: [{ id: "m1", message: "PRIVATE" }] } };
		await press("Download backup");
		await screen.findByRole("button", { name: /^Downloading/ });
		await act(async () => done(backup));
		await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
		expect(held()).toBe(false);

		// The file can't be made.
		createObjectURL.mockImplementationOnce(() => {
			throw new Error("no memory");
		});
		await press("Download backup");
		await screen.findByRole("button", { name: /^Downloading/ });
		await act(async () => done(backup));
		await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
		expect(held()).toBe(false);
		await waitFor(() => expect(button("Download backup")).not.toHaveAttribute("aria-busy", "true"));
	});
});

// ─── Restore ───────────────────────────────────────────────────────────────

const BLOCK = {
	id: "b1",
	type: "link",
	title: "Site",
	position: 0,
	isEnabled: true,
	status: "published",
};
/** `n` messages in a scrambled order. Id `m0` is the oldest. */
const messages = (n: number) =>
	Array.from({ length: n }, (_, i) => (i * 7919) % n).map((i) => ({
		id: `m${i}`,
		name: "Ada",
		email: "ada@example.com",
		message: "Hi",
		createdAt:
			i % 2 ? new Date(1_700_000_000_000 + i * 1000).toISOString() : 1_700_000_000_000 + i * 1000,
	}));

function file(content: unknown, size?: number) {
	const body = typeof content === "string" ? content : JSON.stringify(content);
	const made = new File(["x"], "linkden-backup.json", { type: "application/json" });
	Object.defineProperty(made, "text", { value: async () => body });
	if (size) Object.defineProperty(made, "size", { value: size });
	return made;
}
const choose = async (chosen: File) => {
	await act(async () => {
		fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
			target: { files: [chosen] },
		});
	});
};
const sent = () =>
	api.import.mock.calls.map(([input]) => input as { mode: string; data: Record<string, never[]> });
const question = () => screen.findByRole("alertdialog", { name: "Restore this backup?" });

describe("Restore", () => {
	it("asks about unsaved changes before it opens the file picker", async () => {
		const open = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
		show();
		api.requestDiscard.mockResolvedValueOnce(false);
		await press("Restore from a backup…");
		expect(open).not.toHaveBeenCalled();
		await press("Restore from a backup…");
		expect(open).toHaveBeenCalledTimes(1);
	});

	const EMPTY = "This backup is empty. Choose another file.";
	const NOT_ONE =
		"This isn't a LinkDen backup. Choose the .json file you downloaded from this page.";
	it.each([
		[
			"not JSON",
			file("hello"),
			"Couldn't read that file. Choose a LinkDen backup that ends in .json.",
		],
		["another app's JSON", file({ links: [] }), NOT_ONE],
		["blocks that aren't a list", file({ data: { blocks: "all" } }), NOT_ONE],
		["nothing in it", file({ data: {} }), EMPTY],
		["only empty lists", file({ data: { blocks: [], settings: {} } }), EMPTY],
		[
			"too large",
			file({}, 64 * 1024 * 1024 + 1),
			"That file is over 64 MB. Choose a LinkDen backup of 64 MB or less.",
		],
	])("refuses a file with %s under the button", async (_name, chosen, words) => {
		show();
		await choose(chosen);
		const restore = button("Restore from a backup…");
		expect(restore).toHaveAccessibleDescription(expect.stringContaining(words));
		expect(restore).toHaveFocus();
		const said = screen.getAllByRole("status").filter((s) => s.textContent === words);
		expect(said).toHaveLength(1);
		expect(toast.error).not.toHaveBeenCalled();
		expect(screen.queryByRole("alertdialog")).toBeNull();

		// The error stays until the next file.
		await choose(file({ data: { blocks: [BLOCK] } }));
		await question();
		expect(screen.queryByText(words)).toBeNull();
	});

	it.each([
		["direct", DIRECT, " Your page changes as soon as the restore finishes."],
		["static", STATIC, " Publish afterwards to update your page."],
	])("says that it merges and deletes nothing (%s)", async (_mode, status, last) => {
		api.status.mockResolvedValue(status);
		show();
		await waitFor(() => expect(client.getQueryData(["publication"])).toBeTruthy());
		await choose(
			file({
				data: {
					blocks: [BLOCK, { ...BLOCK, id: "b2" }],
					settings: { bio: "Hi" },
					contactSubmissions: messages(1).map((m) => ({
						...m,
						createdAt: new Date().toISOString(),
					})),
				},
			}),
		);
		const dialog = await question();
		expect(dialog).toHaveAccessibleDescription(
			`This file has 2 blocks, 1 setting and 1 message. Blocks, settings and social links that match are replaced by the copy in the file, and new ones are added. Messages you already have stay as they are. Nothing is deleted. You can't undo this. To keep a copy of your page as it is now, cancel and download a backup first. Images aren't in the file, so they show only if they are still on this server. Your password and saved keys aren't in it either, and stay as they are.${last}`,
		);
		const text = document.getElementById(dialog.getAttribute("aria-describedby") ?? "");
		expect(text?.querySelectorAll("p")).toHaveLength(5);
	});

	it("says that the cleanup deletes old messages again", async () => {
		show();
		await choose(file({ data: { contactSubmissions: messages(1) } }));
		const dialog = await question();
		expect(dialog).toHaveAccessibleDescription(
			expect.stringContaining(
				"Messages you already have stay as they are. Messages more than 365 days old are added, but the daily cleanup deletes them again. Keep the file if you need them. The restore itself deletes nothing.",
			),
		);
		expect(dialog).not.toHaveTextContent("Nothing is deleted.");
		// Messages replace nothing.
		expect(dialog).not.toHaveTextContent("You can't undo this");
	});

	it("says nothing of the cleanup for a message without a date, which gets today's", async () => {
		show();
		const undated = messages(1).map(({ createdAt: _, ...message }) => message);
		await choose(file({ data: { contactSubmissions: undated } }));
		const dialog = await question();
		expect(dialog).toHaveTextContent("Nothing is deleted.");
		expect(dialog).not.toHaveTextContent("daily cleanup");
	});

	it("says the page may change while it isn't known how the page is published", async () => {
		api.status.mockRejectedValue(new Error("down"));
		show();
		await choose(file({ data: { blocks: [BLOCK] } }));
		expect(await question()).toHaveAccessibleDescription(
			/ Your page may change as soon as the restore finishes\.$/,
		);
	});

	it.each([
		[
			"direct",
			501,
			/ before all the messages are restored\. Keep this tab open until it finishes\.$/,
		],
		["direct", 500, / Your page changes as soon as the restore finishes\.$/],
		["static", 501, / to update your page\. Keep this tab open until it finishes\.$/],
		["unknown", 501, / Your page may change before all .* Keep this tab open until it finishes\.$/],
	])("says when the page changes (%s, %i messages)", async (mode, amount, last) => {
		if (mode === "unknown") api.status.mockRejectedValue(new Error("down"));
		else api.status.mockResolvedValue(mode === "direct" ? DIRECT : STATIC);
		show();
		if (mode !== "unknown") {
			await waitFor(() => expect(client.getQueryData(["publication"])).toBeTruthy());
		}
		await choose(file({ data: { blocks: [BLOCK], contactSubmissions: messages(amount) } }));
		expect(await question()).toHaveAccessibleDescription(last);
	});

	it("restores a file without messages in one merge", async () => {
		show();
		await choose(file({ data: { blocks: [BLOCK] } }));
		expect(await question()).not.toHaveAccessibleDescription(/Messages/);
		await press("Restore backup");
		await waitFor(() =>
			expect(toast.success).toHaveBeenCalledWith("Backup restored", expect.anything()),
		);
		expect(sent()).toEqual([{ mode: "merge", data: { blocks: [BLOCK] } }]);
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	});

	it("sends every message, newest first, in groups of 500", async () => {
		show();
		await choose(
			file({
				data: { blocks: [BLOCK], settings: { bio: "Hi" }, contactSubmissions: messages(5001) },
			}),
		);
		await question();
		await press("Restore backup");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		const calls = sent();
		expect(calls).toHaveLength(11);
		expect(calls.every((c) => c.mode === "merge")).toBe(true);
		expect(calls.every((c) => (c.data.contactSubmissions?.length ?? 0) <= 500)).toBe(true);
		expect(calls[0]?.data).toEqual({
			blocks: [BLOCK],
			settings: { bio: "Hi" },
			contactSubmissions: expect.any(Array),
		});
		for (const call of calls.slice(1)) {
			expect(Object.keys(call.data)).toEqual(["contactSubmissions"]);
		}
		const ids = calls.flatMap((c) =>
			(c.data.contactSubmissions as unknown as { id: string }[]).map((m) => m.id),
		);
		expect(ids).toEqual(Array.from({ length: 5001 }, (_, i) => `m${5000 - i}`));
	});

	it("shows how far it is, and what is missing when a later group fails", async () => {
		show();
		await choose(file({ data: { blocks: [BLOCK], contactSubmissions: messages(1200) } }));
		const dialog = await question();
		const answers: { resolve: (v: unknown) => void; reject: (e: Error) => void }[] = [];
		api.import.mockImplementation(
			() => new Promise((resolve, reject) => answers.push({ resolve, reject })),
		);
		await press("Restore backup");
		expect(within(dialog).getByText("Restoring…")).toBeTruthy();
		expect(answers).toHaveLength(1);
		await act(async () => answers[0]?.resolve({ skipped: NOTHING_SKIPPED }));
		await within(dialog).findByText("Restoring 500 of 1,200…");
		await act(async () => answers[1]?.reject(new Error("network")));
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Couldn't restore 700 messages. Everything else is restored. Try again; nothing is added twice.",
		);
		expect(toast.success).not.toHaveBeenCalled();

		// Trying again sends the whole file.
		api.import.mockReset().mockResolvedValue({ skipped: NOTHING_SKIPPED });
		await press("Restore backup");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(sent()).toHaveLength(3);
		expect(sent()[0]?.data.blocks).toEqual([BLOCK]);
	});

	it.each([
		[1200, true],
		[500, false],
	])("asks before the tab closes while %i messages are restored: %s", async (count, isAsked) => {
		const closes = () =>
			window.dispatchEvent(new Event("beforeunload", { cancelable: true })) === true;
		const view = show();
		await choose(file({ data: { contactSubmissions: messages(count) } }));
		const dialog = await question();
		expect(dialog.textContent?.includes("Keep this tab open until it finishes.")).toBe(isAsked);
		const answers: ((value: unknown) => void)[] = [];
		api.import.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
		expect(closes()).toBe(true);
		await press("Restore backup");
		// Also once the Data page is left.
		view.unmount();
		for (let index = 0; index < Math.ceil(count / 500); index += 1) {
			await waitFor(() => expect(answers).toHaveLength(index + 1));
			expect(closes()).toBe(!isAsked);
			await act(async () => answers[index]?.({ skipped: NOTHING_SKIPPED }));
		}
		await waitFor(() => expect(closes()).toBe(true));
	});

	it("uses the singular for one message left", async () => {
		show();
		await choose(file({ data: { contactSubmissions: messages(501) } }));
		await question();
		api.import
			.mockResolvedValueOnce({ skipped: NOTHING_SKIPPED })
			.mockRejectedValueOnce(new Error("network"));
		await press("Restore backup");
		expect(await screen.findByRole("alert")).toHaveTextContent(/^Couldn't restore 1 message\. /);
	});

	it("stays open with the file after a failure, and shows no toast", async () => {
		show();
		await choose(file({ data: { blocks: [BLOCK] } }));
		const dialog = await question();
		api.import.mockRejectedValueOnce(new Error("network"));
		await press("Restore backup");
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Couldn't restore this backup. Check that it came from LinkDen, then try again.",
		);
		expect(toast.error).not.toHaveBeenCalled();
		await press("Restore backup");
		await waitFor(() => expect(api.import).toHaveBeenCalledTimes(2));
	});

	it("can be closed after 20 seconds, and still says how it ended", async () => {
		show();
		await choose(file({ data: { blocks: [BLOCK] } }));
		const dialog = await question();
		let answer = (_: unknown) => {};
		api.import.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Restore backup");
		expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
		await act(async () => vi.advanceTimersByTime(20_000));
		expect(
			within(dialog).getByText("This is taking longer than usual. It may still finish."),
		).toBeTruthy();
		await press("Close");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(button(/Restor/)).toHaveAttribute("aria-busy", "true");
		await act(async () => answer({ skipped: NOTHING_SKIPPED }));
		expect(toast.success).toHaveBeenCalledWith("Backup restored", expect.anything());
	});

	it("counts what was left out in a dialog that stays until Done", async () => {
		api.import.mockResolvedValue({
			skipped: { blocks: 1, settings: 2, socialNetworks: 0, contactSubmissions: 0 },
		});
		show();
		await choose(file({ data: { blocks: [BLOCK] } }));
		await question();
		await press("Restore backup");
		const result = await screen.findByRole("dialog", {
			name: "Backup restored, with some items left out",
		});
		expect(result).toHaveAccessibleDescription("LinkDen couldn't use these:");
		expect(
			within(result)
				.getAllByRole("listitem")
				.map((li) => li.textContent),
		).toEqual(["1 block", "2 settings"]);
		expect(toast.success).not.toHaveBeenCalled();
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await waitFor(() => expect(result.contains(document.activeElement)).toBe(true));
		fireEvent.keyDown(result, { key: "Escape" });
		expect(screen.getByRole("dialog")).toBe(result);
		await press("Done");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});
});

describe("What a restore sends", () => {
	const MB = 1024 * 1024;
	const text = (value: unknown) => file({ data: value });
	/** `n` blocks of 50,000 characters each. */
	const bigBlocks = (n: number) =>
		Array.from({ length: n }, (_, i) => ({ ...BLOCK, id: `b${i}`, config: "x".repeat(50_000) }));

	it("splits by size as well as by count, and keeps every request under 16 MB", async () => {
		const long = messages(400).map((m) => ({ ...m, message: "\u{1F43A}".repeat(2500) }));
		show();
		await choose(text({ blocks: bigBlocks(260), contactSubmissions: long }));
		await question();
		await press("Restore backup");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		const sizes = api.import.mock.calls.map(
			([input]) => new TextEncoder().encode(JSON.stringify(input)).length,
		);
		expect(sizes).toHaveLength(2);
		expect(Math.max(...sizes)).toBeLessThan(16 * MB);
		expect(sent().flatMap((c) => c.data.contactSubmissions ?? [])).toHaveLength(400);
	});

	it("sends only the fields the server knows, however large an unknown one is", async () => {
		const extra = { junk: "x".repeat(17 * MB) };
		show();
		await choose(
			text({
				blocks: [{ ...BLOCK, ...extra }],
				settings: { bio: "Hi" },
				socialNetworks: [{ slug: "github", url: "https://github.com/ada", ...extra }],
				contactSubmissions: [{ ...messages(1)[0], ...extra }],
			}),
		);
		await question();
		await press("Restore backup");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		expect(api.import).toHaveBeenCalledTimes(1);
		const [request] = sent();
		expect(JSON.stringify(request).length).toBeLessThan(MB);
		expect(JSON.stringify(request)).not.toContain("junk");
		expect(request?.data.settings).toEqual({ bio: "Hi" });
		expect(request?.data.blocks).toHaveLength(1);
		expect(request?.data.socialNetworks).toHaveLength(1);
		expect(request?.data.contactSubmissions).toHaveLength(1);
	});

	it("refuses a file whose blocks and settings are too much for one request", async () => {
		show();
		await choose(text({ blocks: bigBlocks(400) }));
		expect(button("Restore from a backup…")).toHaveAccessibleDescription(
			/The blocks and settings in this backup are over 15 MB, more than LinkDen can restore\. Choose another file\./,
		);
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	const rows = <T,>(n: number, make: (i: number) => T) =>
		Array.from({ length: n }, (_, i) => make(i));
	const blocks = (n: number) => rows(n, (i) => ({ ...BLOCK, id: `b${i}` }));
	it.each([
		["blocks", (n: number) => ({ blocks: blocks(n) }), "the most a page can hold"],
		[
			"settings",
			(n: number) => ({ settings: Object.fromEntries(rows(n, (i) => [`k${i}`, "v"])) }),
			"the most LinkDen can restore",
		],
		[
			"social links",
			(n: number) => ({
				socialNetworks: rows(n, (i) => ({ slug: `s${i}`, url: "https://example.com/a" })),
			}),
			"the most LinkDen can restore",
		],
	])("takes 500 %s, and refuses 501", async (name, make, most) => {
		show();
		await choose(text(make(501)));
		expect(button("Restore from a backup…")).toHaveAccessibleDescription(
			expect.stringContaining(
				`This backup has more than 500 ${name}, ${most}. Choose another file.`,
			),
		);
		expect(screen.queryByRole("alertdialog")).toBeNull();
		await choose(text(make(500)));
		expect(await question()).toHaveAccessibleDescription(
			expect.stringContaining(`This file has 500 ${name}.`),
		);
	});

	it.each([
		[1, "This file has 2 blocks. 1 block can't be read and is left out."],
		[500, "This file has 501 blocks. 1 block can't be read and is left out."],
	])("counts a bad row in the file, but not toward the limit (%i good)", async (n, words) => {
		show();
		await choose(text({ blocks: [...blocks(n), null] }));
		expect(await question()).toHaveAccessibleDescription(expect.stringContaining(words));
	});

	it("refuses more blocks than a page can hold", async () => {
		show();
		await choose(
			text({ blocks: Array.from({ length: 501 }, (_, i) => ({ ...BLOCK, id: `b${i}` })) }),
		);
		expect(button("Restore from a backup…")).toHaveAccessibleDescription(
			/This backup has more than 500 blocks/,
		);
	});

	it("leaves out rows the server would refuse, says so before and after, and sends the rest", async () => {
		const good = messages(600);
		const bad = { ...good[0], id: "bad", email: "not an address" };
		show();
		await choose(text({ blocks: [BLOCK, null], contactSubmissions: [...good, bad, null] }));
		expect(await question()).toHaveAccessibleDescription(
			/^This file has 2 blocks and 602 messages\. 1 block and 2 messages can't be read and are left out\. /,
		);
		await press("Restore backup");
		const result = await screen.findByRole("dialog", {
			name: "Backup restored, with some items left out",
		});
		expect(
			within(result)
				.getAllByRole("listitem")
				.map((li) => li.textContent),
		).toEqual(["1 block", "2 messages"]);
		expect(JSON.stringify(sent())).not.toContain('"bad"');
		expect(sent().flatMap((c) => c.data.contactSubmissions ?? [])).toHaveLength(600);
	});

	it("refuses a file that has one message ID twice, also far apart", async () => {
		const list = messages(501);
		show();
		await choose(text({ contactSubmissions: [...list, { ...list[0], message: "Other" }] }));
		expect(button("Restore from a backup…")).toHaveAccessibleDescription(
			/Two messages in this backup have the same ID, so LinkDen can't tell which one to keep\. Choose another file\./,
		);
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(api.import).not.toHaveBeenCalled();
	});

	it.each([
		["block ID", { blocks: [BLOCK, BLOCK] }, /Two blocks in this backup have the same ID/],
		[
			"social network",
			{
				socialNetworks: [
					{ slug: "github", url: "https://github.com/ada" },
					{ slug: "github", url: "https://github.com/bob" },
				],
			},
			/Two social links in this backup are for the same network/,
		],
	])("refuses a file that has one %s twice", async (_what, data, problem) => {
		show();
		await choose(text(data));
		expect(button("Restore from a backup…")).toHaveAccessibleDescription(problem);
		expect(api.import).not.toHaveBeenCalled();
	});

	it("refuses a file with only rows it can't read", async () => {
		show();
		await choose(text({ contactSubmissions: [null, 5] }));
		expect(button("Restore from a backup…")).toHaveAccessibleDescription(
			/This isn't a LinkDen backup/,
		);
	});

	it("names what was left out when a later group fails", async () => {
		show();
		await choose(text({ blocks: [BLOCK], contactSubmissions: messages(1200) }));
		await question();
		api.import
			.mockResolvedValueOnce({ skipped: { ...NOTHING_SKIPPED, blocks: 1, settings: 2 } })
			.mockRejectedValueOnce(new Error("network"));
		await press("Restore backup");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Couldn't restore 700 messages. LinkDen couldn't use 1 block and 2 settings. Everything else is restored. Try again; nothing is added twice.",
		);
	});

	it("says how far it is in a status line that was there from the start", async () => {
		show();
		await choose(text({ contactSubmissions: messages(1200) }));
		const dialog = await question();
		const lines = within(dialog).getAllByRole("status");
		const answers: ((v: unknown) => void)[] = [];
		api.import.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
		await press("Restore backup");
		for (const [index, words] of ["500", "1,000"].entries()) {
			await act(async () => answers[index]?.({ skipped: NOTHING_SKIPPED }));
			await waitFor(() =>
				expect(lines.map((line) => line.textContent)).toContain(
					`${words} of 1,200 messages restored`,
				),
			);
		}
		await act(async () => answers[2]?.({ skipped: NOTHING_SKIPPED }));
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
	});

	it("empties the count when a restore ends", async () => {
		show();
		const again = async () => {
			await choose(text({ contactSubmissions: messages(1200) }));
			return question();
		};
		const expectNoCount = (dialog: HTMLElement) => {
			for (const line of within(dialog).getAllByRole("status")) expect(line).toBeEmptyDOMElement();
		};
		await again();
		await press("Restore backup");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		const dialog = await again();
		expectNoCount(dialog);
		api.import
			.mockResolvedValueOnce({ skipped: NOTHING_SKIPPED })
			.mockRejectedValueOnce(new Error("network"));
		await press("Restore backup");
		await within(dialog).findByText(/^Couldn't restore 700 messages\./);
		expectNoCount(dialog);
	});

	it("keeps nothing of the file after the restore", async () => {
		show();
		const held = () =>
			JSON.stringify(
				client
					.getMutationCache()
					.getAll()
					.map((m) => m.state),
			).includes("PRIVATE");
		await choose(text({ contactSubmissions: [{ ...messages(1)[0], message: "PRIVATE" }] }));
		await question();
		expect(held()).toBe(false);
		api.import.mockRejectedValueOnce(new Error("network"));
		await press("Restore backup");
		await screen.findByRole("alert");
		await waitFor(() => expect(held()).toBe(false));
		// The question is still open, so the same file goes again.
		await press("Restore backup");
		await waitFor(() => expect(toast.success).toHaveBeenCalled());
		await waitFor(() => expect(held()).toBe(false));
		expect(sent()[1]).toEqual(sent()[0]);
	});

	it("starts nothing else while a file is read, and asks when it is", async () => {
		let read = (_: string) => {};
		const slow = new File(["x"], "a.json");
		Object.defineProperty(slow, "text", {
			value: () => new Promise((resolve) => (read = resolve)),
		});
		show();
		await choose(slow);
		for (const name of ["Delete page content…", "Reset LinkDen…", LINKSTACK]) {
			await waitFor(() =>
				expect(button(name)).toHaveAccessibleDescription("Wait until LinkDen has read the file."),
			);
			await press(name);
		}
		expect(screen.queryByRole("alertdialog")).toBeNull();
		await act(async () => read(JSON.stringify({ data: { blocks: [BLOCK] } })));
		await question();
		await press("Cancel");
		await waitFor(() => expect(button("Reset LinkDen…")).not.toHaveAttribute("aria-disabled"));
	});

	/** Another write, which runs until the function it answers with is called. */
	const startDelete = async () => {
		let end = () => {};
		const mutationFn = () => new Promise<void>((resolve) => (end = resolve));
		await act(async () => {
			void client
				.getMutationCache()
				.build(client, { mutationFn, meta: { dataWrite: "delete" } })
				.execute(undefined);
		});
		return () => act(async () => end());
	};
	it("doesn't restore over a delete that started while the question was open", async () => {
		show();
		await choose(text({ blocks: [BLOCK] }));
		const dialog = await question();
		const endDelete = await startDelete();
		// The hint under the file button, behind the question.
		await screen.findByText("Wait until the delete finishes.", { selector: "[id$=-hint]" });
		await press("Restore backup");
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Wait until the delete finishes.",
		);
		expect(api.import).not.toHaveBeenCalled();
		await endDelete();
	});

	it("doesn't take a file while a delete runs", async () => {
		show();
		const endDelete = await startDelete();
		await screen.findByText("Wait until the delete finishes.", { selector: "[id$=-hint]" });
		await choose(text({ blocks: [BLOCK] }));
		expect(button("Restore from a backup…")).toHaveAccessibleDescription(
			"Wait until the delete finishes.",
		);
		expect(screen.queryByRole("alertdialog")).toBeNull();
		await endDelete();
	});

	it("locks the import and both deletes until a closed restore has sent its last group", async () => {
		const view = show();
		await choose(text({ contactSubmissions: messages(600) }));
		const dialog = await question();
		const answers: ((v: unknown) => void)[] = [];
		api.import.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Restore backup");
		await act(async () => vi.advanceTimersByTime(20_000));
		fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		const locked = async () => {
			for (const name of ["Delete page content…", "Reset LinkDen…", LINKSTACK]) {
				expect(button(name)).toHaveAccessibleDescription("Wait until the restore finishes.");
				await press(name);
			}
			expect(screen.queryByRole("alertdialog")).toBeNull();
		};
		await locked();
		await act(async () => answers[0]?.({ skipped: NOTHING_SKIPPED }));
		await locked();
		// Another page and back.
		view.unmount();
		show();
		await locked();
		await act(async () => answers[1]?.({ skipped: NOTHING_SKIPPED }));
		await waitFor(() => expect(button("Reset LinkDen…")).not.toHaveAttribute("aria-disabled"));
		expect(toast.success).toHaveBeenCalledWith("Backup restored", expect.anything());
	});

	it("takes one file at a time", async () => {
		let read = (_: string) => {};
		const slow = new File(["x"], "a.json");
		Object.defineProperty(slow, "text", {
			value: () => new Promise((resolve) => (read = resolve)),
		});
		show();
		await choose(slow);
		expect(button(/Reading the file/)).toHaveAttribute("aria-busy", "true");
		await choose(file({ data: { blocks: [BLOCK] } }));
		await act(async () => read(JSON.stringify({ data: { settings: { bio: "Hi" } } })));
		expect(await question()).toHaveAccessibleDescription(/^This file has 1 setting\./);
	});

	it("says when a backup is too large for Restore", async () => {
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		vi.spyOn(Blob.prototype, "size", "get").mockReturnValue(64 * MB + 1);
		api.export.mockResolvedValue({ data: {} });
		show();
		await press("Download backup");
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith(
				"Backup downloaded, but it's over 64 MB, too big to restore in the editor. Keep the file, and also make a full copy of the database. The Nightly copies guide shows how.",
				expect.anything(),
			),
		);
		expect(toast.success).not.toHaveBeenCalled();
	});
});

// ─── Delete and reset ──────────────────────────────────────────────────────

const typePassword = () =>
	fireEvent.change(screen.getByLabelText("Current password"), {
		target: { value: "secret-password" },
	});

it.each([["Delete page content…"], [/^Download(?! CSV)/]])(
	"locks Reset LinkDen while a backup started with %s downloads",
	async (start) => {
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		let done: (value: unknown) => void = () => {};
		api.export.mockReturnValue(
			new Promise((resolve) => {
				done = resolve;
			}),
		);
		show();
		await press(start);
		if (typeof start === "string") {
			await press("Download a backup first");
			await press("Cancel");
		}
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await press("Reset LinkDen…");
		fireEvent.change(screen.getByLabelText("Type RESET to confirm"), {
			target: { value: "RESET" },
		});
		typePassword();
		await press("Reset LinkDen");
		expect(api.reset).not.toHaveBeenCalled();
		await act(async () => done({ version: 1 }));
		await waitFor(() => expect(button("Reset LinkDen")).toBeEnabled());
	},
);

describe.each([
	["the page button, then Delete page content", "page", "Delete page content…"],
	["the page button, then Reset LinkDen", "page", "Reset LinkDen…"],
	["Delete page content, then Reset LinkDen", "Delete page content…", "Reset LinkDen…"],
	["Reset LinkDen, then Delete page content", "Reset LinkDen…", "Delete page content…"],
])("A backup started with %s open", (_name, start, opened) => {
	it.each([
		["works", "Backup downloaded"],
		["fails", "Couldn't download the backup. Try again."],
	])("says so in the open dialog, not in a toast behind it, when it %s", async (end, words) => {
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		let settle: () => void = () => {};
		api.export.mockReturnValue(
			new Promise((resolve, reject) => {
				settle = () => (end === "works" ? resolve({ data: {} }) : reject(new Error("network")));
			}),
		);
		show();
		if (start === "page") await press("Download backup");
		else {
			await press(start);
			await press("Download a backup first");
			await press("Cancel");
			await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		}
		await press(opened);
		const dialog = await screen.findByRole("alertdialog");
		await act(async () => settle());
		await within(dialog).findByText(words);
		const again = within(dialog).getByRole("button", { name: "Download a backup first" });
		expect(again).toBeEnabled();
		// While it downloads the button has only `aria-disabled`, which `toBeEnabled` does not see.
		expect(again).not.toHaveAttribute("aria-disabled");
		expect(toast.error).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();

		// Read once: it's gone at the next opening.
		await press("Cancel");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await press(opened);
		expect(within(await screen.findByRole("alertdialog")).queryByText(words)).toBeNull();
		expect(toast.error).not.toHaveBeenCalled();
		expect(toast.success).not.toHaveBeenCalled();
	});
});

it("says in a toast how a backup ended once the delete dialog opened meanwhile is closed", async () => {
	let fail: () => void = () => {};
	api.export.mockReturnValue(
		new Promise((_resolve, reject) => {
			fail = () => reject(new Error("network"));
		}),
	);
	show();
	await press("Download backup");
	await press("Reset LinkDen…");
	await press("Cancel");
	await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
	await act(async () => fail());
	await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
});

it.each([
	["Delete page content", "DELETE", api.deleteContent],
	["Reset LinkDen", "RESET", api.reset],
])("doesn't start %s while a backup downloads", async (name, word, request) => {
	let fail: () => void = () => {};
	api.export.mockReturnValue(
		new Promise((_resolve, reject) => {
			fail = () => reject(new Error("network"));
		}),
	);
	show();
	await press("Download backup");
	await press(`${name}…`);
	fireEvent.change(screen.getByLabelText(`Type ${word} to confirm`), { target: { value: word } });
	if (word === "RESET") typePassword();
	await press(name);
	expect(request).not.toHaveBeenCalled();
	await act(async () => fail());
	await screen.findByText("Couldn't download the backup. Try again.");
	expect(request).not.toHaveBeenCalled();
});

const REST =
	" Deleting before then can leave publishing paused until you reset LinkDen, which also deletes your account.";
/** The general first sentence, and the one for a version that shows as publishing. */
const W = `If a version is publishing or being recovered, wait until it finishes, then delete.${REST}`;
const P = `LinkDen shows a version as publishing. Wait until it finishes, then delete.${REST}`;
const S =
	"If you publish a static page, this doesn't take it down. To update it, publish again after you delete.";
const R =
	"Deleting doesn't restart paused publishing. The guide linked above shows how to recover it, and what to do if a publish stopped but still shows as publishing. Recovery needs the last version LinkDen checked and found live to have the same target and public address as the interrupted one. If it doesn't, or if there is no such version, only Reset LinkDen starts publishing again.";
const N =
	"Nightly copies in your Cloudflare account can still have this data. Cloudflare deletes each one about 30 days after it's made.";
const U = "You can't undo this.";

const lists = (dialog: HTMLElement) =>
	within(dialog)
		.getAllByRole("list")
		.map((list) => [...list.querySelectorAll("li")].map((li) => li.textContent));
/** Every paragraph after the lists, in order. */
const notes = (dialog: HTMLElement) => {
	const last = within(dialog).getAllByRole("list").at(-1)?.parentElement;
	const found: string[] = [];
	for (let e = last?.nextElementSibling; e; e = e.nextElementSibling)
		found.push(e.textContent ?? "");
	return found;
};
const warning = (dialog: HTMLElement) =>
	dialog.querySelector('[data-slot="alert"] p')?.textContent ?? null;
const openDelete = async () => {
	await press("Delete page content…");
	return screen.findByRole("alertdialog", { name: "Delete page content?" });
};

function expectDeleteDialog(dialog: HTMLElement, first: string | null) {
	expect(warning(dialog)).toBe(first);
	expect(lists(dialog)).toEqual([
		[
			"All blocks",
			"All messages",
			"Old visit and click records",
			"Scheduled publishing, and any version waiting to publish",
			"All saved copies of your page, except those listed under Kept",
		],
		[
			"Your account",
			"Settings and theme",
			"Social links",
			"The saved copy of the last version LinkDen checked and found live, if there is one. It can include scheduled blocks.",
			"The saved copy of any version that is publishing or being recovered. A publish that was cut off counts as publishing for a day.",
		],
	]);
	expect(notes(dialog)).toEqual(first ? [S, R, N] : [N]);
	expect(dialog.textContent).not.toMatch(/then delete again|stays up|went live/);
}

async function expectDeleteWorks(dialog: HTMLElement) {
	const confirm = within(dialog).getByRole("button", { name: "Delete page content" });
	expect(confirm).toBeDisabled();
	fireEvent.change(within(dialog).getByLabelText("Type DELETE to confirm"), {
		target: { value: " delete " },
	});
	expect(confirm).toBeEnabled();
	await act(async () => {
		fireEvent.click(confirm);
	});
	expect(api.deleteContent).toHaveBeenCalledTimes(1);
	await waitFor(() =>
		expect(toast.success).toHaveBeenCalledWith("Page content deleted", expect.anything()),
	);
}

describe("Delete page content", () => {
	const version = { status: "published", targetId: "t", publicOrigin: "https://a.example" };
	const publishing = { ...version, status: "publishing" };
	it.each<[string, object, string | null]>([
		["never published", STATIC, W],
		["idle with a last version", { ...STATIC, current: version, lastGood: version }, W],
		["a version waiting", { ...STATIC, current: { ...version, status: "draft" } }, W],
		["publishing for the first time", { ...STATIC, current: publishing }, P],
		["publishing again", { ...STATIC, current: publishing, lastGood: version }, P],
		["recovery, no versions", { ...STATIC, recoveryRequired: true }, W],
		["recovery, same target", { ...STATIC, recoveryRequired: true, lastGood: version }, W],
		[
			"recovery, another target",
			{ ...STATIC, recoveryRequired: true, lastGood: { ...version, targetId: "x" } },
			W,
		],
		[
			"recovery, another address",
			{
				...STATIC,
				recoveryRequired: true,
				lastGood: { ...version, publicOrigin: "https://b.example" },
			},
			W,
		],
		[
			"recovery while publishing",
			{ ...STATIC, recoveryRequired: true, current: publishing, lastGood: publishing },
			W,
		],
		["status not available", { ...STATIC, available: false }, W],
		["direct mode", { ...DIRECT, current: publishing }, null],
	])("says what goes and what stays: %s", async (_name, status, first) => {
		api.status.mockResolvedValue(status);
		show();
		await waitFor(() => expect(client.getQueryData(["publication"])).toBeTruthy());
		const dialog = await openDelete();
		await waitFor(() => expect(client.isFetching({ queryKey: ["publication"] })).toBe(0));
		if (first === P) await waitFor(() => expect(warning(dialog)).toBe(P));
		expectDeleteDialog(dialog, first);
		await expectDeleteWorks(dialog);
	});

	it.each(["loading", "failed", "failed after a good answer"])(
		"warns as for a static page while the mode is not known: %s",
		async (kind) => {
			if (kind === "loading") api.status.mockReturnValue(new Promise(() => {}));
			else if (kind === "failed") api.status.mockRejectedValue(new Error("network"));
			else api.status.mockResolvedValueOnce(DIRECT).mockRejectedValue(new Error("network"));
			show();
			if (kind !== "loading") {
				await waitFor(() => expect(client.isFetching({ queryKey: ["publication"] })).toBe(0));
			}
			const dialog = await openDelete();
			await waitFor(() => expect(warning(dialog)).toBe(W));
			expectDeleteDialog(dialog, W);
			await expectDeleteWorks(dialog);
		},
	);

	it.each([
		["idle", STATIC],
		["publishing", { ...STATIC, current: publishing }],
		["recovery", { ...STATIC, recoveryRequired: true, current: publishing }],
	])("never uses an answer from before it opened: %s", async (_name, old) => {
		const minuteAgo = () => ({ updatedAt: Date.now() - 60_000 });
		client.setQueryData(["publication"], old, minuteAgo());
		let answer = { resolve: (_: unknown) => {}, reject: (_: Error) => {} };
		const hold = () =>
			api.status.mockImplementation(
				() => new Promise((resolve, reject) => (answer = { resolve, reject })),
			);
		hold();
		show();
		const dialog = await openDelete();
		expectDeleteDialog(dialog, W);
		await act(async () => answer.resolve({ ...STATIC, current: publishing }));
		await waitFor(() => expect(warning(dialog)).toBe(P));

		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		client.setQueryData(["publication"], { ...STATIC, current: publishing }, minuteAgo());
		hold();
		const again = await openDelete();
		expectDeleteDialog(again, W);
		await act(async () => answer.reject(new Error("network")));
		expectDeleteDialog(again, W);
	});

	it("loads the publishing status each time it opens", async () => {
		show();
		await waitFor(() => expect(client.isFetching({ queryKey: ["publication"] })).toBe(0));
		const before = api.status.mock.calls.length;
		await openDelete();
		expect(api.status).toHaveBeenCalledTimes(before + 1);
		await press("Cancel");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await openDelete();
		expect(api.status).toHaveBeenCalledTimes(before + 2);
	});

	it("links to the recovery steps and starts in the typed word", async () => {
		api.status.mockResolvedValue(STATIC);
		show();
		const dialog = await openDelete();
		const guide = within(dialog).getByRole("link", { name: /How to recover publishing/ });
		expect(guide.getAttribute("href")).toMatch(/\/self-hosting\/cloudflare#recover-publishing$/);
		expect(guide).toHaveAttribute("target", "_blank");
		await waitFor(() =>
			expect(within(dialog).getByLabelText("Type DELETE to confirm")).toHaveFocus(),
		);
	});

	it("stays open with the reason after a failure", async () => {
		api.deleteContent.mockRejectedValue(new Error("network"));
		show();
		const dialog = await openDelete();
		fireEvent.change(within(dialog).getByLabelText("Type DELETE to confirm"), {
			target: { value: "DELETE" },
		});
		fireEvent.click(within(dialog).getByRole("button", { name: "Delete page content" }));
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Couldn't delete the page content. Reload this page, then try again.",
		);
		expect(toast.error).not.toHaveBeenCalled();
	});
});

it("says so when the session has ended", async () => {
	api.deleteContent.mockRejectedValue({ message: "RAW", data: { httpStatus: 401 } });
	show();
	const dialog = await openDelete();
	fireEvent.change(within(dialog).getByLabelText("Type DELETE to confirm"), {
		target: { value: "DELETE" },
	});
	fireEvent.click(within(dialog).getByRole("button", { name: "Delete page content" }));
	expect(await within(dialog).findByRole("alert")).toHaveTextContent("You're signed out.");
});

describe("Reset LinkDen", () => {
	const openReset = async () => {
		await press("Reset LinkDen…");
		return screen.findByRole("alertdialog", { name: "Reset LinkDen?" });
	};
	const KEYS =
		"The backup doesn't include your account or your saved keys. Make sure you have your keys somewhere else first.";
	const PAGE =
		"If you publish a static page, this doesn't take it down. To replace it, publish again after setup.";
	const NEXT =
		"You'll be signed out and setup will start again. The daily cleanup deletes unused images once they are at least 24 hours old.";

	it.each<[string, () => void, string[]]>([
		["static", () => api.status.mockResolvedValue(STATIC), [KEYS, PAGE, NEXT, N]],
		["unknown", () => api.status.mockRejectedValue(new Error("network")), [KEYS, PAGE, NEXT, N]],
		["direct", () => api.status.mockResolvedValue(DIRECT), [KEYS, NEXT, N]],
	])("lists everything it deletes (%s mode)", async (_mode, prepare, expected) => {
		prepare();
		show();
		await waitFor(() => expect(client.isFetching({ queryKey: ["publication"] })).toBe(0));
		const dialog = await openReset();
		expect(warning(dialog)).toBeNull();
		expect(lists(dialog)).toEqual([
			[
				"Your account",
				"Blocks and messages",
				"Old visit and click records",
				"Settings and theme, including your saved keys for email, spam protection and Wallet",
				"Social links",
				"Scheduled publishing, and any version waiting to publish",
				"All saved copies of your page, including versions that never finished publishing",
				"Activity log",
			],
		]);
		expect(notes(dialog)).toEqual(expected);
	});

	it("starts setup again once everything is gone, even when signing out fails", async () => {
		api.signOut.mockRejectedValue(new Error("no session"));
		show();
		const dialog = await openReset();
		fireEvent.change(within(dialog).getByLabelText("Type RESET to confirm"), {
			target: { value: "reset " },
		});
		typePassword();
		fireEvent.click(within(dialog).getByRole("button", { name: "Reset LinkDen" }));
		await waitFor(() => expect(api.push).toHaveBeenCalledWith("/admin/setup"));
		expect(api.reset).toHaveBeenCalledWith({ password: "secret-password" });
		expect(toast.success).toHaveBeenCalledWith(
			"LinkDen was reset. Starting setup…",
			expect.anything(),
		);
	});

	it("stays open with the reason after a failure", async () => {
		api.reset.mockRejectedValue(new Error("network"));
		show();
		const dialog = await openReset();
		fireEvent.change(within(dialog).getByLabelText("Type RESET to confirm"), {
			target: { value: "RESET" },
		});
		typePassword();
		fireEvent.click(within(dialog).getByRole("button", { name: "Reset LinkDen" }));
		expect(await within(dialog).findByRole("alert")).toHaveTextContent(
			"Couldn't reset LinkDen. Reload this page, then try again.",
		);
		expect(api.push).not.toHaveBeenCalled();
	});

	it("keeps Reset LinkDen off until the password is typed, and marks a wrong one", async () => {
		// The page knows it by its text, so it is read where the API writes it.
		const source = readFileSync(
			resolve(process.cwd(), "packages/api/src/routers/danger.ts"),
			"utf8",
		);
		const wrong = /BAD_REQUEST", message: "([^"]+)"/.exec(source)?.[1] ?? "";
		expect(wrong).toBe("That isn't your current password.");
		api.reset.mockRejectedValue({ message: wrong, data: { httpStatus: 400 } });
		show();
		const dialog = await openReset();
		const confirm = within(dialog).getByRole("button", { name: "Reset LinkDen" });
		const field = within(dialog).getByLabelText("Current password");
		fireEvent.change(within(dialog).getByLabelText("Type RESET to confirm"), {
			target: { value: "RESET" },
		});
		expect(confirm).toBeDisabled();
		typePassword();
		fireEvent.click(confirm);
		await waitFor(() => expect(field).toHaveAccessibleDescription(wrong));
		expect(field).toHaveAttribute("aria-invalid", "true");
		expect(field).toHaveFocus();
		expect(within(dialog).getAllByText(wrong)).toHaveLength(1);
		expect(api.push).not.toHaveBeenCalled();

		// A second wrong try with the same text moves the focus again.
		confirm.focus();
		fireEvent.click(confirm);
		await waitFor(() => expect(api.reset).toHaveBeenCalledTimes(2));
		await waitFor(() => expect(field).toHaveFocus());
		expect(field).toHaveAccessibleDescription(wrong);

		fireEvent.change(field, { target: { value: "another" } });
		expect(field).not.toHaveAttribute("aria-invalid", "true");
		expect(within(dialog).queryByText(wrong)).toBeNull();

		// What was typed never waits for the next opening.
		fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		await openReset();
		expect(screen.getByLabelText("Current password")).toHaveValue("");
	});
});

describe.each(["Delete page content…", "Reset LinkDen…"])("%s", (name) => {
	it.each(["ok", "off", "unreadable"])("mentions nightly copies (status %s)", async (state) => {
		if (state === "unreadable") api.nightly.mockRejectedValue(new Error("bucket"));
		else api.nightly.mockResolvedValue({ ...NIGHTLY, state });
		show();
		await press(name);
		const dialog = await screen.findByRole("alertdialog");
		expect(notes(dialog).slice(-1)).toEqual([N]);
		// The dialog says it under its field, so the text must not say it again.
		expect(within(dialog).getByLabelText(/^Type \w+ to confirm$/)).toHaveAccessibleDescription(U);
		expect(dialog.textContent?.split(U)).toHaveLength(2);
	});

	it("offers a backup, says what it leaves out, and stays open afterwards", async () => {
		const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
		api.export.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ data: {} });
		show();
		await press(name);
		const dialog = await screen.findByRole("alertdialog");
		const backup = within(dialog).getByRole("button", { name: "Download a backup first" });
		expect(backup).toHaveAccessibleDescription(
			"The backup lists your images but doesn't include the image files or the saved copies of your page. Save your original images too. Before you delete, check that the backup is in your downloads.",
		);
		fireEvent.click(backup);
		await within(dialog).findByText("Couldn't download the backup. Try again.");
		expect(toast.error).not.toHaveBeenCalled();
		fireEvent.click(within(dialog).getByRole("button", { name: "Download a backup first" }));
		await within(dialog).findByText("Backup downloaded");
		expect(download).toHaveBeenCalledTimes(1);
		expect(toast.success).not.toHaveBeenCalled();
		expect(screen.getByRole("alertdialog")).toBe(dialog);
	});

	it("asks about unsaved changes first", async () => {
		api.requestDiscard.mockResolvedValue(false);
		show();
		await press(name);
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});
});
