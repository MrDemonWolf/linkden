import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FrameworkProvider } from "fumadocs-core/framework";
import { initAdvancedSearch } from "fumadocs-core/search/server";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { indexOptions } from "../../lib/search-index";

// The dialog with the real search client: only the network and the router are stand-ins.
vi.stubEnv("NEXT_PUBLIC_BASE_PATH", "/linkden");
const { default: DocsSearchDialog } = await import("../search");

const push = vi.fn();
const framework = {
	usePathname: () => "/",
	useParams: () => ({}),
	useRouter: () => ({ push, refresh() {} }),
};
const page = (url: string, title: string, content: string) => ({
	id: url,
	url,
	title,
	description: "",
	structuredData: { headings: [], contents: [{ heading: undefined, content }] },
});
// The page that only mentions the word comes first here, so the order proves the ranking ran.
const index = JSON.stringify(
	await initAdvancedSearch({
		...indexOptions,
		indexes: [
			page("/docs/guide/blocks", "Blocks", "wallet wallet wallet wallet"),
			page("/docs/guide/apple-wallet", "Apple Wallet", "Put your card on a phone."),
		],
	}).export(),
);

function Page() {
	const [open, setOpen] = useState(false);
	return (
		<FrameworkProvider {...framework}>
			<button type="button" onClick={() => setOpen(true)}>
				Open
			</button>
			<DocsSearchDialog open={open} onOpenChange={setOpen} />
		</FrameworkProvider>
	);
}
const load = vi.fn<(address: string) => Promise<Response>>();
const field = () => screen.getByRole<HTMLInputElement>("combobox", { name: "Search the docs" });
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const openIt = async () => {
	// The first time, the page waits for the search client.
	const opener = await screen.findByRole("button", { name: "Open" });
	opener.focus();
	fireEvent.click(opener);
	return opener;
};
const key = (name: string) => fireEvent.keyDown(document.activeElement!, { key: name });
const rest = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

beforeEach(async () => {
	vi.stubGlobal("fetch", load);
	globalThis.ResizeObserver ??= class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
	Element.prototype.scrollIntoView ??= () => {};
	await act(async () => void render(<Page />));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	push.mockClear();
});

it("loads the index under the base path, retries, ranks and opens the chosen page", async () => {
	load.mockRejectedValueOnce(new TypeError("offline"));
	load.mockImplementation(async () => new Response(index));
	await openIt();
	expect(load).not.toHaveBeenCalled();

	type("wallet");
	fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
	await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(2));
	expect(load.mock.calls).toEqual([["/linkden/api/search"], ["/linkden/api/search?retry=1"]]);
	expect(document.activeElement).toBe(field());
	const rows = screen.getAllByRole("option");
	expect(rows[0]?.textContent).toBe("Apple Wallet");
	await waitFor(() => expect(field().getAttribute("aria-activedescendant")).toBe(rows[0]?.id));

	const blocks = rows.findIndex((row) => row.textContent === "Blocks");
	for (let at = 0; at < blocks; at++) key("ArrowDown");
	await waitFor(() => expect(field().getAttribute("aria-activedescendant")).toBe(rows[blocks]?.id));
	key("Enter");
	expect(push).toHaveBeenCalledExactlyOnceWith("/docs/guide/blocks");
	await rest(20);
	expect(document.activeElement).toBe(document.body);
});

it("gives the focus back to what opened it", async () => {
	const opener = await openIt();
	await waitFor(() => expect(document.activeElement).toBe(field()));
	key("Escape");
	await waitFor(() => expect(document.activeElement).toBe(opener));

	await openIt();
	fireEvent.click(screen.getByRole("button", { name: "Close" }));
	await waitFor(() => expect(document.activeElement).toBe(opener));
});
