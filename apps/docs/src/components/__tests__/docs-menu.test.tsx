import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { DocsPhoneTools, DocsSidebarTop } from "../docs-menu";

const sidebar = vi.hoisted(() => ({ open: false, setOpen: (_: boolean) => {}, mode: "drawer" }));
vi.mock("fumadocs-ui/components/sidebar/base", () => ({ useSidebar: () => sidebar }));
vi.mock("fumadocs-ui/contexts/search", () => ({
	useSearchContext: () => ({ hotKey: [], setOpenSearch() {} }),
}));
vi.mock("fumadocs-ui/contexts/tree", () => ({
	useTreeContext: () => ({
		root: {
			children: [
				{ type: "page", name: "LinkDen documentation", url: "/docs" },
				{
					type: "folder",
					name: "Self-hosting",
					children: [{ type: "page", name: "Deploy", url: "/docs/self-hosting/deploy" }],
				},
				{ type: "separator", name: "Legal" },
			],
		},
	}),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/docs" }));

function Page() {
	const [open, setOpen] = useState(false);
	Object.assign(sidebar, { open, setOpen });
	return (
		<>
			<a href="#main-content" className="ld-skip">
				Skip to main content
			</a>
			<header id="nd-subnav">
				<DocsPhoneTools />
			</header>
			<main id="nd-page" />
			<aside id="nd-sidebar-mobile">
				<DocsSidebarTop />
			</aside>
			<footer />
		</>
	);
}
afterEach(cleanup);

const behind = () =>
	[...document.querySelectorAll<HTMLElement>(".ld-skip, #nd-subnav, #nd-page, footer")].map(
		(element) => Boolean(element.inert),
	);
const open = async () => {
	const trigger = document.getElementById("ld-docs-menu")!;
	fireEvent.click(trigger);
	const drawer = document.getElementById("nd-sidebar-mobile")!;
	await waitFor(() => expect(drawer.contains(document.activeElement)).toBe(true));
	return trigger;
};

it("keeps the focus in the phone menu and gives it back", async () => {
	render(<Page />);
	const trigger = await open();
	expect(trigger.getAttribute("aria-expanded")).toBe("true");
	expect(behind()).toEqual([true, true, true, true]);
	fireEvent.keyDown(document.activeElement!, { key: "Escape" });
	expect(trigger.getAttribute("aria-expanded")).toBe("false");
	expect(behind()).toEqual([false, false, false, false]);
	expect(document.activeElement).toBe(trigger);
});

it("stays open when Escape closes search above it", async () => {
	render(<Page />);
	const trigger = await open();
	// The search dialog takes the key while it is on its way down, as Radix does.
	const search = (event: Event) => event.preventDefault();
	document.addEventListener("keydown", search, { capture: true, once: true });
	fireEvent.keyDown(document.activeElement!, { key: "Escape" });
	expect(trigger.getAttribute("aria-expanded")).toBe("true");
	fireEvent.keyDown(document.activeElement!, { key: "Escape" });
	expect(trigger.getAttribute("aria-expanded")).toBe("false");
	expect(screen.getByRole("button", { name: "Open menu" })).toBe(trigger);
});

it("tries again when the first try finds the drawer still hidden", async () => {
	render(<Page />);
	// With reduced motion the drawer stays hidden for one frame more, and a hidden button takes no focus.
	const focus = vi.spyOn(HTMLElement.prototype, "focus").mockImplementationOnce(() => {});
	await open();
	expect(focus.mock.contexts[0]).toBe(document.activeElement);
	expect(document.activeElement?.getAttribute("aria-label")).toBe("Close menu");
	focus.mockRestore();
});

it("without JavaScript offers a link to the docs in place of the buttons", () => {
	// React leaves the content of a noscript out in the browser, so this reads the server's page.
	const html = renderToStaticMarkup(<DocsPhoneTools />).replaceAll("noscript>", "x-notice>");
	const page = new DOMParser().parseFromString(html, "text/html");
	expect(page.querySelector("x-notice a")?.getAttribute("href")).toBe("/docs");
	const controls = [...page.querySelectorAll("button, fieldset")];
	expect(controls).toHaveLength(2);
	expect(controls.every((control) => control.hasAttribute("data-ld-needs-js"))).toBe(true);
});

it("without JavaScript lists every page, also those in closed folders", () => {
	sidebar.mode = "full";
	const html = renderToStaticMarkup(<DocsSidebarTop />);
	sidebar.mode = "drawer";
	const page = new DOMParser().parseFromString(
		html.replaceAll("noscript", "x-notice"),
		"text/html",
	);
	const links = [...page.querySelectorAll("x-notice a")];
	expect(links.map((link) => link.getAttribute("href"))).toEqual([
		"/docs",
		"/docs/self-hosting/deploy",
	]);
	expect(links[0]!.getAttribute("aria-current")).toBe("page");
	expect(page.querySelector("button")).toBeNull();
	expect(page.body.textContent).toContain("Self-hosting");
});
