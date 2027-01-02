import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
	settings: {} as Record<string, string>,
	publication: null as Record<string, unknown> | null,
}));
vi.mock("@/utils/trpc", () => ({
	trpc: {
		settings: {
			getAll: {
				queryOptions: () => ({ queryKey: ["s"], queryFn: async () => server.settings }),
			},
		},
		publication: {
			status: {
				queryOptions: () => ({
					queryKey: ["p"],
					queryFn: async () => {
						if (!server.publication) throw new Error("no answer");
						return server.publication;
					},
				}),
			},
		},
	},
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Its own test covers it; here it stands for the one field that loads later.
vi.mock("../icon-picker", () => ({
	IconPicker: ({ id }: { id: string }) => (
		<button type="button" id={id}>
			icon
		</button>
	),
}));
// The cropper needs a real canvas; stand in a dialog that confirms straight away.
vi.mock("../../image-crop-dialog", () => ({
	ImageCropDialog: ({ open, onConfirm }: { open: boolean; onConfirm: (file: File) => void }) =>
		open ? (
			<button type="button" onClick={() => onConfirm(new File(["x"], "crop.webp"))}>
				confirm crop
			</button>
		) : null,
}));

import { BlockEditPanel } from "../block-edit-panel";
import { scheduleZoneText } from "../block-schedule";
import type { Block } from "../builder-constants";

const DIRECT = { mode: "direct", available: false, scheduler: { configured: false } };
const STATIC = { mode: "static", available: true, scheduler: { configured: true } };
const ON = { contact_form_enabled: "true", vcard_enabled: "true" };

const makeBlock = (patch: Partial<Block> = {}): Block =>
	({
		id: "a",
		type: "link",
		title: "Portfolio",
		url: "https://example.com",
		icon: null,
		embedType: null,
		embedUrl: null,
		socialIcons: null,
		isEnabled: true,
		position: 0,
		status: "published",
		scheduledStart: null,
		scheduledEnd: null,
		config: "{}",
		createdAt: new Date(0),
		updatedAt: new Date(0),
		...patch,
	}) as Block;

function open(patch: Partial<Block> = {}) {
	const block = makeBlock(patch);
	const onSave = vi.fn().mockResolvedValue({ status: "saved" });
	const onClose = vi.fn();
	const onChange = vi.fn();
	const onRebase = vi.fn();
	const onDelete = vi.fn();
	render(
		<QueryClientProvider client={new QueryClient()}>
			<BlockEditPanel
				block={block}
				savedBlock={block}
				onClose={onClose}
				onSave={onSave}
				onChange={onChange}
				onRebase={onRebase}
				onDelete={onDelete}
				isSaving={false}
			/>
		</QueryClientProvider>,
	);
	return { block, onSave, onClose, onChange, onRebase, onDelete };
}
const withConfig = (config: Record<string, unknown>, patch: Partial<Block> = {}) =>
	open({ ...patch, config: JSON.stringify(config) });

const field = (name: string | RegExp) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string | RegExp, value: string) =>
	fireEvent.change(field(name), { target: { value } });
const saveButton = () => screen.getByRole("button", { name: "Save changes" });
const save = () => fireEvent.click(saveButton());
const group = (name: RegExp) => screen.getByRole("button", { name });
const isOpen = (name: RegExp) => group(name).getAttribute("aria-expanded") === "true";
const footer = () => document.querySelector("[data-save-surface]")?.textContent ?? "";
const lastRequest = (onSave: ReturnType<typeof vi.fn>) => onSave.mock.lastCall?.[1];
/** Also longer than an editor that was taken away is remembered. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 120)));
/** Keeps the next save waiting for the answer given here. */
function hold(onSave: ReturnType<typeof vi.fn>) {
	let answer = (_: unknown) => {};
	onSave.mockReturnValueOnce(
		new Promise((resolve) => {
			answer = resolve;
		}),
	);
	return (result: unknown) => act(async () => answer(result));
}
const DESCRIPTION = "Description (optional)";
const ADVANCED = "Block settings as JSON";

/** Every label and named group on screen, top to bottom. */
const labels = () =>
	[...document.querySelectorAll("[data-block-editor] :is(label, span[id$='-label'], legend)")].map(
		(node) => node.textContent?.trim(),
	);

beforeEach(() => {
	server.settings = { ...ON };
	server.publication = DIRECT;
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: query.includes("1024"),
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	URL.createObjectURL = vi.fn(() => "blob:local");
	URL.revokeObjectURL = vi.fn();
	// jsdom has no layout; the panel scrolls every focused field into view.
	Element.prototype.scrollIntoView = vi.fn();
	Element.prototype.getAnimations ??= () => [];
});
afterEach(async () => {
	cleanup();
	await settle();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("BlockEditPanel saving", { timeout: 30_000 }, () => {
	it("saves with Enter in a one-line field and with Cmd or Ctrl+S, not with Enter in a text area", async () => {
		const { onSave } = open({ type: "text", config: '{"body":"Hello"}' });
		onSave.mockResolvedValue({ status: "failed", failure: failed });
		type("Text", "Hello there");
		fireEvent.keyDown(field("Text"), { key: "Enter" });
		expect(onSave).not.toHaveBeenCalled();

		fireEvent.keyDown(field(/^Title/), { key: "Enter" });
		await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
		await settle();
		fireEvent.keyDown(field(/^Title/), { key: "s", ctrlKey: true });
		await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
	});

	it.each([
		["link", DESCRIPTION],
		["connect", "Thank-you text"],
		["image", "Description for people who can't see it"],
		["image", "Caption (optional)"],
	])("wraps a sentence of a %s block (%s) and still saves with Enter", async (kind, label) => {
		const { onSave } = open({ type: kind });
		expect(field(label).tagName).toBe("TEXTAREA");
		expect(field(label).getAttribute("enterkeyhint")).toBe("done");
		type(label, "One\ntwo");
		expect(field(label).value).toBe("One two");
		// A line break pasted before " world": the caret stays behind the pasted text.
		fireEvent.change(field(label), {
			target: { value: "hello A\nB world", selectionEnd: 9 },
		});
		expect(field(label).value).toBe("hello A B world");
		expect(field(label).selectionStart).toBe(9);
		fireEvent.keyDown(field(label), { key: "Enter" });
		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
	});

	it("names the phone's key after what Enter does", () => {
		open({ type: "text" });
		expect(field(/^Title/).getAttribute("enterkeyhint")).toBe("done");
		// Here it makes a new line.
		expect(field("Text").getAttribute("enterkeyhint")).toBeNull();
	});

	it("sends the edited fields with their old values, then closes", async () => {
		const { onSave, onClose } = open();
		type("Title (optional)", "Work");
		save();
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(lastRequest(onSave)).toEqual({
			changes: { title: "Work" },
			base: { title: "Portfolio" },
		});
	});

	it("sends no fields for a block without edits and lets the page answer", async () => {
		const { onSave, onClose } = open({ status: "draft" });
		save();
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(lastRequest(onSave)).toEqual({ changes: {}, base: {} });
	});

	it("stays open with what was typed while the save ran", async () => {
		const { onSave, onClose, onRebase } = open();
		const answer = hold(onSave);
		type("Title (optional)", "Work");
		save();
		type("Title (optional)", "Work 2");
		await answer({ status: "saved" });
		expect(onClose).not.toHaveBeenCalled();
		expect(field("Title (optional)").value).toBe("Work 2");
		expect(onRebase.mock.lastCall?.[0].title).toBe("Work");
		save();
		await waitFor(() => expect(lastRequest(onSave).base).toEqual({ title: "Work" }));
	});

	it("goes on from the stored row, which the server may have changed", async () => {
		const { block, onSave, onClose } = open();
		const answer = hold(onSave);
		type("Title (optional)", "<b>B</b>");
		save();
		type("Address", "https://later.example");
		await answer({ status: "saved", block: { ...block, title: "B" } });
		expect(onClose).not.toHaveBeenCalled();
		expect(field("Title (optional)").value).toBe("B");
		expect(field("Address").value).toBe("https://later.example");
		const next = hold(onSave);
		type("Title (optional)", "C");
		save();
		expect(lastRequest(onSave).base).toEqual({ title: "B", url: "https://example.com" });
		// Nothing typed since: another stored title alone keeps nobody here.
		await next({ status: "saved", block: { ...block, title: "c" } });
		expect(onClose).toHaveBeenCalledOnce();
	});

	it("does nothing with an answer for an editor that was closed", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			vi.spyOn(window, "confirm").mockReturnValue(true);
			const { block, onSave, onClose, onRebase } = open();
			const answer = hold(onSave);
			type("Title (optional)", "Work");
			save();
			act(() => vi.advanceTimersByTime(20_000));
			await act(async () => {
				fireEvent.keyDown(field("Title (optional)"), { key: "Escape" });
			});
			expect(onClose).toHaveBeenCalledOnce();
			await answer({ status: "conflict", newest: { ...block, title: "Work" } });
			expect(onRebase).not.toHaveBeenCalled();
			expect(onSave).toHaveBeenCalledOnce();
			expect(onClose).toHaveBeenCalledOnce();
		} finally {
			vi.useRealTimers();
		}
	});

	/** A page that can give the panel other props later. */
	function mount(first: { block: Block; savedBlock: Block }) {
		const onSave = vi.fn().mockResolvedValue({ status: "saved" });
		const client = new QueryClient();
		const page = (props: typeof first) => (
			<QueryClientProvider client={client}>
				<BlockEditPanel {...props} onSave={onSave} onClose={() => {}} isSaving={false} />
			</QueryClientProvider>
		);
		const { rerender } = render(page(first));
		return { onSave, show: (props: typeof first) => rerender(page(props)) };
	}

	it("takes a copy of savedBlock for the same block, and keeps the text for another version", async () => {
		const block = makeBlock();
		const { onSave, show } = mount({ block, savedBlock: block });
		type("Title (optional)", "Work");
		show({ block, savedBlock: { ...block } });
		type("Title (optional)", "Work 2");
		show({ block, savedBlock: { ...block } });
		expect(field("Title (optional)").value).toBe("Work 2");
		show({ block, savedBlock: { ...block, title: "Elsewhere" } });
		expect(field("Title (optional)").value).toBe("Work 2");
		save();
		await waitFor(() => expect(lastRequest(onSave).base).toEqual({ title: "Elsewhere" }));
	});

	it("does not loop when every render passes a copy of savedBlock", () => {
		const block = makeBlock();
		let renders = 0;
		function Page() {
			const [edits, setEdits] = useState<Partial<Block> | null>(null);
			renders++;
			return (
				<BlockEditPanel
					block={{ ...block, ...edits }}
					savedBlock={{ ...block }}
					onChange={setEdits}
					onSave={() => {}}
					onClose={() => {}}
					isSaving={false}
				/>
			);
		}
		render(
			<QueryClientProvider client={new QueryClient()}>
				<Page />
			</QueryClientProvider>,
		);
		type("Title (optional)", "Work");
		type("Title (optional)", "Work 2");
		expect(field("Title (optional)").value).toBe("Work 2");
		expect(renders).toBeLessThan(10);
	});

	it("starts afresh for another block", async () => {
		const block = makeBlock();
		const other = makeBlock({ id: "b", title: "Shop" });
		const { onSave, show } = mount({ block, savedBlock: block });
		type("Title (optional)", "Work");
		show({ block: other, savedBlock: other });
		expect(field("Title (optional)").value).toBe("Shop");
		type("Title (optional)", "Shop 2");
		save();
		await waitFor(() => expect(lastRequest(onSave).base).toEqual({ title: "Shop" }));
	});

	const failed = { text: "Couldn't save. Check your connection.", canRetry: true, signIn: false };
	it("shows a failure in the footer and keeps the text", async () => {
		const { onSave, onClose } = open();
		onSave.mockResolvedValueOnce({ status: "failed", failure: failed });
		type("Title (optional)", "Work");
		save();
		fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(onSave).toHaveBeenCalledTimes(2);
	});

	it("turns a thrown error into the same failure", async () => {
		const { onSave } = open();
		onSave.mockRejectedValue(new Error("boom"));
		type("Title (optional)", "Work");
		save();
		expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
		expect(footer()).toContain("Couldn't save.");
		expect(footer()).not.toContain("boom");
	});

	it("offers only Discard once the block is deleted elsewhere", async () => {
		const { onSave } = open();
		onSave.mockResolvedValue({ status: "deleted" });
		type("Title (optional)", "Work");
		save();
		await waitFor(() =>
			expect(footer()).toContain(
				"Couldn't save. This block was deleted in another tab or on another device. Copy any text you want to keep, then choose Discard.",
			),
		);
		expect(
			within(document.querySelector<HTMLElement>("[data-save-surface]")!)
				.getAllByRole("button")
				.map((button) => button.textContent),
		).toEqual(["Discard"]);
		fireEvent.keyDown(field("Title (optional)"), { key: "Enter" });
		expect(onSave).toHaveBeenCalledOnce();
	});

	it("works with a page that answers nothing", async () => {
		const { onSave, onClose } = open();
		onSave.mockReturnValue(undefined);
		type("Title (optional)", "Work");
		save();
		await settle();
		expect(onSave.mock.lastCall?.[0]).toMatchObject({ id: "a", title: "Work", config: "{}" });
		expect(onClose).not.toHaveBeenCalled();
	});
});

describe("BlockEditPanel conflicts", { timeout: 30_000 }, () => {
	async function conflict() {
		const view = open({ config: '{"description":"old"}' });
		const newest = makeBlock({
			title: "Theirs",
			url: "https://theirs.example",
			config: '{"description":"theirs"}',
		});
		view.onSave.mockResolvedValueOnce({ status: "conflict", newest });
		type("Title (optional)", "Mine");
		save();
		await screen.findByRole("alertdialog", { name: "This block changed somewhere else" });
		return { ...view, newest };
	}
	const answer = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
	/** The next question is open. The one just answered stays in the page while it closes. */
	const askedAgain = () =>
		waitFor(() => expect(screen.getByRole("alertdialog").hasAttribute("data-open")).toBe(true));

	it("keeps everything with Keep editing and asks again on the next save", async () => {
		const { onSave, newest } = await conflict();
		answer("Keep editing");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		expect(field("Title (optional)").value).toBe("Mine");
		onSave.mockResolvedValueOnce({ status: "conflict", newest });
		save();
		expect(await screen.findByRole("alertdialog")).toBeTruthy();
		expect(lastRequest(onSave).base).toEqual({ title: "Portfolio" });
	});

	it("replaces only the fields edited here with Save my version", async () => {
		const { onSave, onClose, onRebase, newest } = await conflict();
		answer("Save my version");
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(lastRequest(onSave)).toEqual({ changes: { title: "Mine" }, base: { title: "Theirs" } });
		expect(onRebase).toHaveBeenCalledWith(newest);
	});

	it("shows the other version with Undo, until the next edit", async () => {
		const { onSave } = await conflict();
		answer("Use the other version");
		expect(field("Title (optional)").value).toBe("Theirs");
		expect(field(DESCRIPTION).value).toBe("theirs");
		expect(footer()).toContain("Showing the other version.");

		const undo = screen.getByRole("button", { name: "Undo" });
		act(() => undo.focus());
		fireEvent.click(undo);
		// The button went away with its line.
		expect(document.activeElement).toBe(saveButton());
		expect(field("Title (optional)").value).toBe("Mine");
		expect(field("Address").value).toBe("https://theirs.example");
		expect(footer()).not.toContain("Showing the other version.");
		onSave.mockResolvedValueOnce({
			status: "conflict",
			newest: makeBlock({ title: "Theirs again" }),
		});
		save();
		await askedAgain();
		answer("Use the other version");
		expect(footer()).toContain("Showing the other version.");
		// Leaving a field that is fine is not an edit.
		fireEvent.blur(field("Title (optional)"));
		expect(footer()).toContain("Showing the other version.");
		type("Title (optional)", "Another");
		expect(footer()).not.toContain("Showing the other version.");
	});

	it("does not ask when both places saved the same", async () => {
		const { onSave, onClose } = open();
		onSave.mockResolvedValueOnce({ status: "conflict", newest: makeBlock({ title: "Same" }) });
		type("Title (optional)", "Same");
		save();
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(lastRequest(onSave)).toEqual({ changes: {}, base: {} });
	});

	it("keeps what was typed while a save ran that both places agree on", async () => {
		const { onSave, onClose, onRebase } = open();
		const reply = hold(onSave);
		type("Title (optional)", "B");
		save();
		type("Title (optional)", "C");
		const newest = makeBlock({ title: "B", url: "https://other.example" });
		await reply({ status: "conflict", newest });
		await settle();
		expect(field("Title (optional)").value).toBe("C");
		expect(field("Address").value).toBe("https://other.example");
		expect(onRebase).toHaveBeenCalledWith(newest);
		expect(onSave).toHaveBeenCalledOnce();
		expect(onClose).not.toHaveBeenCalled();
		save();
		await waitFor(() =>
			expect(lastRequest(onSave)).toEqual({ changes: { title: "C" }, base: { title: "B" } }),
		);
	});

	it("names the fields changed in both places", async () => {
		await conflict();
		expect(screen.getByRole("alertdialog").textContent).toContain("Changed in both places: Title.");
	});

	it("merges the links of a contact card, also after a second conflict and Undo", async () => {
		const card = (label: string, url: string) =>
			JSON.stringify({ urls: [{ label, url: `https://${url}.example` }] });
		const { onSave } = open({ type: "vcard", config: card("A", "a") });
		const newest = (url: string) => makeBlock({ type: "vcard", config: card("A", url) });
		type("Link 1 label", "Mine");
		onSave.mockResolvedValueOnce({ status: "conflict", newest: newest("b") });
		save();
		await screen.findByRole("alertdialog");
		onSave.mockResolvedValueOnce({ status: "conflict", newest: newest("c") });
		answer("Save my version");
		await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
		expect(JSON.parse(lastRequest(onSave).changes.config)).toEqual(JSON.parse(card("Mine", "b")));
		await askedAgain();
		answer("Use the other version");
		expect(field("Link 1 label").value).toBe("A");
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		expect(field("Link 1 label").value).toBe("Mine");
		expect(field("Link 1 address").value).toBe("https://c.example");
	});

	it("says that the whole list of links is kept, only when the lists can't be combined", async () => {
		const card = (hosts: string[]) =>
			JSON.stringify({
				urls: hosts.map((host) => ({ label: host, url: `https://${host}.example` })),
			});
		const newest = (hosts: string[]) => makeBlock({ type: "vcard", config: card(hosts) });
		const { onSave } = open({ type: "vcard", config: card(["a", "b"]) });
		type("Link 1 label", "Mine");
		onSave.mockResolvedValueOnce({ status: "conflict", newest: newest(["a", "b", "c"]) });
		save();
		expect((await screen.findByRole("alertdialog")).textContent).not.toContain("whole list");
		answer("Keep editing");
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		onSave.mockResolvedValueOnce({ status: "conflict", newest: newest(["a"]) });
		save();
		expect((await screen.findByRole("alertdialog")).textContent).toContain("whole list");
	});
});

describe("BlockEditPanel closing", { timeout: 30_000 }, () => {
	it("asks on Escape from the busy Save button once the save is slow", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		try {
			const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
			const { onSave, onClose } = open();
			const answer = hold(onSave);
			type("Title (optional)", "Work");
			const button = saveButton();
			button.focus();
			save();
			fireEvent.keyDown(button, { key: "Escape" });
			await act(() => vi.advanceTimersByTimeAsync(20_500));
			expect(confirm).not.toHaveBeenCalled();
			fireEvent.keyDown(button, { key: "Escape" });
			await act(() => vi.advanceTimersByTimeAsync(10));
			expect(confirm).toHaveBeenCalledOnce();
			expect(onClose).not.toHaveBeenCalled();
			await answer({
				status: "failed",
				failure: { text: "Couldn't save.", canRetry: true, signIn: false },
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it("closes at once without edits", async () => {
		const confirm = vi.spyOn(window, "confirm");
		const { onClose } = open();
		fireEvent.keyDown(field("Title (optional)"), { key: "Escape" });
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(confirm).not.toHaveBeenCalled();
	});

	it.each([
		["Escape", () => fireEvent.keyDown(field("Title (optional)"), { key: "Escape" })],
		["Back to blocks", () => fireEvent.click(screen.getByRole("button", { name: /^Back to/ }))],
		["Discard", () => fireEvent.click(screen.getByRole("button", { name: "Discard" }))],
		["browser Back", () => act(() => window.history.back())],
	])("asks once before %s drops edits", async (_, leave) => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		const { onClose } = open();
		type("Title (optional)", "Work");
		leave();
		await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
		await settle();
		expect(onClose).not.toHaveBeenCalled();
		expect(field("Title (optional)").value).toBe("Work");

		confirm.mockReturnValue(true);
		leave();
		await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
		expect(confirm).toHaveBeenCalledTimes(2);
	});

	it.each([
		["Escape", () => fireEvent.keyDown(field("Title (optional)"), { key: "Escape" })],
		["Back to blocks", () => fireEvent.click(screen.getByRole("button", { name: /^Back to/ }))],
		["browser Back", () => act(() => window.history.back())],
	])("%s waits while a save runs", async (_, leave) => {
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		const { onSave, onClose } = open();
		const answer = hold(onSave);
		type("Title (optional)", "Work");
		save();
		leave();
		await settle();
		expect(confirm).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		await answer({
			status: "failed",
			failure: { text: "Couldn't save.", canRetry: true, signIn: false },
		});
		leave();
		await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
	});
});

describe("BlockEditPanel errors", { timeout: 30_000 }, () => {
	it("completes a bare address, and refuses a wrong one with its text kept", async () => {
		const { onSave } = open();
		type("Address", "example.org");
		fireEvent.blur(field("Address"));
		expect(field("Address").value).toBe("https://example.org");

		type("Address", "not a url");
		// Saved from another field, without leaving this one.
		save();
		await waitFor(() => expect(document.activeElement).toBe(field("Address")));
		expect(field("Address").value).toBe("not a url");
		expect(screen.getByText("Enter a web address, like https://example.com")).toBeTruthy();
		expect(footer()).toContain("1 field needs fixing");
		expect(onSave).not.toHaveBeenCalled();

		type("Address", "example.net");
		save();
		await waitFor(() =>
			expect(lastRequest(onSave).changes).toEqual({ url: "https://example.net" }),
		);
	});

	it.each([
		["image", "Link (optional)", {}],
		["embed", "Link to the video, playlist or page", {}],
		["location", "Your own link", { linkType: "custom" }],
		["vcard", "Link 1 address", { urls: [{ label: "", url: "" }] }],
	])("completes the address of a %s block too", (kind, label, config) => {
		withConfig(config, { type: kind });
		type(label, "example.org/a");
		fireEvent.blur(field(label));
		expect(field(label).value).toBe("https://example.org/a");
	});

	it.each([
		["link", "Address", "example.com/fixed", {}],
		["image", "Link (optional)", "example.com/fixed", {}],
		["embed", "Link to the video, playlist or page", "youtu.be/dQw4w9WgXcQ", {}],
		["location", "Your own link", "example.com/fixed", { linkType: "custom" }],
		["vcard", "Link 1 address", "example.com/fixed", { urls: [{ label: "", url: "" }] }],
	])(
		"takes the error of a %s block away as soon as Save would accept the address",
		async (kind, label, address, config) => {
			withConfig(config, { type: kind, embedType: kind === "embed" ? "youtube" : null });
			type(label, "nope");
			save();
			await waitFor(() => expect(field(label).getAttribute("aria-invalid")).toBe("true"));
			type(label, address);
			expect(field(label).getAttribute("aria-invalid")).not.toBe("true");
			expect(footer()).not.toMatch(/needs fixing/);
			// What was typed stays until the person leaves the field.
			expect(field(label).value).toBe(address);
		},
	);

	const LOGIN = "https://user:secret@example.com/x";
	it.each([
		["link", "Address", { url: LOGIN }],
		["image", "Link (optional)", { url: LOGIN }],
		[
			"embed",
			"Link to the video, playlist or page",
			{ url: null, embedType: "custom", embedUrl: LOGIN },
		],
		[
			"location",
			"Your own link",
			{ url: null, config: JSON.stringify({ linkType: "custom", customLinkUrl: LOGIN }) },
		],
		[
			"vcard",
			"Link 1 address",
			{ url: null, config: JSON.stringify({ urls: [{ label: "", url: LOGIN }] }) },
		],
	])(
		"explains a saved address with a sign-in name in a %s block, and saves a new title",
		async (kind, label, patch) => {
			const { onSave } = open({ type: kind, ...patch });
			const described = () =>
				(field(label).getAttribute("aria-describedby") ?? "")
					.split(" ")
					.map((id) => document.getElementById(id)?.textContent)
					.join(" ");
			const hint =
				"Visitors get this link without the sign-in name and password. The saved address stays until you change it.";
			expect(described()).toContain(hint);

			type(label, "https://other:secret@example.com");
			fireEvent.blur(field(label));
			expect(described()).toContain("Take out the part before the @ in this link.");
			expect(described()).not.toContain(hint);
			save();
			expect(onSave).not.toHaveBeenCalled();

			type(label, LOGIN);
			type(/^Title/, "Work");
			save();
			await waitFor(() => expect(lastRequest(onSave)?.changes).toEqual({ title: "Work" }));
		},
	);

	it("stops a new embed address at the field when another field has it saved", async () => {
		const { onSave } = open({
			type: "embed",
			url: LOGIN,
			embedType: "custom",
			embedUrl: "https://example.com",
			config: JSON.stringify({ photo: LOGIN }),
		});
		type("Link to the video, playlist or page", LOGIN);
		save();
		expect(screen.getByText("Take out the part before the @ in this link.")).toBeTruthy();
		expect(onSave).not.toHaveBeenCalled();
	});

	/** jsdom has no `badInput`: a browser gives it, with the value "", while a part is missing. */
	const erase = (name: string, badInput = true) => {
		Object.defineProperty(field(name), "validity", { configurable: true, value: { badInput } });
		if (field(name).value) type(name, "");
		fireEvent.keyUp(field(name));
	};
	const UNFINISHED = "Enter the whole date and time, or clear it.";
	const TIMES = { scheduledStart: new Date(2027, 0, 2, 9), scheduledEnd: new Date(2027, 0, 3, 9) };

	it.each([
		["Starts", "edit-start", TIMES],
		["Ends", "edit-end", TIMES],
		["Starts", "edit-start", {}],
		["Ends", "edit-end", {}],
	])("never saves an unfinished %s as none (%s)", async (label, id, times) => {
		const { onSave } = open(times);
		fireEvent.click(group(/^Schedule/));
		erase(label);
		type("Title (optional)", "Work");
		fireEvent.click(group(/^Schedule/));
		save();
		await waitFor(() => expect(document.activeElement?.id).toBe(id));
		expect(isOpen(/^Schedule/)).toBe(true);
		expect(onSave).not.toHaveBeenCalled();
		expect(field(label).getAttribute("aria-invalid")).toBe("true");
		const described = field(label).getAttribute("aria-describedby")?.split(" ") ?? [];
		expect(described.map((part) => document.getElementById(part)?.textContent)).toContain(
			UNFINISHED,
		);
		fireEvent.click(screen.getByRole("button", { name: "Clear schedule" }));
		erase(label, false);
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
		expect(lastRequest(onSave).changes).toEqual({
			title: "Work",
			...("scheduledEnd" in times && { scheduledStart: null, scheduledEnd: null }),
		});
	});

	it("reads out an unfinished time when the field is left", async () => {
		open(TIMES);
		fireEvent.click(group(/^Schedule/));
		erase("Ends");
		fireEvent.blur(field("Ends"));
		await waitFor(() =>
			expect(document.querySelector('[data-save-surface] [role="status"]')?.textContent).toBe(
				`Ends: ${UNFINISHED}`,
			),
		);
	});

	it("keeps focus in the field while Clear schedule is pressed, so no error moves the button", () => {
		open(TIMES);
		fireEvent.click(group(/^Schedule/));
		erase("Ends");
		field("Ends").focus();
		const clear = screen.getByRole("button", { name: "Clear schedule" });
		// False: the press does not move focus.
		expect(fireEvent.mouseDown(clear)).toBe(false);
		fireEvent.mouseUp(clear);
		fireEvent.click(clear);
		expect(field("Starts").value).toBe("");
		expect(field("Ends").value).toBe("");
		expect(document.activeElement).toBe(field("Starts"));
	});

	it("brings the stored time back with Undo in the place of an unfinished one", async () => {
		const { block, onSave } = open(TIMES);
		fireEvent.click(group(/^Schedule/));
		const reply = hold(onSave);
		type("Title (optional)", "Mine");
		save();
		erase("Ends");
		await reply({ status: "conflict", newest: { ...block, title: "Theirs" } });
		await screen.findByRole("alertdialog");
		fireEvent.click(screen.getByRole("button", { name: "Use the other version" }));
		expect(field("Ends").value).toBe("2027-01-03T09:00");
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		await waitFor(() => expect(field("Title (optional)").value).toBe("Mine"));
		expect(field("Ends").value).toBe("2027-01-03T09:00");
	});

	it("asks for a service at its field before an embed address is saved", async () => {
		const { onSave } = open({ type: "embed", url: null });
		type("Link to the video, playlist or page", "https://example.com/player");
		save();
		await waitFor(() => expect(document.activeElement?.id).toBe("edit-embed-type"));
		expect(screen.getByText("Choose a service for this link.")).toBeTruthy();
		expect(onSave).not.toHaveBeenCalled();
	});

	it.each([
		[null, "youtube"],
		["custom", undefined],
	])("picks the service from the link when it was %s", async (embedType, sent) => {
		const { onSave } = open({ type: "embed", url: null, embedType });
		type("Link to the video, playlist or page", "https://youtu.be/dQw4w9WgXcQ");
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
		// Only edited fields are in the request: Custom never changes by itself.
		expect(lastRequest(onSave).changes.embedType).toBe(sent);
	});

	it("follows the link to another service, and keeps the service for a link nobody knows", async () => {
		const { onSave } = open({ type: "embed", url: null });
		const link = "Link to the video, playlist or page";
		type(link, "https://youtu.be/dQw4w9WgXcQ");
		type(link, "https://example.com/player");
		expect(screen.getByRole("combobox", { name: "Service" }).textContent).toContain("YouTube");
		type(link, "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
		expect(lastRequest(onSave).changes.embedType).toBe("spotify");
	});

	it.each([
		["leaves it behind", false, ""],
		["Undo brings it back", true, "nope nope"],
	])("a wrong map link and Use the other version: %s", async (_, undoes, value) => {
		const { onSave } = withConfig({ linkType: "custom" }, { type: "location", url: null });
		const choose = async (name: string) => {
			fireEvent.keyDown(screen.getByRole("combobox", { name: "Map" }), { key: "ArrowDown" });
			fireEvent.keyDown(await screen.findByRole("option", { name }), { key: "Enter" });
			await waitFor(() => expect(screen.queryAllByRole("option")).toHaveLength(0));
		};
		type("Your own link", "nope nope");
		await choose("Google");
		type(/^Title/, "Mine");
		const config = '{"linkType":"google"}';
		onSave.mockResolvedValueOnce({
			status: "conflict",
			newest: makeBlock({ type: "location", url: null, title: "Theirs", config }),
		});
		save();
		await screen.findByRole("alertdialog");
		fireEvent.click(screen.getByRole("button", { name: "Use the other version" }));
		await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
		if (undoes) fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		await choose("Your own link");
		expect(field("Your own link").value).toBe(value);
	});

	it("says that the fields are locked, and gives the feature notice its role", async () => {
		server.settings = { ...ON, contact_form_enabled: "false" };
		open({ type: "connect", url: null });
		expect((await screen.findByRole("note")).textContent).toContain("Messages are off");
		fireEvent.click(group(/^Advanced/));
		type(ADVANCED, "{");
		fireEvent.blur(field(ADVANCED));
		await waitFor(() =>
			expect(
				screen.getByText(/^The fields below are locked/).closest("[role=status]"),
			).toBeTruthy(),
		);
	});

	it("keeps a time typed while a save ran, also when it is none yet", async () => {
		const { block, onSave, onClose } = open();
		fireEvent.click(group(/^Schedule/));
		const answer = hold(onSave);
		type("Title (optional)", "Work");
		save();
		type("Ends", "10000-01-01T11:00");
		await answer({ status: "saved", block: { ...block, title: "Work" } });
		expect(onClose).not.toHaveBeenCalled();
		expect(field("Ends").value).toBe("10000-01-01T11:00");
	});

	it.each(["Save my version", "Undo"])("keeps a time that is none yet through %s", async (way) => {
		const { block, onSave } = open();
		fireEvent.click(group(/^Schedule/));
		const reply = hold(onSave);
		type("Title (optional)", "Mine");
		save();
		type("Ends", "10000-01-01T11:00");
		await reply({ status: "conflict", newest: { ...block, title: "Theirs" } });
		await screen.findByRole("alertdialog");
		const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
		if (way === "Undo") {
			press("Use the other version");
			expect(field("Title (optional)").value).toBe("Theirs");
			expect(field("Ends").value).toBe("");
		}
		press(way);
		await waitFor(() => expect(field("Title (optional)").value).toBe("Mine"));
		expect(field("Ends").value).toBe("10000-01-01T11:00");
		expect(onSave).toHaveBeenCalledTimes(1);
	});

	it.each([
		["thumbnail", "Thumbnail"],
		["featured", "Featured image"],
	])("reads out a wrong %s under the name of its field", async (variant, label) => {
		withConfig({ variant });
		fireEvent.click(group(/^Advanced/));
		type(ADVANCED, JSON.stringify({ variant, thumbnail: "nope" }));
		fireEvent.blur(document.getElementById("edit-thumbnail") as HTMLElement);
		await waitFor(() =>
			expect(document.querySelector('[data-save-surface] [role="status"]')?.textContent).toMatch(
				new RegExp(`^${label}: `),
			),
		);
	});

	it("says nothing about blank fields, and names a missing part of a draft", () => {
		open({ title: "", url: "", status: "draft" });
		for (const name of ["Title (optional)", "Address"]) fireEvent.blur(field(name));
		expect(document.querySelectorAll("[aria-invalid=true]")).toHaveLength(0);
		expect(screen.getByText("This draft still needs an address.")).toBeTruthy();
	});

	it("opens the closed group that holds an error, on every save", async () => {
		const { onSave } = open({
			scheduledStart: new Date(2026, 0, 2, 9),
			scheduledEnd: new Date(2026, 0, 1, 9),
		});
		expect(isOpen(/^Schedule/)).toBe(false);
		for (let round = 0; round < 2; round++) {
			save();
			await waitFor(() => expect(document.activeElement).toBe(field("Ends")));
			expect(isOpen(/^Schedule/)).toBe(true);
			expect(field("Ends").getAttribute("aria-invalid")).toBe("true");
			fireEvent.click(group(/^Schedule/));
			expect(isOpen(/^Schedule/)).toBe(false);
		}
		expect(onSave).not.toHaveBeenCalled();
		expect(document.body.textContent).not.toMatch(/highlighted|marked in red/i);
	});

	it("opens Advanced for settings that aren't valid", async () => {
		open();
		type(ADVANCED, "{");
		save();
		await waitFor(() => expect(document.activeElement).toBe(field(ADVANCED)));
		expect(isOpen(/^Advanced/)).toBe(true);
		const ids = field(ADVANCED).getAttribute("aria-describedby")?.split(" ") ?? [];
		const description = ids.map((id) => document.getElementById(id)?.textContent).join(" ");
		expect(description).toContain("Most people never need this.");
		expect(description).toContain("This isn't valid JSON.");
	});

	it("locks the fields while the settings are not valid JSON, and loses none of them", async () => {
		const settings = { description: "old", noFollow: true, customBgColor: "#112233" };
		const { onSave } = withConfig(settings);
		type(ADVANCED, "{");
		expect(field(DESCRIPTION).value).toBe("old");
		expect(field(DESCRIPTION).matches(":disabled")).toBe(true);
		expect(field("Starts").matches(":disabled")).toBe(false);
		type(DESCRIPTION, "new");
		// These are spans, which a disabled fieldset does not stop.
		const spans = [...screen.getAllByRole("switch"), ...screen.getAllByRole("radio")];
		expect(spans).toHaveLength(6);
		for (const control of spans) {
			expect(control.getAttribute("aria-disabled")).toBe("true");
			fireEvent.click(control);
		}
		expect(field(ADVANCED).value).toBe("{");

		const locked =
			"The fields below are locked until the block settings under Advanced work again.";
		expect(screen.queryByText(locked)).toBeNull();
		fireEvent.blur(field(ADVANCED));
		expect(screen.getByText(locked)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Go to Advanced" }));
		expect(isOpen(/^Advanced/)).toBe(true);
		expect(document.activeElement).toBe(field(ADVANCED));

		fireEvent.click(screen.getByRole("button", { name: "Undo my changes to these settings" }));
		expect(JSON.parse(field(ADVANCED).value)).toEqual(settings);
		expect(document.activeElement).toBe(field(ADVANCED));
		expect(screen.queryByText(locked)).toBeNull();
		for (const control of spans) expect(control.getAttribute("aria-disabled")).not.toBe("true");
		type(DESCRIPTION, "new");
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		expect(JSON.parse(lastRequest(onSave).changes.config)).toEqual({
			...settings,
			description: "new",
		});
	});

	it("keeps focus in the JSON box while a button under it is pressed, so no error moves the button", () => {
		const { onDelete } = withConfig({ description: "old" });
		fireEvent.click(group(/^Advanced/));
		type(ADVANCED, "{x");
		field(ADVANCED).focus();
		// False: the press does not move focus.
		const remove = screen.getByRole("button", { name: "Delete block" });
		expect(fireEvent.mouseDown(remove)).toBe(false);
		fireEvent.mouseUp(remove);
		fireEvent.click(remove);
		expect(onDelete).toHaveBeenCalledOnce();
		const undo = screen.getByRole("button", { name: "Undo my changes to these settings" });
		// At 390px with 200% text one line is wider than the sheet.
		expect(undo.className.split(" ")).toContain("whitespace-normal");
		expect(fireEvent.mouseDown(undo)).toBe(false);
		fireEvent.mouseUp(undo);
		fireEvent.click(undo);
		expect(JSON.parse(field(ADVANCED).value)).toEqual({ description: "old" });
		expect(document.activeElement).toBe(field(ADVANCED));
	});

	it.each(["text", "embed", "divider", "connect", "vcard"])(
		"locks the switches and choices of a %s block too",
		(kind) => {
			open({ type: kind });
			type(ADVANCED, "{");
			const spans = [...screen.queryAllByRole("switch"), ...screen.queryAllByRole("radio")];
			expect(spans.length).toBeGreaterThan(0);
			for (const control of spans) expect(control.getAttribute("aria-disabled")).toBe("true");
		},
	);

	it("keeps a card link it can't show, and says so in Advanced", async () => {
		const urls = ["oops", { label: "A", url: "https://a.example" }];
		const { onSave } = withConfig({ urls }, { type: "vcard" });
		type("Link 1 label", "A2");
		fireEvent.blur(field("Link 1 label"));
		save();
		await waitFor(() => expect(document.activeElement).toBe(field(ADVANCED)));
		expect(onSave).not.toHaveBeenCalled();
		expect(JSON.parse(field(ADVANCED).value).urls).toEqual([
			"oops",
			{ label: "A2", url: "https://a.example" },
		]);
	});

	it("saves after a wrong map link was put away", async () => {
		const { onSave } = withConfig({ linkType: "custom" }, { type: "location" });
		const choose = async (name: string) => {
			fireEvent.keyDown(screen.getByRole("combobox", { name: "Map" }), { key: "ArrowDown" });
			fireEvent.keyDown(await screen.findByRole("option", { name }), { key: "Enter" });
			await waitFor(() => expect(screen.queryAllByRole("option")).toHaveLength(0));
		};
		type("Your own link", "nope");
		await choose("None");
		await choose("Your own link");
		expect(field("Your own link").value).toBe("nope");
		await choose("None");
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
		expect(JSON.parse(lastRequest(onSave).changes.config)).toEqual({ linkType: "none" });
	});

	it("refuses a saved color that isn't one, and writes a short one in full", async () => {
		const { onSave } = withConfig({ customTextColor: "blue" });
		save();
		await waitFor(() => expect(document.activeElement).toBe(field("Text color")));
		expect(field("Text color").getAttribute("aria-invalid")).toBe("true");
		expect(onSave).not.toHaveBeenCalled();

		// Saved without leaving the field.
		type("Text color", "0fa");
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		expect(JSON.parse(lastRequest(onSave).changes.config)).toEqual({ customTextColor: "#00FFAA" });
	});
});

describe("BlockEditPanel fields", { timeout: 30_000 }, () => {
	const button = ["Button text", "Button emoji (optional)", "Emoji side"];
	const look = ["Outlined style", "Button color", "Text color"];
	const end = ["Starts", "Ends", "Block settings as JSON"];
	it.each<[string, string, Record<string, unknown>, string[]]>([
		[
			"link",
			"Edit link",
			{},
			[
				...[
					"Title (optional)",
					"Address",
					DESCRIPTION,
					"Card style",
					"Icon (optional)",
					"Highlight",
				],
				...["Open in new tab", "Tell search engines not to follow this link"],
				...["Button color", "Text color"],
			],
		],
		["header", "Edit heading", {}, ["Title", "Heading level"]],
		["text", "Edit text", { body: "" }, ["Text", "Alignment", "Title (optional)"]],
		[
			"image",
			"Edit image",
			{ aspect: "1:1" },
			[
				...["Image", "Description for people who can't see it", "Caption (optional)", "Shape"],
				...["Image fit", "Link (optional)", "Title (optional)"],
			],
		],
		[
			"embed",
			"Edit embed",
			{},
			[
				...["Link to the video, playlist or page", "Service", "Title (optional)", "Show title"],
				...["Shape", "Width"],
			],
		],
		["divider", "Edit divider", {}, ["Style", "Spacing", "Title (optional)"]],
		[
			"connect",
			"Edit contact form",
			{},
			[
				...["Form type", "Show as", "Title (optional)", ...button],
				...["Thank-you text", "Ask where you met", ...look],
			],
		],
		[
			"vcard",
			"Edit contact card",
			{ urls: [{ label: "", url: "" }] },
			[
				...button,
				...["Personal", "Full name", "Nickname", "Birthday", "Photo link"],
				...["Work", "Organization", "Job title", "Department"],
				...["Contact", "Personal email", "Work email", "Personal phone", "Work phone", "Address"],
				...["Links", "Link 1 label", "Link 1 address"],
				...[...look, "Title (optional)"],
			],
		],
		[
			"location",
			"Edit location",
			{ linkType: "custom" },
			["Address", "Map", "Your own link", "Title"],
		],
	])("shows the fields of a %s block in order", async (kind, title, config, expected) => {
		withConfig(config, { type: kind });
		if (kind === "link") await screen.findByRole("button", { name: /^Icon/ });
		expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(title);
		expect(labels()).toEqual([...expected, ...end]);
		expect(isOpen(/^Schedule/)).toBe(false);
		expect(isOpen(/^Advanced/)).toBe(false);
	});

	it("hides Image fit for the original shape", () => {
		withConfig({ aspect: "auto" }, { type: "image" });
		expect(labels()).not.toContain("Image fit");
	});

	it("opens Look only when a color is set", async () => {
		open();
		expect(isOpen(/^Look/)).toBe(false);
		cleanup();
		await settle();
		withConfig({ customBgColor: "#112233" });
		expect(isOpen(/^Look/)).toBe(true);
	});

	it("says which color Highlight uses", () => {
		open();
		expect(screen.getByText("Fills the button with your primary color.")).toBeTruthy();
	});

	it("says that Highlight covers the block's own colors", async () => {
		const covered = "Highlight is on, so these colors aren't used. Turn Highlight off to use them.";
		const colors = { customBgColor: "#FF0000", customTextColor: "#000000" };
		withConfig({ ...colors, isHighlighted: true });
		const note = screen.getByText(covered);
		for (const name of ["Button color", "Button color picker", "Text color", "Text color picker"]) {
			expect(field(name).getAttribute("aria-describedby")).toBe(note.id);
		}
		expect(screen.queryByText(/on your button color/)).toBeNull();
		cleanup();
		await settle();
		withConfig({ ...colors, isHighlighted: false });
		expect(screen.queryByText(covered)).toBeNull();
		expect(field("Button color").getAttribute("aria-describedby")).toBeNull();
		expect(screen.getByText(/on your button color/)).toBeTruthy();
		cleanup();
		await settle();
		// An outlined link still uses its text color.
		withConfig({ ...colors, isHighlighted: true, isOutlined: true });
		expect(screen.queryByText(covered)).toBeNull();
	});

	it("sums up the closed groups", () => {
		open({
			config: '{"newTab":false}',
			scheduledStart: new Date(new Date().getFullYear() - 1, 0, 3, 9),
		});
		expect(group(/^Link options/).textContent).toBe("Link options Opens in the same tab");
		expect(group(/^Look/).textContent).toBe("Look");
		expect(group(/^Schedule/).textContent).toMatch(/^Schedule Started Jan 3, \d{4}$/);
		expect(group(/^Advanced/).textContent).toBe("Advanced");
		type(ADVANCED, '{"newTab":false,"noFollow":true,"customBgColor":"#112233","isOutlined":true}');
		expect(group(/^Link options/).textContent).toBe(
			"Link options Opens in the same tab, Search engines asked not to follow",
		);
		expect(group(/^Look/).textContent).toBe("Look Custom colors");
		cleanup();
		withConfig({ isOutlined: true }, { type: "vcard" });
		expect(group(/^Look/).textContent).toBe("Look Outlined");
		type(ADVANCED, '{"customTextColor":"#112233","isOutlined":true}');
		expect(group(/^Look/).textContent).toBe("Look Custom colors, Outlined");
	});

	it("names the block under the title, as it is typed", () => {
		open();
		const line = () =>
			screen.getByRole("heading", { level: 2 }).parentElement?.querySelector("p")?.textContent;
		expect(line()).toBe("Portfolio");
		type("Title (optional)", "Work");
		expect(line()).toBe("Work");
		type("Title (optional)", " ");
		expect(line()).toBeUndefined();
	});

	it("names the icon field before the picker is here, and works on when that can't be loaded", async () => {
		vi.resetModules();
		vi.doMock("../icon-picker", () => {
			throw new Error("offline");
		});
		try {
			const fresh = await import("../block-edit-panel");
			const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
			const block = makeBlock();
			render(
				<QueryClientProvider client={new QueryClient()}>
					<fresh.BlockEditPanel
						block={block}
						savedBlock={block}
						onSave={() => {}}
						onClose={() => {}}
						isSaving={false}
					/>
				</QueryClientProvider>,
			);
			const waiting = document.getElementById("edit-icon");
			expect(waiting?.matches("button:disabled[aria-busy=true]")).toBe(true);
			expect(screen.getByRole("button", { name: "Icon (optional) Choose an icon" })).toBe(waiting);
			type("Title (optional)", "Work");
			await screen.findByText("Couldn't load the icons. Save, then reload the page.");
			expect(document.getElementById("edit-icon")?.matches("button:disabled")).toBe(true);
			expect(field("Title (optional)").value).toBe("Work");
		} finally {
			vi.doUnmock("../icon-picker");
			vi.resetModules();
		}
	});

	const hintOf = (id: string) => document.getElementById(`${id}-hint`)?.textContent;
	it.each([
		["", undefined],
		["youtube", "If you can, pick a video with captions."],
		["spotify", undefined],
		["soundcloud", undefined],
		["constructor", undefined],
		["__proto__", undefined],
		[
			"custom",
			"Use the https address the other site gives you for embedding. Some pages can't be shown inside another page.",
		],
	])('gives the hint that fits the service "%s"', (embedType, hint) => {
		open({ type: "embed", embedType });
		expect(hintOf("edit-embed-url")).toBe(hint);
		expect(hintOf("edit-embed-type")).toBe(
			"LinkDen picks this from a YouTube, Spotify or SoundCloud link. For any other site, choose Custom.",
		);
	});

	it("says that a video link can play in an Embed block", () => {
		open({ url: "https://youtu.be/dQw4w9WgXcQ" });
		expect(hintOf("edit-url")).toBe(
			"This is a YouTube link. To play it on your page, add an Embed block instead.",
		);
		for (const url of ["https://example.com/shop", "https://youtube.com/@name"]) {
			type("Address", url);
			expect(hintOf("edit-url")).toBeUndefined();
		}
	});

	it("says when the link of an image opens", () => {
		open({ type: "image" });
		expect(hintOf("edit-url")).toBe("Opens when someone taps or clicks the image.");
	});

	it("says what the button of a contact card really shows", () => {
		withConfig({}, { type: "vcard", title: "Save my card" });
		expect(field("Button text").value).toBe("");
		expect(field("Button text").placeholder).toBe("Save my card");
		expect(hintOf("edit-button-text")).toBe("If you leave this blank, the button shows the title.");
		expect(hintOf("edit-title")).toBe("Visitors see this on the button.");
		type("Title (optional)", " ");
		expect(field("Button text").placeholder).toBe("Save contact");
		type("Button text", "Keep in touch");
		expect(hintOf("edit-title")).toBe("Only you see this title.");
	});

	it("says what visitors see on a link without a title", () => {
		open({ title: "" });
		expect(hintOf("edit-title")).toBe(
			'If you leave it blank, visitors see "Visit" and the name of the site, like "Visit example.com".',
		);
	});

	it("shows the page's own words for a cleared contact form", () => {
		const cleared = { preset: "rsvp", buttonText: "", successMessage: "" };
		withConfig(cleared, { type: "connect" });
		expect(field("Button text").placeholder).toBe("Contact me");
		expect(field("Thank-you text").placeholder).toBe("Thanks. Your message was sent.");
		expect(hintOf("edit-title")).toBe(
			'Visitors see this above the form. If you leave it blank, they see "Contact me".',
		);
	});

	it.each([
		["thumbnail", "/api/images/block_thumbnail/up.webp", true],
		["thumbnail", "", false],
		["featured", "/api/images/block_image/up.webp", false],
	])("says when a thumbnail replaces the icon (%s, %s)", async (variant, thumbnail, isReplaced) => {
		const { onSave } = withConfig({ variant, thumbnail }, { icon: "lucide:star" });
		expect(hintOf("edit-icon")).toBe(
			isReplaced
				? "The thumbnail replaces the icon. Remove the thumbnail to show the icon."
				: "Shows on the left of the button.",
		);
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
		expect(onSave.mock.lastCall?.[0].icon).toBe("lucide:star");
	});

	it("says that the photo of a contact card has to be online already", () => {
		withConfig({}, { type: "vcard" });
		expect(field("Photo link").getAttribute("aria-describedby")).toContain("vc-photo-hint");
		expect(hintOf("vc-photo")).toBe(
			"Paste the address of a picture that is already online. You can't upload one here.",
		);
	});

	it("says which contact details are enough", () => {
		withConfig({}, { type: "vcard" });
		const line = screen.getByText(
			"Add at least one of these: a name, an organization, an email or a phone number. Everything else is optional.",
		);
		const personal = screen.getByText("Personal");
		expect(line.compareDocumentPosition(personal)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
		expect(personal.className).toContain("font-medium");
	});

	it("links to the map for the address, or for the title", () => {
		withConfig({ linkType: "google", address: "1 Main St" }, { type: "location", title: "Cafe" });
		expect(hintOf("edit-address")).toMatch(/^Add an address or a title\./);
		const link = () =>
			screen.getByRole("link", {
				name: /^Check the place in Google Maps ?\(opens in new tab\)$/,
			});
		const address = "https://www.google.com/maps/search/?api=1&query=";
		expect(link().getAttribute("href")).toBe(`${address}1%20Main%20St`);
		type("Address", "");
		expect(link().getAttribute("href")).toBe(`${address}Cafe`);
		type(ADVANCED, '{"linkType":"google","coordinates":{"lat":1.5,"lng":2}}');
		expect(link().getAttribute("href")).toBe(`${address}1.5,2`);
		type(ADVANCED, '{"linkType":"none"}');
		expect(screen.queryByRole("link", { name: /^Check the place/ })).toBeNull();
	});

	it("shows the contact form on the page without its button settings, and keeps them", async () => {
		const { onSave } = withConfig(
			{ buttonText: "Hi", buttonEmoji: "x", customBgColor: "#112233" },
			{ type: "connect" },
		);
		const checked = () =>
			within(screen.getByRole("radiogroup", { name: "Show as" }))
				.getAllByRole("radio")
				.filter((radio) => radio.getAttribute("aria-checked") === "true");
		expect(checked()).toEqual([screen.getByRole("radio", { name: "Button" })]);
		fireEvent.click(screen.getByRole("radio", { name: "Form on the page" }));
		for (const label of [...button, ...look]) expect(labels()).not.toContain(label);
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		expect(JSON.parse(lastRequest(onSave).changes.config)).toEqual({
			buttonText: "Hi",
			buttonEmoji: "x",
			customBgColor: "#112233",
			displayMode: "inline",
		});
	});

	it("says that messages are off, with a link", async () => {
		server.settings = { contact_form_enabled: "false" };
		open({ type: "connect" });
		const link = await screen.findByRole("link", { name: "Turn them on in Inbox" });
		expect(link.getAttribute("href")).toBe("/admin/inbox");
		expect(link.parentElement?.textContent).toContain(
			"Messages are off, so this block isn't on your page.",
		);
	});

	it("warns about a picture without a description", () => {
		withConfig({ src: "/a.png" }, { type: "image", title: "Desk" });
		const description = () =>
			document.getElementById("edit-alt-hint")?.textContent?.replace("No description yet. ", "");
		expect(description()).toBe("People who can't see the picture will only hear the title.");
		type("Title (optional)", "");
		expect(description()).toBe(
			"People who can't see the picture will only hear that there is one.",
		);
		type(/^Description for/, "A desk");
		expect(description()).toMatch(/^Describe the picture/);
	});

	it("moves focus when a card link is added and removed", () => {
		withConfig({}, { type: "vcard" });
		fireEvent.click(screen.getByRole("button", { name: "Add a link" }));
		expect(document.activeElement).toBe(field("Link 1 label"));
		const remove = screen.getByRole("button", { name: "Remove link 1" });
		// The label's 20px line and the 8px under it, so the button is level with the field.
		expect(remove.className.split(" ")).toContain("mt-7");
		fireEvent.click(remove);
		expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add a link" }));
	});

	it.each(["Add a link", "Remove link 2"])(
		"keeps focus in a card link while %s is pressed, so no error moves the button",
		(name) => {
			const urls = ["a", "b"].map((label) => ({ label, url: `https://${label}.example` }));
			withConfig({ urls }, { type: "vcard" });
			// False: the press does not move focus.
			const button = screen.getByRole("button", { name });
			expect(fireEvent.mouseDown(button)).toBe(false);
			fireEvent.mouseUp(button);
		},
	);

	it("moves the error of a card link up with its link when one above it is removed", () => {
		// The first entry is no link: it has no row, and the rows count without it.
		withConfig({ urls: [null, { url: "https://a.example" }, { url: "" }] }, { type: "vcard" });
		type("Link 2 address", "not a url");
		save();
		expect(field("Link 2 address")).toHaveAttribute("aria-invalid", "true");
		fireEvent.click(screen.getByRole("button", { name: "Remove link 1" }));
		expect(footer()).toContain("Link 1 address: Enter a web address, like https://example.com");
		expect(field("Link 1 address")).toHaveValue("not a url");
		expect(field("Link 1 address")).toHaveAttribute("aria-invalid", "true");
		fireEvent.click(screen.getByRole("button", { name: "Add a link" }));
		type("Link 2 address", "exa mple");
		expect(field("Link 2 address")).not.toHaveAttribute("aria-invalid", "true");
	});

	it("leaves no empty place beside the card styles on a phone", () => {
		open();
		const styles = screen.getByRole("radiogroup", { name: "Card style" });
		expect(styles.className.split(" ")).toContain("@min-[21rem]/choices:grid-cols-3");
		const wide = within(styles)
			.getAllByRole("radio")
			.map((tile) => tile.className.split(" ").includes("@max-[21rem]/choices:col-span-full"));
		expect(wide).toEqual([false, false, true]);
	});

	it("is as wide as the list it replaces", () => {
		open();
		expect(document.querySelector("[data-block-editor]")).toBeTruthy();
		expect(document.querySelector('[class*="max-w-[594px]"]')).toBeNull();
	});

	it("keeps what was typed while an image upload was running", async () => {
		let finish = (_: Response) => {};
		vi.stubGlobal(
			"fetch",
			vi.fn(
				() =>
					new Promise<Response>((resolve) => {
						finish = resolve;
					}),
			),
		);
		const { onSave } = withConfig({ variant: "thumbnail", description: "old" });
		fireEvent.change(document.querySelector("input[type=file]")!, {
			target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
		});
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() => expect(fetch).toHaveBeenCalled());

		type(DESCRIPTION, "typed later");
		await act(async () =>
			finish(new Response(JSON.stringify({ publicUrl: "/api/images/block_thumbnail/up.webp" }))),
		);
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		expect(JSON.parse(onSave.mock.lastCall?.[0].config)).toEqual({
			variant: "thumbnail",
			description: "typed later",
			thumbnail: "/api/images/block_thumbnail/up.webp",
		});
	});

	const holdUpload = () => {
		let finish = (_: Response) => {};
		vi.stubGlobal(
			"fetch",
			vi.fn(
				(_url: string, init: RequestInit) =>
					new Promise<Response>((resolve, reject) => {
						finish = resolve;
						init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
					}),
			),
		);
		return () =>
			act(async () =>
				finish(new Response(JSON.stringify({ publicUrl: "/api/images/block_thumbnail/up.webp" }))),
			);
	};
	const chooseImage = async () => {
		fireEvent.change(document.querySelector("input[type=file]")!, {
			target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
		});
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() => expect(fetch).toHaveBeenCalled());
	};

	it("does not save or close while an image uploads, and saves the image after it", async () => {
		const finish = holdUpload();
		const { onSave, onClose } = withConfig({ variant: "thumbnail", description: "old" });
		type("Title (optional)", "New title");
		await chooseImage();
		save();
		const spoken = () => document.querySelector('[data-save-surface] [role="status"] > span');
		const refusal = "The image is still uploading. Wait for it to finish, then try again.";
		await waitFor(() => expect(spoken()?.textContent).toBe(refusal));
		// A second press is answered too: the same words, read out again.
		const first = spoken();
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		await waitFor(() => expect(spoken()).not.toBe(first));
		expect(spoken()?.textContent).toBe(refusal);
		expect(onSave).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();
		await finish();
		await screen.findByRole("button", { name: "Save changes" });
		expect(screen.queryAllByText(/still uploading/)).toHaveLength(0);
		// The refusal is over: another image does not bring it back.
		const finishNext = holdUpload();
		await chooseImage();
		expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
		await finishNext();
		save();
		await waitFor(() => expect(onClose).toHaveBeenCalled());
		expect(onSave).toHaveBeenCalledTimes(1);
		const [sent] = onSave.mock.lastCall!;
		expect(sent.title).toBe("New title");
		expect(JSON.parse(sent.config).thumbnail).toBe("/api/images/block_thumbnail/up.webp");
	});

	it("forgets the refusal for an upload when the editor moves to its other place", async () => {
		holdUpload();
		const block = makeBlock({
			config: JSON.stringify({ variant: "thumbnail", description: "old" }),
		});
		const onSave = vi.fn();
		const client = new QueryClient();
		const place = (key: string, title: string | null) => (
			<QueryClientProvider client={client}>
				<BlockEditPanel
					key={key}
					block={{ ...block, title }}
					savedBlock={block}
					onClose={() => {}}
					onSave={onSave}
					onChange={() => {}}
					onRebase={() => {}}
					isSaving={false}
				/>
			</QueryClientProvider>
		);
		const { rerender } = render(place("page", block.title));
		type("Title (optional)", "Mine");
		await chooseImage();
		save();
		await waitFor(() => expect(footer()).toContain("still uploading"));
		rerender(place("sheet", "Mine"));
		await settle();
		expect(field("Title (optional)").value).toBe("Mine");
		expect(footer()).not.toContain("still uploading");
		// The next answer keeps what the editor remembers, so it must be gone there too.
		onSave.mockResolvedValueOnce({ status: "conflict", newest: { ...block, title: "Theirs" } });
		save();
		await screen.findByRole("alertdialog", { name: "This block changed somewhere else" });
		expect(footer()).not.toContain("still uploading");
	});

	it("stays open when a save is answered while an image uploads", async () => {
		const finish = holdUpload();
		const { onSave, onClose } = withConfig({ variant: "thumbnail", description: "old" });
		const answer = hold(onSave);
		type("Title (optional)", "New title");
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		await chooseImage();
		await answer({ status: "saved" });
		await settle();
		expect(onClose).not.toHaveBeenCalled();
		expect(onSave).toHaveBeenCalledTimes(1);
		await finish();
		save();
		await waitFor(() => expect(onClose).toHaveBeenCalled());
		expect(JSON.parse(onSave.mock.lastCall?.[0].config).thumbnail).toBe(
			"/api/images/block_thumbnail/up.webp",
		);
	});

	it("ends an upload of the edits that Use the other version drops", async () => {
		let finish = (_: Response) => {};
		vi.stubGlobal(
			"fetch",
			vi.fn(
				() =>
					new Promise<Response>((resolve) => {
						finish = resolve;
					}),
			),
		);
		const { onSave, onChange } = withConfig({ variant: "thumbnail", description: "old" });
		const newest = makeBlock({
			title: "Theirs",
			config: JSON.stringify({ variant: "thumbnail", description: "old" }),
		});
		type("Title (optional)", "Mine");
		const answer = hold(onSave);
		save();
		await waitFor(() => expect(onSave).toHaveBeenCalled());
		fireEvent.change(document.querySelector("input[type=file]")!, {
			target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
		});
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		await waitFor(() => expect(fetch).toHaveBeenCalled());
		await answer({ status: "conflict", newest });
		await screen.findByRole("alertdialog", { name: "This block changed somewhere else" });
		fireEvent.click(screen.getByRole("button", { name: "Use the other version" }));
		await act(async () => {
			finish(new Response(JSON.stringify({ publicUrl: "/api/images/block_thumbnail/up.webp" })));
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
		expect(JSON.parse(onChange.mock.lastCall?.[0].config).thumbnail).toBeUndefined();
		// The way back is still there.
		expect(footer()).toContain("Showing the other version.");
		fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		expect(field("Title (optional)").value).toBe("Mine");
	});

	it("stores an uploaded image's size with it and drops both on Remove", async () => {
		vi.stubGlobal(
			"createImageBitmap",
			vi.fn(async () => ({ width: 1600, height: 900, close: () => {} })),
		);
		const src = "/api/images/block_image/up.webp";
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(JSON.stringify({ publicUrl: src }))),
		);
		const { onChange } = withConfig({ src: "", alt: "Desk" }, { type: "image" });
		const config = () => JSON.parse(onChange.mock.lastCall?.[0].config);
		fireEvent.change(document.querySelector("input[type=file]")!, {
			target: { files: [new File(["x"], "me.png", { type: "image/png" })] },
		});
		fireEvent.click(await screen.findByRole("button", { name: "confirm crop" }));
		const remove = await screen.findByRole("button", { name: /^Remove/ });
		expect(config()).toEqual({ src, alt: "Desk", width: 1600, height: 900 });
		fireEvent.click(remove);
		expect(config()).toEqual({ src: "", alt: "Desk" });
	});
});

describe("BlockEditPanel schedule", { timeout: 30_000 }, () => {
	const START = { scheduledStart: new Date(Date.now() + 86_400_000) };
	const notes = () => document.getElementById("edit-schedule-notes")?.textContent ?? "";
	const PUBLISH_AGAIN = "Publish again at each time. Your page won't change by itself.";
	const PUBLISH_AFTER =
		"Publish after you save. A scheduled change can show later than the time you set.";

	it("names this device's zone, and the saved one only when it differs", async () => {
		open();
		expect(notes()).toBe(scheduleZoneText(undefined));
		expect(field("Starts").getAttribute("aria-describedby")).toContain("edit-schedule-notes");
		cleanup();
		const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const other = device === "Pacific/Kiritimati" ? "Asia/Tokyo" : "Pacific/Kiritimati";
		server.settings = { ...ON, timezone: other };
		open();
		await waitFor(() => expect(notes()).toContain("The time zone in Settings, "));
		expect(notes()).toBe(scheduleZoneText(other));
	});

	it.each([
		[
			"end",
			"Ends",
			["Schedule Until Jan 4, 12:01 PM", "Saving updates your page."],
			["Schedule Ended Jan 4", "The end time has passed. Saving won't show this block."],
		],
		[
			"start",
			"Starts",
			["Schedule Starts Jan 4, 12:01 PM", "Visitors will see this block from"],
			["Schedule Started Jan 4", "Saving updates your page."],
		],
	])("says so when an unsaved %s passes while nobody types", async (_, label, before, after) => {
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
		vi.setSystemTime(new Date(2027, 0, 4, 12, 0, 30));
		try {
			open();
			await act(() => vi.advanceTimersByTimeAsync(10));
			fireEvent.click(group(/^Schedule/));
			type(label, "2027-01-04T12:01");
			fireEvent.click(group(/^Schedule/));
			expect(group(/^Schedule/).textContent).toBe(before[0]);
			expect(footer()).toContain(before[1]);
			await act(() => vi.advanceTimersByTimeAsync(31_000));
			expect(group(/^Schedule/).textContent).toBe(after[0]);
			expect(footer()).toContain(after[1]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("says what keeps the times from working", async () => {
		server.publication = { ...STATIC, scheduler: { configured: false, approvalAvailable: true } };
		open({ ...START, status: "draft", isEnabled: false });
		await waitFor(() => expect(notes()).toContain(PUBLISH_AGAIN));
		expect(notes()).toContain("This is a draft.");
		expect(notes()).toContain("This block is hidden.");
		cleanup();
		// Never read: publishing after the save gives the approval.
		server.publication = { ...STATIC, scheduler: { configured: true, approvalAvailable: false } };
		open(START);
		await waitFor(() => expect(notes()).toContain(PUBLISH_AFTER));
		cleanup();
		server.publication = { ...STATIC, available: false };
		open(START);
		await waitFor(() => expect(notes()).toContain("until publishing works"));
	});

	it("adds no line without times, in direct mode or while the mode is not known", async () => {
		server.publication = STATIC;
		open();
		await waitFor(() => expect(footer()).toContain("publish to update"));
		expect(notes()).toMatch(/time zone\.$/);
		cleanup();
		for (const publication of [DIRECT, null]) {
			server.publication = publication;
			open(START);
			await settle();
			expect(notes()).toMatch(/time zone\.$/);
			cleanup();
		}
	});

	it("clears both times and moves focus to the first field", () => {
		open(START);
		fireEvent.click(group(/^Schedule/));
		fireEvent.click(screen.getByRole("button", { name: "Clear schedule" }));
		expect(field("Starts").value).toBe("");
		expect(document.activeElement).toBe(field("Starts"));
	});
});

describe("BlockEditPanel outcome line", { timeout: 30_000 }, () => {
	const YEAR = new Date().getFullYear() + 1;
	const DRAFT = "Saves as a draft. Visitors can't see it until you add it to your page.";
	const HIDDEN = "This block is hidden. Saving won't show it.";
	const FORM = "Messages are off. Saving won't show this block.";
	const CARD = "Contact cards are off. Saving won't show this block.";
	const NOT_READY = "Publishing isn't ready. Open the publishing status to see why.";
	const NO_ADDRESS =
		"This block needs an address. Your page may still show the old one until you publish again.";
	const PAST =
		"The end time has passed. Your page may still show this block until you publish again.";
	const PUBLISH = "After you save, publish to update your page.";
	const off = { contact_form_enabled: "false", vcard_enabled: "false" };
	// Direct, static, static that cannot publish, not known.
	it.each<[string, Partial<Block>, Record<string, string>, (string | null)[]]>([
		["a draft", { status: "draft" }, ON, [DRAFT, DRAFT, DRAFT, DRAFT]],
		["a hidden block", { isEnabled: false }, ON, [HIDDEN, HIDDEN, HIDDEN, HIDDEN]],
		["a form with messages off", { type: "connect" }, off, [FORM, FORM, FORM, FORM]],
		["a card with cards off", { type: "vcard" }, off, [CARD, CARD, CARD, CARD]],
		[
			"a missing part",
			{ url: null },
			ON,
			["Visitors won't see this block until it has an address.", NO_ADDRESS, NO_ADDRESS, null],
		],
		[
			"an end in the past",
			{ scheduledEnd: new Date(2020, 0, 1) },
			ON,
			["The end time has passed. Saving won't show this block.", PAST, PAST, null],
		],
		[
			"a start ahead",
			{ scheduledStart: new Date(YEAR, 0, 5, 9) },
			ON,
			[`Visitors will see this block from Jan 5, ${YEAR}, 9:00 AM.`, PUBLISH, NOT_READY, null],
		],
		["any other block", {}, ON, ["Saving updates your page.", PUBLISH, NOT_READY, null]],
	])("fits %s in every mode", async (_, patch, settings, expected) => {
		server.settings = settings;
		const modes = [DIRECT, STATIC, { ...STATIC, available: false }, null];
		for (const [index, mode] of modes.entries()) {
			server.publication = mode;
			open(patch);
			await settle();
			const line = expected[index];
			if (line) expect(footer()).toContain(line);
			else expect(footer()).toMatch(/^Save/);
			cleanup();
		}
	});

	it("follows the values in the form", async () => {
		open();
		await waitFor(() => expect(footer()).toContain("Saving updates your page."));
		type("Address", "");
		expect(footer()).toContain("Visitors won't see this block until it has an address.");
	});

	it("counts an address that still lacks its https://, as Save completes it", async () => {
		const { onChange } = open();
		await waitFor(() => expect(footer()).toContain("Saving updates your page."));
		type("Address", "example.com/fixed");
		expect(footer()).toContain("Saving updates your page.");
		// The preview gets it whole too, and doesn't ask to check the address.
		expect(onChange.mock.lastCall?.[0].url).toBe("https://example.com/fixed");
		expect(field("Address").value).toBe("example.com/fixed");
	});

	it("reports a stored address as it is until something is edited", () => {
		const { onChange } = open({ url: "example.com/old" });
		expect(onChange.mock.lastCall?.[0].url).toBe("example.com/old");
	});

	it("promises nothing while a value is wrong", async () => {
		open();
		await waitFor(() => expect(footer()).toContain("Saving updates your page."));
		type("Address", "bad address");
		expect(footer()).toContain("Unsaved changes");
		expect(footer()).not.toMatch(/Visitors won't see|Saving updates/);
		type("Address", "");
		expect(footer()).toContain("Visitors won't see this block until it has an address.");
	});

	it("says Unsaved changes when the mode is not known", async () => {
		server.publication = null;
		open();
		type("Title (optional)", "Work");
		await settle();
		expect(footer()).toContain("Unsaved changes");
	});
});

describe("BlockEditPanel, a draft", { timeout: 30_000 }, () => {
	const addButton = () => screen.getByRole("button", { name: "Save and add to page" });

	it("saves and asks for the page with one press", async () => {
		const { onSave } = open({ status: "draft" });
		expect(saveButton()).toBeTruthy();
		type("Title (optional)", "Work");
		fireEvent.click(addButton());
		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
		expect(lastRequest(onSave)).toEqual({
			changes: { title: "Work" },
			base: { title: "Portfolio" },
			add: true,
		});
	});

	it("still asks for the page when the same edit was saved somewhere else", async () => {
		const { onSave } = open({ status: "draft" });
		onSave.mockResolvedValueOnce({
			status: "conflict",
			newest: makeBlock({ status: "draft", title: "Work" }),
		});
		type("Title (optional)", "Work");
		fireEvent.click(addButton());
		await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
		expect(lastRequest(onSave)).toEqual({ changes: {}, base: {}, add: true });
	});

	it.each([
		["Save changes", save],
		["Enter", () => fireEvent.keyDown(field("Title (optional)"), { key: "Enter" })],
	])("stays a draft with %s", async (_, press) => {
		const { onSave } = open({ status: "draft" });
		type("Title (optional)", "Work");
		press();
		await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
		expect(lastRequest(onSave)).not.toHaveProperty("add");
	});

	it("goes to a wrong address and sends nothing", async () => {
		const { onSave } = open({ status: "draft" });
		type("Address", "bad address");
		fireEvent.click(addButton());
		await waitFor(() => expect(document.activeElement?.id).toBe("edit-url"));
		expect(onSave).not.toHaveBeenCalled();
	});

	it("says what is missing before it can be added", () => {
		const { onSave } = open({ status: "draft", url: null });
		expect(addButton().getAttribute("aria-disabled")).toBe("true");
		const missing = addButton().getAttribute("aria-describedby") ?? "";
		expect(document.getElementById(missing)?.textContent).toBe(
			"This draft still needs an address.",
		);
		fireEvent.click(addButton());
		expect(onSave).not.toHaveBeenCalled();
	});

	it("has no such button for a block that is on the page", () => {
		open();
		expect(screen.queryByRole("button", { name: "Save and add to page" })).toBeNull();
	});
});

describe("BlockEditPanel focus", { timeout: 30_000 }, () => {
	it("starts in the first field, or on touch at the title", async () => {
		open();
		expect(document.activeElement).toBe(field("Title (optional)"));
		cleanup();
		await settle();
		vi.stubGlobal("matchMedia", () => ({
			matches: true,
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		open();
		expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Edit link" }));
	});

	it("puts a footer that leaves no room for the fields after them, and shows a failure there", async () => {
		const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
		const style = document.createElement("style");
		style.textContent = "[data-save-surface][data-in-flow]{position:static}";
		document.head.appendChild(style);
		try {
			const { onSave } = open();
			const surface = document.querySelector("[data-save-surface]") as HTMLElement;
			expect(surface.hasAttribute("data-in-flow")).toBe(false);
			const shown = vi.fn();
			surface.scrollIntoView = shown;
			height.mockReturnValue(window.innerHeight);
			onSave.mockResolvedValueOnce({
				status: "failed",
				failure: { text: "Couldn't save.", canRetry: true, signIn: false },
			});
			type("Title (optional)", "Work");
			expect(surface.hasAttribute("data-in-flow")).toBe(true);
			expect(shown).not.toHaveBeenCalled();
			save();
			await waitFor(() => expect(shown).toHaveBeenCalledWith({ block: "nearest" }));

			// The keyboard takes the footer out of the flow and back in. The person is typing.
			act(() => field("Title (optional)").focus());
			const root = document.documentElement;
			for (let round = 0; round < 2; round++) {
				root.setAttribute("data-keyboard", "");
				await waitFor(() => expect(surface.hasAttribute("data-in-flow")).toBe(false));
				root.removeAttribute("data-keyboard");
				await waitFor(() => expect(surface.hasAttribute("data-in-flow")).toBe(true));
			}
			expect(shown).toHaveBeenCalledTimes(1);

			// The next save that fails is another failure, also with the same words.
			onSave.mockResolvedValueOnce({
				status: "failed",
				failure: { text: "Couldn't save.", canRetry: true, signIn: false },
			});
			const tryAgain = () => fireEvent.click(screen.getByRole("button", { name: "Try again" }));
			tryAgain();
			await waitFor(() => expect(shown).toHaveBeenCalledTimes(2));

			// Seen above the keyboard: closing it must not scroll either.
			root.setAttribute("data-keyboard", "");
			await waitFor(() => expect(surface.hasAttribute("data-in-flow")).toBe(false));
			onSave.mockResolvedValueOnce({
				status: "failed",
				failure: { text: "Still couldn't save.", canRetry: true, signIn: false },
			});
			tryAgain();
			await waitFor(() => expect(surface.textContent).toContain("Still couldn't save."));
			root.removeAttribute("data-keyboard");
			await waitFor(() => expect(surface.hasAttribute("data-in-flow")).toBe(true));
			expect(shown).toHaveBeenCalledTimes(2);
		} finally {
			style.remove();
			document.documentElement.removeAttribute("data-keyboard");
		}
	});

	it("brings the focused field out from under a footer that grew, and leaves one that was scrolled away", () => {
		const grown: (() => void)[] = [];
		vi.stubGlobal(
			"ResizeObserver",
			class {
				grow: () => void;
				constructor(grow: () => void) {
					this.grow = grow;
				}
				observe(element: Element) {
					if (element.hasAttribute("data-save-surface")) grown.push(this.grow);
				}
				unobserve() {}
				disconnect() {}
			},
		);
		open();
		const title = field("Title (optional)");
		act(() => title.focus());
		title.scrollIntoView = vi.fn();
		const place = (element: Element, top: number, bottom: number) => {
			element.getBoundingClientRect = () => ({ top, bottom }) as DOMRect;
		};
		place(document.querySelector("[data-save-surface]") as Element, 481, 568);
		const grow = () =>
			act(() => {
				for (const report of grown) report();
			});
		place(title, 700, 744);
		grow();
		place(title, 400, 444);
		grow();
		expect(title.scrollIntoView).not.toHaveBeenCalled();
		place(title, 446, 490);
		grow();
		expect(title.scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
	});

	it("scrolls a focused field fully into view", () => {
		open();
		const address = field("Address");
		address.scrollIntoView = vi.fn();
		act(() => address.focus());
		expect(address.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
	});
});
