import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import Link from "fumadocs-core/link";
import type { RootProvider as NextRootProvider } from "fumadocs-ui/provider/next";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Provider } from "../provider";
import type { Typed } from "../search-unavailable";

/** The search code, which arrives when the test says so. */
const search = vi.hoisted(() => {
	let arrive = () => {};
	const code = new Promise<void>((resolve) => {
		arrive = resolve;
	});
	return { loaded: 0, code, arrive };
});
// The Next.js version adds only the router, which has no page here.
vi.mock("fumadocs-ui/provider/next", async () => {
	const { RootProvider } = await import("fumadocs-ui/provider/base");
	const { FrameworkProvider } = await import("fumadocs-core/framework");
	return {
		RootProvider: ({
			components,
			...props
		}: ComponentProps<typeof RootProvider> &
			Pick<ComponentProps<typeof NextRootProvider>, "components">) => (
			<FrameworkProvider
				Link={components?.Link}
				usePathname={() => "/"}
				useParams={() => ({})}
				useRouter={() => ({ push() {}, refresh() {} })}
			>
				<RootProvider {...props} />
			</FrameworkProvider>
		),
	};
});
vi.mock("../search", async () => {
	search.loaded += 1;
	await search.code;
	const { useLayoutEffect, useState } = await import("react");
	return {
		// As the real dialog: it reads `typed` once it is on the screen, not while it is drawn.
		default: function Search({ open, typed }: { open: boolean; typed: { current: Typed } }) {
			const [got, setGot] = useState<Typed | null>(null);
			useLayoutEffect(() => setGot({ ...typed.current }), [typed]);
			return open && got ? (
				<p>
					Search is open with {got.text} from {got.start} to {got.end} {got.direction}
				</p>
			) : null;
		},
	};
});

window.matchMedia ??= vi.fn().mockReturnValue({
	matches: false,
	addListener() {},
	removeListener() {},
	addEventListener() {},
	removeEventListener() {},
});
afterEach(cleanup);

it("says which page of the list is open", () => {
	render(
		<Provider>
			<Link href="/docs" data-active={true}>
				Open page
			</Link>
			<Link href="/docs/guide/blocks" data-active={false}>
				Other page
			</Link>
		</Provider>,
	);
	const current = (name: string) => screen.getByRole("link", { name }).getAttribute("aria-current");
	expect(["Open page", "Other page"].map(current)).toEqual(["page", null]);
});

it("downloads search only when somebody opens it, and takes letters until it is there", async () => {
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true;
	};
	HTMLDialogElement.prototype.close = function () {
		this.open = false;
		this.dispatchEvent(new Event("close"));
	};
	render(<Provider>A page</Provider>);
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 100));
	});
	expect(search.loaded).toBe(0);

	fireEvent.keyDown(window, { key: "k", ctrlKey: true });
	expect(await screen.findByRole("dialog", { name: "Loading search…" })).toBeTruthy();
	const field = screen.getByRole("textbox", { name: "Search the docs" });
	// The browser focuses the first control of a dialog, and Space on a button would close it.
	expect(screen.getByRole("dialog").querySelector("input, button")).toBe(field);
	field.focus();
	fireEvent.change(field, { target: { value: "add block" } });
	// Words selected from their right end with the mouse held: no event tells of it yet.
	(field as HTMLInputElement).setSelectionRange(3, 6, "backward");
	search.arrive();
	expect(
		await screen.findByText("Search is open with add block from 3 to 6 backward"),
	).toBeTruthy();
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(search.loaded).toBe(1);
});
