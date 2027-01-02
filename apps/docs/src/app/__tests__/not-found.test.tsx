import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DenScene } from "@linkden/ui/den-scene";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import NotFound from "../not-found";

const css = readFileSync(resolve(__dirname, "../global.css"), "utf8");

const setOpenSearch = vi.hoisted(() => vi.fn());
vi.mock("fumadocs-ui/contexts/search", () => ({
	useSearchContext: () => ({ hotKey: [], setOpenSearch }),
}));
vi.mock("fumadocs-ui/components/sidebar/base", () => ({
	useSidebar: () => ({ open: false, setOpen() {}, mode: "drawer" }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
afterEach(cleanup);

it("keeps the site header out of main", () => {
	render(<NotFound />);
	const banner = screen.getByRole("banner");
	expect(screen.getByRole("main").contains(banner)).toBe(false);
});

it("offers search and a real link home on a missing page", () => {
	const { container } = render(<NotFound />);
	expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
		"Page not found (404) No page down this path",
	);
	expect(container.querySelector("#main-content")?.getAttribute("tabindex")).toBe("-1");
	const picture = render(<DenScene scene="signpost" />).container.innerHTML;
	expect(container.querySelector(".den-scene")?.outerHTML).toBe(picture);
	expect(screen.getByRole("link", { name: "Go to the docs home" }).getAttribute("href")).toBe(
		"/docs",
	);
	// The header has search buttons too.
	const main = within(screen.getByRole("main"));
	fireEvent.click(main.getByRole("button", { name: "Search the docs" }));
	expect(setOpenSearch).toHaveBeenCalledWith(true);
});

it("gives the first action the room on short windows", () => {
	// The browser applies these; here they only must not get lost.
	const rule = css.slice(css.indexOf("/* 404 page."), css.indexOf("/* Footer */"));
	expect(rule).not.toContain("grid-template-rows");
	expect(rule).toMatch(/\.ld-404::before \{[^}]*flex: 1 1 0px;/);
	expect(rule).toMatch(
		/@media \(max-height: 460px\) and \(max-width: 480px\) \{[^@]*\.ld-404 \.den-scene \{ display: none; \}/,
	);
	expect(rule).toMatch(
		/@media \(max-height: 300px\) and \(max-width: 480px\) \{[^@]*font-size: 1\.25rem;/,
	);
});
