import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DocsPhoneTools, DocsSidebarTop } from "../docs-menu";

const sidebar = vi.hoisted(() => ({ open: false, setOpen: (_: boolean) => {}, mode: "drawer" }));
vi.mock("fumadocs-ui/components/sidebar/base", () => ({ useSidebar: () => sidebar }));
vi.mock("fumadocs-ui/contexts/search", () => ({
	useSearchContext: () => ({ hotKey: [], setOpenSearch() {} }),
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
