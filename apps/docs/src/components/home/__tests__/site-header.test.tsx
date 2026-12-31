import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { SiteHeader } from "../site-header";

vi.mock("fumadocs-ui/contexts/search", () => ({
	useSearchContext: () => ({ hotKey: [], setOpenSearch: vi.fn() }),
}));

beforeEach(() => {
	vi.stubGlobal("matchMedia", () => ({ addEventListener() {}, removeEventListener() {} }));
	render(<SiteHeader brand="LinkDen" />);
	return () => {
		cleanup();
		vi.unstubAllGlobals();
	};
});

it("names the first link after its section", () => {
	expect(screen.getByRole("link", { name: "Why LinkDen" }).getAttribute("href")).toBe("/#features");
	expect(screen.queryByRole("link", { name: "Features" })).toBeNull();
});

it("without JavaScript offers a link to the docs in place of the buttons", () => {
	// React leaves the content of a noscript out in the browser, so this reads the server's page.
	const html = renderToStaticMarkup(<SiteHeader brand="LinkDen" />);
	const page = new DOMParser().parseFromString(
		html.replaceAll("noscript>", "x-notice>"),
		"text/html",
	);
	expect(page.querySelector("x-notice a")?.getAttribute("href")).toBe("/docs");
	const controls = [...page.querySelectorAll("button, fieldset")];
	expect(controls).toHaveLength(4);
	expect(controls.every((control) => control.hasAttribute("data-ld-needs-js"))).toBe(true);
});

it("opens a phone menu that starts with Deploy your page and closes with Escape", () => {
	const button = screen.getByRole("button", { name: "Open menu" });
	expect(button.getAttribute("aria-expanded")).toBe("false");
	expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
	fireEvent.click(button);
	expect(screen.getByRole("button", { name: "Close menu" })).toBe(button);
	expect(button.getAttribute("aria-expanded")).toBe("true");
	const menu = document.getElementById(button.getAttribute("aria-controls")!)!;
	expect(within(menu).getAllByRole("link")[0]?.textContent).toBe("Deploy your page");
	fireEvent.keyDown(document, { key: "Escape" });
	expect(button.getAttribute("aria-expanded")).toBe("false");
	expect(document.activeElement).toBe(button);
});

it("stays open under search, which returns the focus to the menu link", () => {
	const button = screen.getByRole("button", { name: "Open menu" });
	fireEvent.click(button);
	const menu = document.getElementById(button.getAttribute("aria-controls")!)!;
	const link = within(menu).getByRole("link", { name: "Why LinkDen" });
	link.focus();
	const search = document.body.appendChild(document.createElement("div"));
	search.setAttribute("role", "dialog");
	const field = search.appendChild(document.createElement("input"));
	const plain = document.createElement("dialog");
	try {
		field.focus();
		fireEvent.focusIn(field);
		// The backdrop is beside the dialog, not in it.
		fireEvent.pointerDown(document.body);
		expect(link.isConnected).toBe(true);

		// Search uses the key before the header sees it.
		const used = (event: Event) => event.preventDefault();
		document.addEventListener("keydown", used, { capture: true, once: true });
		fireEvent.keyDown(field, { key: "Escape" });
		expect(link.isConnected).toBe(true);
		search.remove();

		// The loading and error messages are plain dialogs, which don't mark the key as used.
		plain.setAttribute("open", "");
		document.body.append(plain);
		fireEvent.keyDown(plain, { key: "Escape" });
		expect(link.isConnected).toBe(true);
	} finally {
		search.remove();
		plain.remove();
	}
	fireEvent.keyDown(link, { key: "Escape" });
	expect(button.getAttribute("aria-expanded")).toBe("false");
	expect(document.activeElement).toBe(button);
});

it("closes the menu when the focus or a tap goes elsewhere", () => {
	const button = screen.getByRole("button", { name: "Open menu" });
	for (const leave of [
		() => fireEvent.pointerDown(document.body),
		() => fireEvent.focusIn(document.body),
	]) {
		fireEvent.click(button);
		expect(button.getAttribute("aria-expanded")).toBe("true");
		leave();
		expect(button.getAttribute("aria-expanded")).toBe("false");
	}
});

it("puts GitHub before the light and dark switch, as in the guides", () => {
	const tools = document.querySelector<HTMLElement>(".ld-header-tools")!;
	const github = within(tools).getByRole("link", { name: "GitHub" });
	const theme = tools.querySelector("fieldset")!;
	expect(github.compareDocumentPosition(theme) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
