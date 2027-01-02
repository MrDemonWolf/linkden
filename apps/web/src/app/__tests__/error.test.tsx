import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.hoisted(() => vi.fn());
const nav = vi.hoisted(() => ({ path: "/some-page" }));
const env = vi.hoisted(() => ({
	NEXT_PUBLIC_SITE_URL: "https://page.example.test" as string | undefined,
}));
vi.mock("@linkden/env/web", () => ({ env }));
vi.mock("next/font/google", () => ({
	Montserrat: () => ({ variable: "heading__variable" }),
	Roboto: () => ({ variable: "body__variable" }),
}));
vi.mock("next/navigation", () => ({
	usePathname: () => nav.path,
	useRouter: () => ({ refresh }),
}));

import { lateErrorPage } from "@/components/page-load-error";
import AdminError from "../admin/error";
import RootError from "../error";
import GlobalError from "../global-error";

const error = Object.assign(new Error("boom"), { digest: "1234567" });
const button = () => screen.getByRole("button");
const alertText = () => screen.getByRole("alert").textContent;

// Both pages load their message on demand. Once loaded it draws at once, as every test below expects.
beforeAll(async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	// A slow first transform here would run into the 3 seconds after which the plain page stays.
	await import("@/components/branded-error");
	for (const page of [
		<RootError key="1" error={error} reset={vi.fn()} />,
		<GlobalError key="2" error={error} />,
	]) {
		render(page);
		// Until then the page is not empty.
		expect(document.body.textContent).toContain("Something went wrong");
		expect(screen.queryByRole("button")).toBeNull();
		// Only the branded page says this. The plain one has a "Try again" button too.
		await screen.findByText("The lights went out");
		cleanup();
	}
}, 60_000);
beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(1_700_000_000_000);
	vi.spyOn(console, "error").mockImplementation(() => {});
	document.title = "The page that failed";
});
afterEach(() => {
	cleanup();
	// The last retry is remembered outside the component until the page has been gone for a second.
	vi.advanceTimersByTime(1_000);
	vi.useRealTimers();
	vi.restoreAllMocks();
	refresh.mockClear();
	nav.path = "/some-page";
	env.NEXT_PUBLIC_SITE_URL = "https://page.example.test";
});

describe("root error page", () => {
	it("holds the tab title when the failed page's own title arrives late", async () => {
		const { unmount } = render(<RootError error={error} reset={vi.fn()} />);
		document.title = "Late title";
		await act(async () => {});
		expect(document.title).toBe("Something went wrong");
		unmount();
		expect(document.title).toBe("Late title");
	});

	it("names the tab, offers two ways on and gives the reference last", () => {
		const { container, unmount } = render(<RootError error={error} reset={vi.fn()} />);
		expect(document.title).toBe("Something went wrong");
		expect(button().textContent).toContain("Try again");
		// Never "/": in split mode that is the owner's sign-in, and a browser cannot tell the mode.
		const home = screen.getByRole("link", { name: "Go to the home page" });
		expect(home.tagName).toBe("A");
		expect(home.getAttribute("href")).toBe("https://page.example.test");
		expect(container.textContent).toMatch(/Error reference: 1234567$/);
		unmount();
		expect(document.title).toBe("The page that failed");
	});

	it("leaves the home link out when the public address is unknown", () => {
		env.NEXT_PUBLIC_SITE_URL = undefined;
		render(<RootError error={error} reset={vi.fn()} />);
		expect(screen.queryByRole("link")).toBeNull();
		expect(button().textContent).toContain("Try again");
	});

	it("shows that a retry is running, ignores a second press, then says that it failed", () => {
		const reset = vi.fn();
		render(<RootError error={error} reset={reset} />);
		button().focus();
		fireEvent.click(button());
		fireEvent.click(button());
		expect(refresh).toHaveBeenCalledOnce();
		expect(reset).toHaveBeenCalledOnce();
		expect(button().getAttribute("aria-busy")).toBe("true");
		expect(button().hasAttribute("disabled")).toBe(false);
		expect(document.activeElement).toBe(button());
		expect(screen.getByRole("alert").textContent).toContain("Try again in a moment.");

		act(() => vi.advanceTimersByTime(399));
		expect(button().getAttribute("aria-busy")).toBe("true");
		act(() => vi.advanceTimersByTime(1));
		expect(button().getAttribute("aria-busy")).not.toBe("true");
		expect(screen.getByRole("alert").textContent).toContain("That didn't work.");

		fireEvent.click(button());
		expect(refresh).toHaveBeenCalledTimes(2);
		// The second press takes the first result away until its own is in.
		expect(button().getAttribute("aria-busy")).toBe("true");
		expect(alertText()).toContain("Try again in a moment.");
		expect(alertText()).not.toContain("That didn't work.");

		act(() => vi.advanceTimersByTime(400));
		expect(button().getAttribute("aria-busy")).not.toBe("true");
		expect(alertText()).toContain("That didn't work.");
	});

	it("remembers the attempt and gives focus back when the failed retry mounts a new boundary", () => {
		const first = render(<RootError error={error} reset={vi.fn()} />);
		fireEvent.click(button());
		first.unmount();
		render(<RootError error={error} reset={vi.fn()} />);
		// Still "Trying again…", so the result waits.
		expect(button().getAttribute("aria-busy")).toBe("true");
		expect(alertText()).toContain("Try again in a moment.");
		expect(alertText()).not.toContain("That didn't work.");
		expect(document.activeElement).toBe(button());

		act(() => vi.advanceTimersByTime(400));
		expect(button().getAttribute("aria-busy")).not.toBe("true");
		expect(alertText()).toContain("That didn't work.");
	});

	it("remembers a retry from the editor's error page when the whole editor breaks after it", () => {
		const editor = render(<AdminError error={error} reset={vi.fn()} />);
		fireEvent.click(button());
		editor.unmount();
		render(<RootError error={error} reset={vi.fn()} />);
		expect(button().getAttribute("aria-busy")).toBe("true");
		act(() => vi.advanceTimersByTime(400));
		expect(alertText()).toContain("That didn't work.");
	});

	it("says at once that a slow retry failed", () => {
		const first = render(<RootError error={error} reset={vi.fn()} />);
		fireEvent.click(button());
		act(() => vi.advanceTimersByTime(45_000));
		first.unmount();
		render(<RootError error={error} reset={vi.fn()} />);
		expect(alertText()).toContain("That didn't work.");
		expect(button().getAttribute("aria-busy")).not.toBe("true");
	});

	it("keeps the den dark when the failed retry mounts a new boundary", () => {
		const still = () => document.querySelector(".den-scene")!.classList.contains("den-still");
		const first = render(<RootError error={error} reset={vi.fn()} />);
		expect(still()).toBe(false);
		fireEvent.click(button());
		first.unmount();
		render(<RootError error={error} reset={vi.fn()} />);
		expect(still()).toBe(true);
	});

	it("treats a crash after a retry that worked as a new one", () => {
		const first = render(<RootError error={error} reset={vi.fn()} />);
		fireEvent.click(button());
		first.unmount();
		vi.advanceTimersByTime(1_000);
		render(<RootError error={error} reset={vi.fn()} />);
		expect(alertText()).toContain("Try again in a moment.");
		expect(button().getAttribute("aria-busy")).not.toBe("true");
		expect(document.activeElement).toBe(document.body);
	});

	it("forgets a retry when another page's error page takes over", () => {
		const first = render(<RootError error={error} reset={vi.fn()} />);
		fireEvent.click(button());
		act(() => vi.advanceTimersByTime(5_000));
		first.unmount();
		nav.path = "/another-page";
		const second = render(<RootError error={error} reset={vi.fn()} />);
		expect(alertText()).toContain("Try again in a moment.");
		act(() => vi.advanceTimersByTime(60_000));
		second.unmount();
		nav.path = "/some-page";
		render(<RootError error={error} reset={vi.fn()} />);
		expect(alertText()).toContain("Try again in a moment.");
		expect(document.activeElement).toBe(document.body);
	});
});

it("on the owner's page shows a plain card with a button that says it is working", () => {
	nav.path = "/";
	render(<RootError error={error} reset={vi.fn()} />);
	expect(alertText()).toContain("This page didn't load");
	expect(document.body.textContent).not.toContain("LinkDen");
	button().focus();
	fireEvent.click(button());
	expect(button()).toHaveTextContent("Trying again…");
	expect(button()).toHaveAttribute("aria-busy", "true");
	expect(button()).toHaveFocus();
});

it("falls back to the plain card when the branded page can't be loaded", async () => {
	vi.useRealTimers();
	vi.resetModules();
	vi.doMock("@/components/branded-error", () => {
		throw new Error("offline");
	});
	const { default: Fresh } = await import("../error");
	render(<Fresh error={error} reset={vi.fn()} />);
	expect((await screen.findByRole("alert")).textContent).toContain("This page didn't load");
	expect(document.title).toBe("This page didn't load");
	vi.doUnmock("@/components/branded-error");
	vi.useFakeTimers();
});

it("gives a stalled download the plain page, and keeps it when the branded page arrives after all", async () => {
	let arrive = (_page: () => React.ReactNode) => {};
	const Late = lateErrorPage(
		() =>
			new Promise<() => React.ReactNode>((resolve) => {
				arrive = resolve;
			}),
	);
	render(<Late />);
	await act(() => vi.advanceTimersByTimeAsync(2_999));
	expect(document.body.textContent).toBe("Something went wrong");
	expect(screen.queryByRole("alert")).toBeNull();
	await act(() => vi.advanceTimersByTimeAsync(1));
	expect(alertText()).toContain("This page didn't load");
	button().focus();
	arrive(() => "The branded page");
	await act(() => vi.advanceTimersByTimeAsync(1_000));
	expect(button()).toHaveFocus();
});

describe("global error page", () => {
	it("is a complete document that needs no provider", () => {
		const html = renderToStaticMarkup(<GlobalError error={error} />);
		expect(html).toMatch(/^<html lang="en">/);
		expect(html).toContain("<title>Something went wrong</title>");
		expect(html.match(/<h1[ >]/g)).toHaveLength(1);
		expect(html).toContain("The lights went out");
		expect(html).toContain("Error reference: ");
		expect(html).toContain("Try again</");
	});
});
