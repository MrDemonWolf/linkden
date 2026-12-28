import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import RootError from "../error";
import GlobalError from "../global-error";

const error = Object.assign(new Error("boom"), { digest: "1234567" });
const button = () => screen.getByRole("button");
const alertText = () => screen.getByRole("alert").textContent;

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
