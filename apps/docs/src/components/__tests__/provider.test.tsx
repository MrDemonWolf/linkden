import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";
import { Provider } from "../provider";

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
		RootProvider: (props: ComponentProps<typeof RootProvider>) => (
			<FrameworkProvider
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
	return { default: ({ open }: { open: boolean }) => (open ? <p>Search is open</p> : null) };
});

it("downloads search only when somebody opens it, and says so when that takes long", async () => {
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true;
	};
	HTMLDialogElement.prototype.close = function () {
		this.open = false;
		this.dispatchEvent(new Event("close"));
	};
	window.matchMedia ??= vi.fn().mockReturnValue({
		matches: false,
		addListener() {},
		removeListener() {},
		addEventListener() {},
		removeEventListener() {},
	});
	render(<Provider>A page</Provider>);
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 100));
	});
	expect(search.loaded).toBe(0);

	fireEvent.keyDown(window, { key: "k", ctrlKey: true });
	expect(await screen.findByRole("dialog", { name: "Loading search…" })).toBeTruthy();
	search.arrive();
	expect(await screen.findByText("Search is open")).toBeTruthy();
	expect(screen.queryByRole("dialog")).toBeNull();
	expect(search.loaded).toBe(1);
});
