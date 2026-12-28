import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FrameworkProvider } from "fumadocs-core/framework";
import { SidebarDrawerContent, SidebarProvider } from "fumadocs-ui/components/sidebar/base";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DocsPhoneTools, DocsSidebarTop } from "../docs-menu";
import DocsSearchDialog from "../search";

// The real menu and the real dialog, on a page that is among its own search results.
const client = vi.hoisted(() => ({
	data: [] as { id: string; type: string; url: string; content: string }[],
}));
vi.mock("fumadocs-core/search/client", async () => {
	const { useState } = await import("react");
	return {
		useDocsSearch: () => {
			const [search, setSearch] = useState("");
			return {
				search,
				setSearch,
				query: { isLoading: false, data: search ? client.data : "empty" },
			};
		},
	};
});
const push = vi.fn();
const framework = {
	usePathname: () => "/docs/guide/apple-wallet",
	useParams: () => ({}),
	useRouter: () => ({ push, refresh() {} }),
};

function Guide() {
	const [open, setOpen] = useState(false);
	return (
		<FrameworkProvider {...framework}>
			<DocsSearchDialog open={open} onOpenChange={setOpen} />
			<SidebarProvider>
				<DocsPhoneTools />
				<div id="nd-page">
					<main id="main-content" tabIndex={-1}>
						<h2 id="certificates">
							<a href="#certificates">Certificates</a>
						</h2>
					</main>
				</div>
				<SidebarDrawerContent>
					<DocsSidebarTop />
					{/* Next.js handles the click itself, so the browser does not follow the link. */}
					<a href="/docs/guide/apple-wallet" onClick={(event) => event.preventDefault()}>
						Apple Wallet
					</a>
					<a href="/docs/guide/blocks" onClick={(event) => event.preventDefault()}>
						Blocks
					</a>
					<button type="button" onClick={() => setOpen(true)}>
						Open search
					</button>
				</SidebarDrawerContent>
			</SidebarProvider>
		</FrameworkProvider>
	);
}

beforeEach(() => {
	const url = "/docs/guide/apple-wallet";
	client.data = [
		{ id: "page", type: "page", url, content: "Apple Wallet" },
		{ id: "heading", type: "heading", url: `${url}#certificates`, content: "Certificates" },
	];
	vi.stubGlobal("matchMedia", () => ({
		matches: true,
		addEventListener() {},
		removeEventListener() {},
	}));
	globalThis.ResizeObserver ??= class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
	Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it.each([
	["the chosen heading", /^Certificates/, "#certificates a"],
	["the start of the text", /^Apple Wallet/, "#main-content"],
])(
	"closes the phone menu and moves to %s on the page that is already open",
	async (_, row, target) => {
		render(<Guide />);
		fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
		const page = document.getElementById("nd-page")!;
		await waitFor(() => expect(page.inert).toBe(true));
		const opener = screen.getByRole("button", { name: "Open search" });
		opener.focus();
		fireEvent.click(opener);
		fireEvent.change(await screen.findByRole("combobox"), { target: { value: "wallet" } });
		fireEvent.click(await screen.findByRole("option", { name: row }));
		await waitFor(() => expect(page.inert).toBe(false));
		expect(document.getElementById("nd-sidebar-mobile")?.dataset.state).toBe("closed");
		await waitFor(() => expect(document.activeElement).toBe(document.querySelector(target)));
	},
);

it("closes the phone menu when somebody picks the page that is already open in it", async () => {
	window.history.replaceState(null, "", "/docs/guide/apple-wallet");
	render(<Guide />);
	const trigger = screen.getByRole("button", { name: "Open menu" });
	fireEvent.click(trigger);
	const page = document.getElementById("nd-page")!;
	await waitFor(() => expect(page.inert).toBe(true));
	const row = screen.getByRole("link", { name: "Apple Wallet" });
	// These leave the menu alone: a click for a new tab, and another page, which Fumadocs handles.
	fireEvent.click(row, { metaKey: true });
	fireEvent.click(row, { ctrlKey: true });
	fireEvent.click(screen.getByRole("link", { name: "Blocks" }));
	expect(page.inert).toBe(true);
	row.focus();
	fireEvent.click(row);
	await waitFor(() => expect(page.inert).toBe(false));
	expect(trigger.getAttribute("aria-expanded")).toBe("false");
	expect(document.activeElement).toBe(trigger);
});
