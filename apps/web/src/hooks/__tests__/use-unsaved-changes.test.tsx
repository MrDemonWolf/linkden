import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	requestDiscard,
	useDiscardRequest,
	useLeaveNavigation,
	useUnsavedChanges,
} from "../use-unsaved-changes";

function Form({ dirty, saving }: { dirty: boolean; saving?: boolean }) {
	useUnsavedChanges(dirty, saving);
	return null;
}

function Page({ a, b }: { a: boolean; b: boolean }) {
	return (
		<>
			<Form dirty={a} />
			<Form dirty={b} />
			<a href="/admin/design">Design</a>
			<a href="/api/admin/wallet-pass" download>
				Download pass
			</a>
		</>
	);
}

/** Click the in-app link; returns whether navigation went ahead. */
function clickLink(link: HTMLElement) {
	return fireEvent.click(link);
}

describe("useUnsavedChanges", () => {
	let confirm: ReturnType<typeof vi.fn>;
	// jsdom can't navigate; stop the anchor's default action after the guard ran.
	const swallow = (e: Event) => e.preventDefault();

	beforeEach(() => {
		confirm = vi.fn(() => false);
		vi.stubGlobal("confirm", confirm);
		document.addEventListener("click", swallow);
	});
	afterEach(() => {
		cleanup();
		document.removeEventListener("click", swallow);
		vi.unstubAllGlobals();
		delete (window as { navigation?: EventTarget }).navigation;
	});

	it("asks once however many forms are dirty, and blocks on cancel", () => {
		const { getByText, rerender } = render(<Page a b />);
		const cancelled = !clickLink(getByText("Design"));
		expect(confirm).toHaveBeenCalledTimes(1);
		expect(cancelled).toBe(true);

		// All clean again: the guard is gone.
		rerender(<Page a={false} b={false} />);
		confirm.mockClear();
		clickLink(getByText("Design"));
		expect(confirm).not.toHaveBeenCalled();
	});

	it("does not ask about a download link, which leaves nothing", () => {
		const { getByText } = render(<Page a b />);
		clickLink(getByText("Download pass"));
		expect(confirm).not.toHaveBeenCalled();
	});

	it("lets other ways out ask the same question, and only while dirty", async () => {
		const { rerender } = render(<Page a b />);
		expect(await requestDiscard()).toBe(false);
		confirm.mockReturnValue(true);
		expect(await requestDiscard()).toBe(true);

		rerender(<Page a={false} b={false} />);
		confirm.mockClear();
		expect(await requestDiscard()).toBe(true);
		expect(confirm).not.toHaveBeenCalled();
	});

	it("confirms browser Back/Forward through the Navigation API", () => {
		const navigation = new EventTarget();
		(window as { navigation?: EventTarget }).navigation = navigation;
		const navigate = (navigationType: string) => {
			const e = Object.assign(new Event("navigate", { cancelable: true }), { navigationType });
			navigation.dispatchEvent(e);
			return e;
		};

		const { rerender } = render(<Page a b={false} />);
		expect(navigate("traverse").defaultPrevented).toBe(true);
		expect(confirm).toHaveBeenCalledTimes(1);
		// Pushes come from link clicks, which the click guard already asked about.
		expect(navigate("push").defaultPrevented).toBe(false);

		confirm.mockReturnValue(true);
		expect(navigate("traverse").defaultPrevented).toBe(false);

		rerender(<Page a={false} b={false} />);
		confirm.mockClear();
		navigate("traverse");
		expect(confirm).not.toHaveBeenCalled();
	});

	it("asks in the new words, and skips a move to the current address", () => {
		const navigation = new EventTarget();
		(window as { navigation?: EventTarget }).navigation = navigation;
		const back = (url: string) => {
			const e = Object.assign(new Event("navigate", { cancelable: true }), {
				navigationType: "traverse",
				destination: { url },
			});
			navigation.dispatchEvent(e);
			return e;
		};
		const { rerender } = render(<Page a b={false} />);
		expect(back(window.location.href).defaultPrevented).toBe(false);
		expect(confirm).not.toHaveBeenCalled();
		expect(back("http://localhost/admin/inbox").defaultPrevented).toBe(true);
		expect(confirm).toHaveBeenCalledExactlyOnceWith(
			"Leave without saving? Your changes on this page will be lost.",
		);
		// The form is still dirty, so the guard is still there.
		expect(back("http://localhost/admin/inbox").defaultPrevented).toBe(true);

		// While it saves, nothing can be said to be lost.
		rerender(<Form dirty saving />);
		expect(back("http://localhost/admin/inbox").defaultPrevented).toBe(true);
		expect(confirm).toHaveBeenLastCalledWith(
			"Leave this page now? A save may still finish. Changes it doesn't save will be lost.",
		);
	});

	it("stops a reload without a Navigation API", () => {
		const { rerender } = render(<Page a b={false} />);
		const reload = () => {
			const e = new Event("beforeunload", { cancelable: true });
			window.dispatchEvent(e);
			return e.defaultPrevented;
		};
		expect(reload()).toBe(true);
		rerender(<Page a={false} b={false} />);
		expect(reload()).toBe(false);
	});
});

describe("requestDiscard", () => {
	const push = vi.fn();
	function Host() {
		const request = useDiscardRequest();
		useLeaveNavigation(push);
		return request ? (
			<div role="alertdialog">
				{request.kind}
				<button type="button" onClick={() => request.settle(false)}>
					Keep
				</button>
				<button type="button" onClick={() => request.settle(true)}>
					Leave
				</button>
			</div>
		) : null;
	}
	const press = (name: string) =>
		act(async () => {
			fireEvent.click(screen.getByRole("button", { name }));
		});
	const followed = vi.fn((e: Event) => e.preventDefault());

	beforeEach(() => {
		push.mockClear();
		followed.mockClear();
		document.addEventListener("click", followed);
		vi.stubGlobal(
			"confirm",
			vi.fn(() => false),
		);
	});
	afterEach(() => {
		cleanup();
		document.removeEventListener("click", followed);
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("answers true at once when nothing is dirty", async () => {
		render(<Host />);
		await expect(requestDiscard()).resolves.toBe(true);
		expect(screen.queryByRole("alertdialog")).toBeNull();
	});

	it("gives the first question a no when a second one comes", async () => {
		render(
			<>
				<Host />
				<Form dirty />
			</>,
		);
		let first: Promise<boolean> | undefined;
		let second: Promise<boolean> | undefined;
		act(() => {
			first = requestDiscard("page");
			second = requestDiscard("block");
		});
		await expect(first).resolves.toBe(false);
		expect(screen.getByRole("alertdialog").textContent).toContain("block");
		await press("Leave");
		await expect(second).resolves.toBe(true);
	});

	it("answers no when the host goes away", async () => {
		const { rerender } = render(
			<>
				<Host key="host" />
				<Form key="form" dirty />
			</>,
		);
		let answer: Promise<boolean> | undefined;
		act(() => {
			answer = requestDiscard();
		});
		rerender(<Form key="form" dirty />);
		await expect(answer).resolves.toBe(false);
	});

	it("holds a link back, follows it once on Leave, and never on Keep", async () => {
		render(
			<>
				<Host />
				<Page a b />
			</>,
		);
		const link = screen.getByText("Design");
		fireEvent.click(link);
		expect(followed).not.toHaveBeenCalled();
		await press("Keep");
		expect(screen.queryByRole("alertdialog")).toBeNull();

		fireEvent.click(link);
		const presses = followed.mock.calls.length;
		await press("Leave");
		const links = followed.mock.calls.slice(presses).filter(([e]) => e.target === link);
		expect(links).toHaveLength(1);
		expect(window.confirm).not.toHaveBeenCalled();
	});

	it("asks again after Leave once something new is typed", async () => {
		render(
			<>
				<Host />
				<Page a b />
				<input aria-label="Title" />
			</>,
		);
		const isReloadStopped = () => {
			const event = new Event("beforeunload", { cancelable: true });
			window.dispatchEvent(event);
			return event.defaultPrevented;
		};
		fireEvent.click(screen.getByText("Design"));
		await press("Leave");
		// `followed` stopped the link, so the page is still here.
		expect(isReloadStopped()).toBe(false);
		fireEvent.input(screen.getByLabelText("Title"), { target: { value: "New" } });
		expect(isReloadStopped()).toBe(true);
		fireEvent.click(screen.getByText("Design"));
		expect(screen.getByRole("alertdialog")).toBeTruthy();
	});

	it("asks about the block, not the page, for a link to the same page with another query", async () => {
		const before = window.location.href;
		window.history.replaceState(null, "", "/admin/links");
		render(
			<>
				<Host />
				<Page a b />
				<a href="/admin/links?filter=drafts">See drafts</a>
			</>,
		);
		fireEvent.click(screen.getByText("See drafts"));
		expect(screen.getByRole("alertdialog").textContent).toContain("block");
		await press("Keep");
		fireEvent.click(screen.getByText("Design"));
		expect(screen.getByRole("alertdialog").textContent).toContain("page");
		window.history.replaceState(null, "", before);
	});

	it("asks about a running save, not a loss, for the same link while the block saves", async () => {
		const before = window.location.href;
		window.history.replaceState(null, "", "/admin/links");
		function Editor({ isSaving }: { isSaving: boolean }) {
			useUnsavedChanges(true, isSaving);
			return <a href="/admin/links?filter=drafts">See drafts</a>;
		}
		const page = (isSaving: boolean) => (
			<>
				<Host />
				<Editor isSaving={isSaving} />
				<a href="/admin/design">Design</a>
			</>
		);
		const kind = (link: string) => {
			fireEvent.click(screen.getByText(link));
			return screen.getByRole("alertdialog").firstChild?.textContent;
		};
		const { rerender } = render(page(true));
		expect(kind("See drafts")).toBe("saving");
		await press("Keep");
		expect(kind("Design")).toBe("page-saving");
		await press("Keep");
		rerender(page(false));
		expect(kind("See drafts")).toBe("block");
		await press("Keep");
		expect(kind("Design")).toBe("page");
		window.history.replaceState(null, "", before);
	});

	it("opens the address itself when the menu that held the link has closed", async () => {
		const { rerender } = render(
			<>
				<Host key="host" />
				<Page key="page" a b />
			</>,
		);
		fireEvent.click(screen.getByText("Design"));
		rerender(
			<>
				<Host key="host" />
				<Form dirty key="form" />
			</>,
		);
		await press("Leave");
		expect(push).toHaveBeenCalledExactlyOnceWith("/admin/design");
	});

	it.each([
		["Cmd", { metaKey: true }, "/admin/design", {}],
		["Ctrl", { ctrlKey: true }, "/admin/design", {}],
		["Shift", { shiftKey: true }, "/admin/design", {}],
		["the middle button", { button: 1 }, "/admin/design", {}],
		["a download", {}, "/api/file", { download: "" }],
		["a new tab", {}, "/admin/design", { target: "_blank" }],
		["the same page", {}, "#top", {}],
		["another site", {}, "https://example.com/", {}],
	])("never asks about %s", (_name, init, href, attributes) => {
		render(
			<>
				<Host />
				<Form dirty />
				<a href={href} {...attributes}>
					Theme
				</a>
			</>,
		);
		fireEvent.click(screen.getByText("Theme"), init);
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(followed).toHaveBeenCalledOnce();
	});
});
