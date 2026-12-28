// The editor beside the real drawn page, which can hold a contact form of its own.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PreviewOverrides } from "@/components/admin/page-preview";
import {
	allowSlowImports,
	block as fixture,
	pageData,
} from "@/components/public/__tests__/page-fixture";

allowSlowImports();

const server = vi.hoisted(() => ({ blocks: [] as unknown[], page: {} as unknown }));
vi.mock("@linkden/env/web", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://public.example" } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("../icon-picker", () => ({ IconPicker: () => <button type="button">icon</button> }));
vi.mock("@/utils/trpc", () => {
	const query = (key: string, run: () => unknown) => ({
		queryOptions: () => ({ queryKey: [key], queryFn: async () => run() }),
		queryKey: () => [key],
	});
	return {
		trpc: {
			public: { getPage: query("page", () => server.page) },
			blocks: { list: query("blocks", () => server.blocks) },
			settings: {
				getAll: query("settings", () => ({ contact_form_enabled: "true", vcard_enabled: "true" })),
			},
			publication: {
				status: query("status", () => ({ mode: "direct", scheduler: { configured: false } })),
			},
		},
	};
});

import { PreviewColumn } from "../../preview-column";
import { PreviewSlotState } from "../../preview-slot";
import { BlockEditPanel } from "../block-edit-panel";
import { BlockEditSheet } from "../block-edit-sheet";
import type { Block } from "../builder-constants";

const row = (type: string, more: Record<string, unknown>) =>
	({
		...fixture(type, { id: type, title: `My ${type}`, ...more }),
		isEnabled: true,
		status: "published",
		scheduledStart: null,
		scheduledEnd: null,
	}) as unknown as Block;
const FORM = row("connect", { config: { displayMode: "inline" } });
const CARD = row("vcard", { config: { fullName: "Alex Kim" } });
const NEW = { ...FORM, id: "new", title: "New form", status: "draft" } as Block;

const onSave = vi.fn();
const request = vi.fn(() => new Promise<Response>(() => {}));

/** As the blocks page places them: the sheet below 1024px, else the editor and the column. */
function Page({ block, isLg }: { block: Block; isLg: boolean }) {
	const [edits, setEdits] = useState<Partial<Block> | null>(null);
	const edited = { ...block, ...edits };
	const overrides = { blocks: [edited] } as unknown as PreviewOverrides;
	const panel = (
		<BlockEditPanel
			block={edited}
			savedBlock={block}
			onChange={setEdits}
			onSave={onSave}
			onRebase={() => {}}
			onClose={() => {}}
			isSaving={false}
		/>
	);
	return isLg ? (
		<PreviewSlotState value={{ overrides, focusBlockId: block.id }}>
			{panel}
			<PreviewColumn />
		</PreviewSlotState>
	) : (
		<BlockEditSheet type={block.type} overrides={overrides} focusBlockId={block.id}>
			{panel}
		</BlockEditSheet>
	);
}

beforeEach(() => {
	onSave.mockReset().mockResolvedValue({ status: "saved" });
	request.mockClear();
	vi.stubGlobal("fetch", request);
	server.page = pageData({ contactFormEnabled: true, vcardEnabled: true });
	Element.prototype.scrollIntoView = vi.fn();
	Element.prototype.getAnimations ??= () => [];
});
afterEach(async () => {
	cleanup();
	await act(() => new Promise((resolve) => setTimeout(resolve, 120)));
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const drawn = <T extends Element>(selector: string) =>
	document.querySelector<T>(`.public-scope form ${selector}`) as T;
const nested = () => document.querySelectorAll("form form").length;

it.each([
	["phone, Contact form", 390, FORM],
	["phone, Contact card", 390, CARD],
	["phone, new block", 390, NEW],
	["tablet, Contact form", 820, FORM],
	["desktop, Contact form", 1440, FORM],
	["desktop, Contact card", 1440, CARD],
	["desktop, new block", 1440, NEW],
])("keeps the drawn form out of the editor's own: %s", async (_, width, block) => {
	vi.stubGlobal("matchMedia", (query: string) => ({
		matches: width >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Number.POSITIVE_INFINITY),
		addEventListener: () => {},
		removeEventListener: () => {},
	}));
	const warned = vi.spyOn(console, "error").mockImplementation(() => {});
	server.blocks = block === NEW ? [FORM, CARD, NEW] : [FORM, CARD];
	const isLg = width >= 1024;
	render(
		<QueryClientProvider client={new QueryClient()}>
			<Page block={block} isLg={isLg} />
		</QueryClientProvider>,
	);
	expect(nested()).toBe(0);
	// Something to save, so a save that should not happen would show.
	fireEvent.change(document.getElementById("edit-title") as HTMLInputElement, {
		target: { value: "Changed" },
	});
	if (!isLg) fireEvent.click(screen.getByRole("button", { name: "Preview" }));
	await waitFor(() => expect(drawn("[id^=connect-email]")).toBeTruthy());
	expect.soft(nested()).toBe(0);
	expect.soft(warned.mock.calls.flat().join(" ")).not.toContain("<form>");

	// jsdom ignores `inert`, which keeps people out of the drawn page in a browser.
	expect(drawn("").closest("[inert]")).not.toBeNull();
	for (const [id, value] of [
		["fname", "Sam"],
		["lname", "Lee"],
		["email", "sam@example.com"],
	]) {
		fireEvent.change(drawn(`[id^=connect-${id}]`), { target: { value } });
	}
	fireEvent.click(drawn("[type=checkbox]"));
	fireEvent.keyDown(drawn("[id^=connect-email]"), { key: "Enter" });
	fireEvent.click(drawn("[type=submit]"));
	await act(async () => {});
	expect(onSave).not.toHaveBeenCalled();
	expect(request).not.toHaveBeenCalled();

	// Back in the fields the closed picture is still there, and Enter saves.
	if (!isLg) fireEvent.click(screen.getByRole("button", { name: "Edit" }));
	expect(nested()).toBe(0);
	fireEvent.keyDown(document.getElementById("edit-title") as HTMLElement, { key: "Enter" });
	expect(onSave).toHaveBeenCalledTimes(1);
	await act(async () => {});
});
