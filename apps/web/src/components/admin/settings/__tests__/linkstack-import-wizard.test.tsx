import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ send: vi.fn(), status: vi.fn(), blocks: vi.fn() }));
const toast = vi.hoisted(() => ({
	success: vi.fn(),
	error: vi.fn(),
	info: vi.fn(),
	dismiss: vi.fn(),
}));
vi.mock("@/utils/trpc", () => ({
	trpc: {
		backup: {
			importLinkStack: {
				mutationOptions: () => ({ mutationFn: (input: unknown) => api.send(input) }),
			},
		},
		publication: {
			status: { queryOptions: () => ({ queryKey: ["publication"], queryFn: api.status }) },
		},
		blocks: { list: { queryOptions: () => ({ queryKey: ["blocks"], queryFn: api.blocks }) } },
	},
}));
vi.mock("sonner", () => ({ toast }));

import { MigrationSection } from "../migration-section";

const complete = vi.fn();
function Page() {
	const [client] = useState(
		() =>
			new QueryClient({
				defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
			}),
	);
	return (
		<QueryClientProvider client={client}>
			<MigrationSection onImportComplete={complete} />
		</QueryClientProvider>
	);
}

const link = (n: number) => ({ link: `https://example.com/${n}`, title: `Site ${n}` });
const tooMany = Array.from({ length: 501 }, (_, n) => link(n));
const EXPORT = {
	littlelink_name: "Ada",
	littlelink_description: "Bio",
	theme: "Ocean Blue",
	links: [link(1), link(2), { link: "mailto:ada@example.com", title: "Mail" }],
};
const button = (name: string) => screen.getByRole("button", { name });
const box = (name: string) => screen.getByRole("checkbox", { name });
const press = async (name: string) => {
	await act(async () => {
		fireEvent.click(button(name));
	});
};
const choose = async (content: unknown, size?: number) => {
	const file = new File(["x"], "linkstack.json", { type: "application/json" });
	const body = typeof content === "string" ? content : JSON.stringify(content);
	Object.defineProperty(file, "text", { value: async () => body });
	if (size) Object.defineProperty(file, "size", { value: size });
	await act(async () => {
		fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
			target: { files: [file] },
		});
	});
};
const start = async (content: unknown = EXPORT, size?: number) => {
	render(<Page />);
	await press("Choose a LinkStack file…");
	await screen.findByRole("dialog", { name: "Move from LinkStack" });
	await choose(content, size);
};

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});
beforeEach(() => {
	vi.clearAllMocks();
	api.send.mockReset().mockResolvedValue({ stats: { linksImported: 2, settingsUpdated: true } });
	api.status.mockReset().mockResolvedValue({ mode: "static", available: true });
	api.blocks.mockReset().mockResolvedValue([]);
});

describe("LinkStack import", () => {
	it.each([
		["not JSON", "hello", "Couldn't read that file. Choose a LinkStack export that ends in .json."],
		[
			"another file",
			{ data: {} },
			"This isn't a LinkStack export. Choose the .json file you downloaded from LinkStack.",
		],
		[
			"nothing usable",
			{ links: [{ link: "mailto:a@example.com" }], littlelink_name: null },
			"LinkDen can't use anything in this file. Choose a LinkStack export with web links, a name, a bio or a theme LinkDen has.",
		],
		[
			"only links, and too many",
			{ littlelink_name: null, links: tooMany },
			"This file has more than 500 links, the most a page can hold. Choose another file.",
		],
	])("says at the button why it can't use a file (%s)", async (_name, content, words) => {
		await start(content);
		expect(button("Choose file…")).toHaveAccessibleDescription(expect.stringContaining(words));
		expect(button("Choose file…")).toHaveFocus();
		expect(screen.getAllByRole("status").filter((s) => s.textContent === words)).toHaveLength(1);
		expect(toast.error).not.toHaveBeenCalled();
	});

	it("refuses a file over 10 MB without reading it", async () => {
		await start(EXPORT, 10 * 1024 * 1024 + 1);
		expect(button("Choose file…")).toHaveAccessibleDescription(
			expect.stringContaining("That file is over 10 MB. Choose a LinkStack export."),
		);
	});

	it("has buttons whose labels wrap before they are cut", async () => {
		render(<Page />);
		expect(button("Choose a LinkStack file…")).toHaveClass("whitespace-normal", "max-w-full");
		await press("Choose a LinkStack file…");
		expect(button("Choose file…")).toHaveClass("whitespace-normal", "max-w-full");
	});

	it("lists what is in the file and says what each choice does", async () => {
		await start();
		const dialog = await screen.findByRole("dialog", { name: "What do you want to bring over?" });
		expect(dialog).toHaveTextContent("Found in this file:");
		expect(box("Links")).toHaveAccessibleDescription(
			"2 links will be added to your page. Nothing is removed. 1 link is skipped because it isn't a web link.",
		);
		expect(box("Name and bio")).toHaveAccessibleDescription("Replaces your name and bio.");
		expect(box("Theme")).toHaveAccessibleDescription("Changes your theme to Ocean Blue.");
		expect(screen.getByRole("heading")).toHaveFocus();
	});

	it.each([
		["direct", { mode: "direct" }, "Your page changes as soon as the import finishes."],
		["static", { mode: "static" }, "Publish afterwards to update your page."],
		["not known", null, "Your page may change as soon as the import finishes."],
	])("says when the page changes: %s", async (_name, status, words) => {
		if (status) api.status.mockResolvedValue(status);
		else api.status.mockRejectedValue(new Error("down"));
		await start();
		const dialog = await screen.findByRole("dialog", { name: "What do you want to bring over?" });
		await waitFor(() =>
			expect(dialog).toHaveAccessibleDescription(
				`Nothing changes until you choose Import. ${words}`,
			),
		);
	});

	it("counts in the singular, and skips a theme LinkDen doesn't have", async () => {
		await start({ littlelink_name: null, links: [link(1)], theme: "Galaxy" });
		expect(box("Links")).toHaveAccessibleDescription(
			"1 link will be added to your page. Nothing is removed.",
		);
		expect(box("Theme")).toHaveAccessibleDescription(
			'LinkDen has no theme called "Galaxy", so this is skipped.',
		);
		expect(box("Theme")).toHaveAttribute("aria-disabled", "true");
	});

	it("doesn't offer links that don't fit on the page", async () => {
		api.blocks.mockResolvedValue(Array.from({ length: 495 }, (_, n) => ({ id: `b${n}` })));
		await start({ ...EXPORT, links: Array.from({ length: 17 }, (_, n) => link(n)) });
		await waitFor(() =>
			expect(box("Links")).toHaveAccessibleDescription(
				"Your page has 495 blocks and can hold 500, so these 17 links don't fit. Delete some blocks first.",
			),
		);
		expect(box("Links")).toHaveAttribute("aria-disabled", "true");
		expect(box("Links")).not.toBeChecked();
		await press("Import");
		expect(api.send).not.toHaveBeenCalled();
	});

	it("starts with the links only: the rest replaces what is on the page", async () => {
		api.send.mockResolvedValue({ stats: { linksImported: 2, settingsUpdated: false } });
		await start();
		expect(box("Links")).toBeChecked();
		expect(box("Name and bio")).not.toBeChecked();
		expect(box("Theme")).not.toBeChecked();
		await press("Import");
		expect(api.send).toHaveBeenCalledWith({
			data: { links: [expect.objectContaining(link(1)), expect.objectContaining(link(2))] },
			options: { importLinks: true, importProfile: false, importTheme: false },
		});
		await screen.findByRole("dialog", { name: "Import complete" });
		expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["2 links"]);
		expect(complete).toHaveBeenCalledOnce();
	});

	it("shows the text that replaces the name and bio, as it will be saved", async () => {
		await start({
			...EXPORT,
			littlelink_name: "N".repeat(60),
			littlelink_description: `<p>${"b".repeat(400)}</p>`,
		});
		const found = screen.getAllByRole("listitem").map((li) => li.textContent);
		expect(found).toContain(`Name: ${"N".repeat(50)}`);
		expect(found).toContain(`Bio: ${"b".repeat(300)}`);
		expect(box("Name and bio")).toHaveAccessibleDescription(
			"Replaces your name and bio. The name is cut to 50 characters. The bio is cut to 300 characters.",
		);
		fireEvent.click(box("Name and bio"));
		await press("Import");
		expect(api.send.mock.calls[0]?.[0].data).toMatchObject({
			littlelink_name: "N".repeat(50),
			littlelink_description: "b".repeat(300),
		});
	});

	it("asks for a choice instead of sending nothing", async () => {
		await start();
		fireEvent.click(box("Links"));
		await press("Import");
		expect(api.send).not.toHaveBeenCalled();
		expect(screen.getByRole("group")).toHaveAccessibleDescription(
			"Choose at least one thing to bring over",
		);
		expect(box("Links")).toHaveFocus();
	});

	it("waits and fails on the choices step, with the choices kept", async () => {
		let answer = { reject: (_: unknown) => {} };
		api.send.mockReturnValueOnce(new Promise((_, reject) => (answer = { reject })));
		await start();
		fireEvent.click(box("Theme"));
		await press("Import");
		expect(screen.getByText("Bringing over your LinkStack data…")).toBeTruthy();
		await act(async () =>
			answer.reject({ message: "Your page is full", data: { httpStatus: 400 } }),
		);
		expect(await screen.findByRole("alert")).toHaveTextContent("Your page is full");
		expect(toast.error).not.toHaveBeenCalled();
		expect(box("Theme")).toBeChecked();
		await press("Import");
		await screen.findByRole("dialog", { name: "Import complete" });
	});

	it("sends only what was chosen, so a file with too many links can still bring the name", async () => {
		api.send.mockResolvedValue({ stats: { linksImported: 0, settingsUpdated: true } });
		await start({
			littlelink_name: "Ada",
			links: [...tooMany, { link: "mailto:ada@example.com", title: "Mail" }],
		});
		expect(box("Links")).toHaveAttribute("aria-disabled", "true");
		expect(box("Links")).toHaveAccessibleDescription(
			"This file has more than 500 links, the most a page can hold, so its links can't be brought over.",
		);
		fireEvent.click(box("Name and bio"));
		await press("Import");
		expect(api.send).toHaveBeenCalledWith({
			data: { littlelink_name: "Ada" },
			options: { importLinks: false, importProfile: true, importTheme: false },
		});
		await screen.findByRole("dialog", { name: "Import complete" });
		expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Name"]);
	});

	it("doesn't call an import failed when no answer came", async () => {
		api.send.mockRejectedValue(new Error("network"));
		await start();
		await press("Import");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Couldn't confirm the import. Check your page for the new links before you try again.",
		);
		expect(complete).toHaveBeenCalledOnce();
	});

	it("can't start twice, and says in a toast what came over once the dialog is closed", async () => {
		let answer = (_: unknown) => {};
		api.send.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
		await start();
		fireEvent.click(box("Name and bio"));
		fireEvent.click(box("Theme"));
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Import");
		await act(async () => vi.advanceTimersByTime(20_000));
		await press("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(button("Choose a LinkStack file…")).toHaveAccessibleDescription(
			"Wait until the LinkStack import finishes.",
		);
		await press("Choose a LinkStack file…");
		expect(screen.queryByRole("dialog")).toBeNull();
		await act(async () => answer({ stats: { linksImported: 2, settingsUpdated: true } }));
		expect(toast.success).toHaveBeenCalledTimes(1);
		expect(toast.success).toHaveBeenCalledWith(
			"LinkStack import complete: 2 links, Name and bio, Theme. Publish to update your page.",
			expect.anything(),
		);
		expect(complete).toHaveBeenCalledOnce();
		await waitFor(() =>
			expect(button("Choose a LinkStack file…")).not.toHaveAttribute("aria-disabled"),
		);
	});

	it("drops a file that was still being read when the dialog closed", async () => {
		render(<Page />);
		await press("Choose a LinkStack file…");
		let read = (_: string) => {};
		const slow = new File(["x"], "a.json");
		Object.defineProperty(slow, "text", { value: () => new Promise((r) => (read = r)) });
		await act(async () => {
			fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, {
				target: { files: [slow] },
			});
		});
		await press("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await press("Choose a LinkStack file…");
		await act(async () => read(JSON.stringify(EXPORT)));
		expect(screen.getByRole("dialog", { name: "Move from LinkStack" })).toBeTruthy();
	});

	it("can be closed after 20 seconds, and a later failure raises one toast", async () => {
		let answer = { reject: (_: unknown) => {} };
		api.send.mockReturnValueOnce(new Promise((_, reject) => (answer = { reject })));
		await start();
		vi.useFakeTimers({ shouldAdvanceTime: true });
		await press("Import");
		expect(button("Close")).toBeDisabled();
		await act(async () => vi.advanceTimersByTime(20_000));
		expect(screen.getByText("This is taking longer than usual. It may still finish.")).toBeTruthy();
		await press("Close");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await act(async () => answer.reject(new Error("network")));
		expect(toast.error).toHaveBeenCalledTimes(1);
	});

	const PUBLISH = "Publish to update your page.";
	it("says to publish when only the theme came over", async () => {
		api.send.mockResolvedValue({ stats: { linksImported: 0, settingsUpdated: true } });
		await start({ littlelink_name: null, links: [], theme: "Ocean Blue" });
		fireEvent.click(box("Theme"));
		await press("Import");
		await screen.findByText(PUBLISH);
	});

	it.each([
		["direct mode", { mode: "direct", available: false }, 2],
		["static mode that can't publish", { mode: "static", available: false }, 2],
		["nothing imported", { mode: "static", available: true }, 0],
	])("doesn't say to publish: %s", async (_name, status, linksImported) => {
		api.status.mockResolvedValue(status);
		api.send.mockResolvedValue({ stats: { linksImported, settingsUpdated: false } });
		await start({ littlelink_name: null, links: [link(1), link(2)] });
		await press("Import");
		await screen.findByRole("dialog", {
			name: linksImported ? "Import complete" : "Nothing was imported",
		});
		await act(async () => {});
		expect(screen.queryByText(PUBLISH)).toBeNull();
		await press("Done");
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
	});
});
