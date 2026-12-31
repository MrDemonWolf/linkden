import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DocsToc } from "../docs-toc";

vi.mock("fumadocs-core/toc", () => ({ useActiveAnchor: () => "block-types" }));
vi.mock("fumadocs-ui/contexts/tree", () => ({ useTreePath: () => [{ name: "Blocks" }] }));
vi.mock("fumadocs-ui/components/toc/index", () => ({
	useTOCItems: () => [{ url: "#block-types", title: "Block types", depth: 2 }],
	TOCScrollArea: "div",
}));
vi.mock("fumadocs-ui/components/toc/default", () => ({
	TOCItems: () => <a href="#block-types">Block types</a>,
}));

let trigger: HTMLElement;
beforeEach(() => {
	render(
		<>
			<DocsToc />
			<a href="/docs">In the article</a>
		</>,
	);
	trigger = screen.getByRole("button", { name: /^On this page:\s*Block types$/ });
	trigger.focus();
	fireEvent.click(trigger);
	expect(trigger.getAttribute("aria-expanded")).toBe("true");
});
afterEach(cleanup);

it("names only the label that shows", () => {
	expect(screen.getByRole("button", { name: /^On this page:\s*Blocks$/ })).toBe(trigger);
	expect(screen.queryByRole("progressbar")).toBeNull();
	// The site header is the banner of the page.
	expect(screen.queryByRole("banner")).toBeNull();
});

it("has a ground of its own, so the article does not show through the bar and its list", () => {
	const bar = document.querySelector("[data-toc-popover]")?.firstElementChild;
	const css = readFileSync(resolve(__dirname, "../../app/global.css"), "utf8");
	// The rule names the element, and a `div` that became a `nav` lost it once.
	expect(css).toContain(
		`[data-toc-popover] > ${bar?.localName} {\n  background: var(--color-fd-background);`,
	);
});

it("closes when the focus leaves it, and leaves the focus where it went", () => {
	screen.getByRole("link", { name: "Block types" }).focus();
	expect(trigger.getAttribute("aria-expanded")).toBe("true");
	const outside = screen.getByRole("link", { name: "In the article" });
	fireEvent.focusOut(document.activeElement!, { relatedTarget: outside });
	expect(trigger.getAttribute("aria-expanded")).toBe("false");
	expect(document.activeElement).not.toBe(trigger);
});

it("closes on Escape and gives the focus to its button", () => {
	const link = screen.getByRole("link", { name: "Block types" });
	link.focus();
	fireEvent.keyDown(link, { key: "Escape" });
	expect(trigger.getAttribute("aria-expanded")).toBe("false");
	expect(document.activeElement).toBe(trigger);
});

it("closes when a heading is chosen, so the list does not cover it", () => {
	fireEvent.click(screen.getByRole("link", { name: "Block types" }));
	expect(trigger.getAttribute("aria-expanded")).toBe("false");
});
