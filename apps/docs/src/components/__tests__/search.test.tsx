import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FrameworkProvider } from "fumadocs-core/framework";
import type { SortedResult } from "fumadocs-core/search";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DocsSearchDialog from "../search";

interface Query {
	isLoading: boolean;
	data?: SortedResult[] | "empty";
	error?: Error;
}

/** What the search client reports, and the address it was asked to load the index from. */
const client = vi.hoisted(() => ({
	query: {} as Query,
	from: [] as string[],
	searched: [] as string[],
}));
vi.mock("fumadocs-core/search/client/orama-static", () => ({
	oramaStaticClient: ({ from }: { from: string }) => {
		client.from.push(from);
		return { search: (query: string) => client.searched.push(query) };
	},
}));
vi.mock("fumadocs-core/search/client", async () => {
	const { useState } = await import("react");
	return {
		useDocsSearch: (options: { client: { search: (query: string) => unknown } }) => {
			const [search, setSearch] = useState("");
			if (search) options.client.search(search);
			return { search, setSearch, query: client.query };
		},
	};
});
const framework = {
	usePathname: () => "/",
	useParams: () => ({}),
	useRouter: () => ({ push() {}, refresh() {} }),
};

const page = (content: string): SortedResult => ({
	id: content,
	type: "page",
	url: `/docs/${content}`,
	content,
});
const show = () =>
	render(
		<FrameworkProvider {...framework}>
			<DocsSearchDialog open onOpenChange={() => {}} />
		</FrameworkProvider>,
	);
const type = (value: string) =>
	fireEvent.change(screen.getByRole("combobox", { name: "Search the docs" }), {
		target: { value },
	});
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const status = () => screen.getByRole("status").textContent;

beforeEach(() => {
	vi.useFakeTimers();
	client.from = [];
	client.query = { isLoading: false, data: "empty" };
	globalThis.ResizeObserver ??= class {
		observe() {}
		unobserve() {}
		disconnect() {}
	} as unknown as typeof ResizeObserver;
	Element.prototype.scrollIntoView ??= () => {};
	return () => {
		cleanup();
		vi.useRealTimers();
	};
});

describe("search dialog", () => {
	it("starts with four links, a Close button and an empty status line", () => {
		show();
		expect(screen.getAllByRole("option").map((row) => row.textContent)).toEqual([
			"Deploy your page",
			"Add blocks",
			"Use your own domain",
			"Troubleshooting",
		]);
		expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
		expect(status()).toBe("");
	});

	it("goes on after the letters typed while it was downloading", () => {
		render(
			<FrameworkProvider {...framework}>
				<DocsSearchDialog
					open
					onOpenChange={() => {}}
					typed={{ current: { text: "add b", start: 2, end: 2 } }}
				/>
			</FrameworkProvider>,
		);
		const field = screen.getByRole<HTMLInputElement>("combobox", { name: "Search the docs" });
		expect(field.value).toBe("add b");
		expect(document.activeElement).toBe(field);
		// Not selected, which the next letter would replace, and where the caret was.
		expect([field.selectionStart, field.selectionEnd]).toEqual([2, 2]);
	});

	it("reads each state once, 500ms after the last key", () => {
		show();
		const line = screen.getByRole("status");
		const said: string[] = [];
		const record = () => {
			if (line.textContent && line.textContent !== said.at(-1)) said.push(line.textContent);
		};
		client.query = { isLoading: true };
		type("w");
		wait(499);
		record();
		type("wa");
		wait(499);
		record();
		expect(said).toEqual([]);
		wait(1);
		record();
		client.query = { isLoading: false, data: [page("wallet")] };
		type("wal");
		expect(status()).toBe("");
		wait(499);
		record();

		wait(1);
		record();
		wait(5000);
		record();
		expect(said).toEqual(["Searching…", "1 result"]);
		expect(screen.getByRole("status")).toBe(line);
	});

	it("says a result again only after a new pause, and starts empty when opened again", () => {
		const dialog = (open: boolean) => (
			<FrameworkProvider {...framework}>
				<DocsSearchDialog open={open} onOpenChange={() => {}} />
			</FrameworkProvider>
		);
		const { rerender } = render(dialog(true));
		client.query = { isLoading: false, data: [page("wallet")] };
		type("wallet");
		wait(500);
		expect(status()).toBe("1 result");
		type("walletx");
		wait(100);
		type("wallet");
		expect(status()).toBe("");
		wait(499);
		expect(status()).toBe("");
		wait(1);
		expect(status()).toBe("1 result");

		rerender(dialog(false));
		wait(1000);
		rerender(dialog(true));
		expect(screen.getByRole<HTMLInputElement>("combobox").value).toBe("wallet");
		expect(status()).toBe("");
		wait(500);
		expect(status()).toBe("1 result");
	});

	it("names a hit with its snippet and page", () => {
		show();
		const long = `${"Some words before it. ".repeat(10)}Your <mark>wallet</mark> card. ${"More words. ".repeat(15)}`;
		client.query = {
			isLoading: false,
			data: [
				page("wallet"),
				{ id: "hit", type: "text", url: "/docs/wallet#a", content: long } as SortedResult,
			],
		};
		type("wallet");
		const name = screen.getAllByRole("option")[1]?.textContent ?? "";
		expect(name).toContain("Your wallet card.");
		expect(name.length).toBeLessThan(160);
		expect(name).toMatch(/\. In wallet$/);
	});

	it("counts results", () => {
		show();
		client.query = { isLoading: false, data: [page("a"), page("b"), page("c")] };
		type("a");
		wait(500);
		expect(status()).toBe("3 results");
	});

	it("names the word that found nothing and leads to the docs", () => {
		show();
		client.query = { isLoading: false, data: [] };
		type("zebra");
		wait(500);
		expect(status()).toBe("No results for “zebra”. Try a shorter word, or browse the docs.");
		expect(screen.getByRole("link", { name: "browse the docs" }).getAttribute("href")).toBe(
			"/docs",
		);
	});

	it("searches for the words that count and keeps the typed ones in the message", () => {
		show();
		client.query = { isLoading: false, data: [] };
		type("zebras not running");
		wait(500);
		expect(client.searched.at(-1)).toBe("zebra runn");
		expect(status()).toContain("No results for “zebras not running”.");
	});

	it("asks for the index again after a failed load", () => {
		show();
		client.query = { isLoading: false, error: new Error("offline") };
		type("wallet");
		wait(500);
		expect(status()).toBe("Couldn't load search. Check your connection, then try again.");
		expect(new Set(client.from)).toEqual(new Set(["/api/search"]));
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(client.from.at(-1)).toBe("/api/search?retry=1");
		expect(document.activeElement).toBe(screen.getByRole("combobox"));
	});

	it("gives the focus to the search button that is there when the opener is gone", () => {
		const button = (className: string) => {
			const element = document.body.appendChild(document.createElement("button"));
			element.className = className;
			return element;
		};
		const dialog = (open: boolean) => (
			<FrameworkProvider {...framework}>
				<DocsSearchDialog open={open} onOpenChange={() => {}} />
			</FrameworkProvider>
		);
		const icon = button("ld-search-icon");
		icon.focus();
		const { rerender } = render(dialog(true));
		icon.remove();
		const field = button("ld-search-field");
		rerender(dialog(false));
		wait(0);
		expect(document.activeElement).toBe(field);
		field.remove();
	});
});
