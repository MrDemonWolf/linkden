import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SaveEffect } from "@/lib/save-result";

const state = vi.hoisted(() => ({ pathname: "/admin/links", effect: {} as SaveEffect }));
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname }));
vi.mock("@/hooks/use-save-effect", () => ({ useSaveEffect: () => state.effect }));

import AdminLoading from "@/app/admin/loading";
import { DestinationHeader } from "../destination-header";
import { NAV_ITEMS } from "../nav-list";

const ROUTES = [
	["/admin/links", "Blocks", "Add, order and hide what's on your page.", "Page"],
	["/admin/links/profile", "Profile", "Your photo, name and bio.", "Page"],
	["/admin/links/social", "Social links", "Icons that link to your accounts.", "Page"],
	["/admin/design", "Theme", "Colors and layout for your page.", "Design"],
	["/admin/design/banner", "Banner", "The image or pattern at the top of your page.", "Design"],
	[
		"/admin/design/branding",
		"Branding",
		"Site name, logo, footer, privacy and contact card.",
		"Design",
	],
	["/admin/design/seo", "Sharing", "How your page looks in search and when shared.", "Design"],
	["/admin/inbox", "Inbox", "Messages from your contact form.", null],
	["/admin/settings", "Account", "Your sign-in and time zone.", "Settings"],
	["/admin/settings/email", "Email", "How LinkDen sends you email.", "Settings"],
	[
		"/admin/settings/integrations",
		"Spam protection",
		"Help keep bots out of your contact form.",
		"Settings",
	],
	[
		"/admin/settings/wallet",
		"Wallet pass",
		"Design and download your Apple Wallet pass.",
		"Settings",
	],
	["/admin/settings/data", "Data", "Back up, restore or delete your content.", "Settings"],
] as const;

const NO_LINE = ["Inbox", "Account", "Email", "Wallet pass", "Data"];

function show(pathname: string, effect: SaveEffect, actions?: React.ReactNode) {
	state.pathname = pathname;
	state.effect = effect;
	return render(<DestinationHeader actions={actions} />);
}
const saveLine = () => document.querySelector('[data-slot="save-line"]');

beforeEach(() => {
	state.effect = { mode: undefined, canPublish: false };
});
afterEach(cleanup);

describe("destination header", () => {
	it("covers every section of the navigation", () => {
		expect(NAV_ITEMS.flatMap((item) => item.sections.map((s) => s.href))).toEqual(
			ROUTES.map(([href]) => href),
		);
	});

	it.each(ROUTES)(
		"%s has the one h1 %s, its description and its tab",
		(path, label, text, tabs) => {
			show(path, { mode: "direct", canPublish: false });
			const headings = screen.getAllByRole("heading");
			expect(headings.map((h) => [h.tagName, h.textContent])).toEqual([["H1", label]]);
			expect(screen.getByText(text)).toBeTruthy();
			if (tabs === null) {
				expect(screen.queryByRole("navigation")).toBeNull();
				return;
			}
			const nav = screen.getByRole("navigation", { name: `${tabs} sections` });
			const current = within(nav)
				.getAllByRole("link")
				.filter((link) => link.getAttribute("aria-current") === "page");
			expect(current.map((link) => link.textContent)).toEqual([label]);
		},
	);

	it.each([
		[{ mode: "direct", canPublish: false }, "Your page updates as soon as you save."],
		[
			{ mode: "static", canPublish: true },
			"Saving doesn't change your page yet. Open the publishing status above, then choose Publish.",
		],
		[
			{ mode: "static", canPublish: false },
			"Publishing isn't ready. Open the publishing status above to see why.",
		],
	] as const)("says when visitors see a save (%o)", (effect, line) => {
		for (const [path, label] of ROUTES) {
			show(path, effect);
			let expected: string | undefined = line;
			if (NO_LINE.includes(label)) expected = undefined;
			else if (label === "Blocks" && effect.mode === "direct")
				expected =
					"Your page updates as soon as you save, move, hide or delete a block. Drafts stay off your page until you add them.";
			expect(saveLine()?.textContent, label).toBe(expected);
			// Never hidden at some width.
			expect(saveLine()?.className ?? "").not.toMatch(/hidden/);
			cleanup();
		}
	});

	it.each([
		["/admin/links", /^Your page updates as soon as you save, move,/],
		["/admin/design", /^Your page updates as soon as you save\.$/],
	])("holds the place of the usual sentence, unseen, until that is known (%s)", (path, line) => {
		const { unmount } = show(path, { mode: undefined, canPublish: false });
		expect(saveLine()?.textContent).toMatch(line);
		expect(saveLine()?.getAttribute("aria-hidden")).toBe("true");
		expect(saveLine()?.classList.contains("invisible")).toBe(true);
		unmount();
		show(path, { mode: "direct", canPublish: false });
		expect(saveLine()?.hasAttribute("aria-hidden")).toBe(false);
		expect(saveLine()?.classList.contains("invisible")).toBe(false);
	});

	it("keeps the tabs in place where only some sections have the save line", () => {
		show("/admin/settings/integrations", { mode: "direct", canPublish: false });
		const tabs = screen.getByRole("navigation", { name: "Settings sections" });
		expect(
			tabs.compareDocumentPosition(saveLine() as Element) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(saveLine()?.closest("header")).toBeNull();
		cleanup();
		show("/admin/design", { mode: "direct", canPublish: false });
		expect(saveLine()?.closest("header")).not.toBeNull();
	});

	it("keeps the title and tabs while a page's code loads", () => {
		state.pathname = "/admin/design";
		const { unmount } = render(<AdminLoading />);
		expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Theme"]);
		expect(screen.getByRole("navigation", { name: "Design sections" })).toBeTruthy();
		unmount();
		state.pathname = "/admin/login";
		render(<AdminLoading />);
		expect(screen.queryByRole("heading")).toBeNull();
		expect(screen.queryByRole("navigation")).toBeNull();
	});

	it("shows a page's actions beside the title, after the description", () => {
		show("/admin/inbox", { mode: "direct", canPublish: false }, <button type="button">Go</button>);
		const header = screen.getByRole("heading", { level: 1 }).closest("header");
		const button = within(header as HTMLElement).getByRole("button", { name: "Go" });
		const description = screen.getByText("Messages from your contact form.");
		expect(
			description.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it.each(["/admin/nope", "/admin/settings/nope", "/admin/links/profile/nope"])(
		"draws nothing at an address no destination has (%s)",
		(path) => {
			const { container } = show(path, { mode: "direct", canPublish: false });
			expect(container.innerHTML).toBe("");
		},
	);
});

describe("section tabs wider than the screen", () => {
	const strip = () => screen.getByRole("navigation", { name: "Settings sections" });
	const arrows = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
	let resize: () => void = () => {};
	let watched: Element[] = [];

	function showStrip({ width, scrollWidth }: { width: number; scrollWidth: number }) {
		vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(width);
		vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(scrollWidth);
		show("/admin/settings/data", { mode: "direct", canPublish: false });
	}
	const box = (left: number, right: number) =>
		({ left, right, width: right - left }) as unknown as DOMRect;

	beforeEach(() => {
		watched = [];
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(callback: () => void) {
					resize = callback;
				}
				observe(element: Element) {
					watched.push(element);
				}
				disconnect() {}
			},
		);
	});
	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("shows an arrow only at the end that has more tabs", () => {
		showStrip({ width: 390, scrollWidth: 460 });
		const [end, ...others] = arrows();
		expect(others).toEqual([]);
		expect(end?.className).toContain("end-0");
		// For a pointer only: every tab is a link already.
		expect([end?.tabIndex, end?.getAttribute("aria-hidden")]).toEqual([-1, "true"]);
		expect(screen.queryAllByRole("button")).toEqual([]);
		fireEvent.click(end as HTMLElement);
		expect(strip().scrollLeft).toBe(292.5);

		strip().scrollLeft = 70;
		fireEvent.scroll(strip());
		expect(arrows()).toHaveLength(1);
		expect(arrows()[0]?.className).toContain("start-0");
	});

	it("keeps a gap between tabs, and room for the arrow when one is scrolled into view", () => {
		showStrip({ width: 390, scrollWidth: 460 });
		expect([...strip().classList]).toEqual(expect.arrayContaining(["gap-1", "scroll-px-[44px]"]));
	});

	it("brings a tab out from under the arrow on keyboard focus, and not on a press", () => {
		showStrip({ width: 390, scrollWidth: 460 });
		const tab = screen.getByRole("link", { name: "Wallet pass" });
		vi.spyOn(strip(), "getBoundingClientRect").mockReturnValue(box(0, 390));
		// Inside the strip, so the browser itself does not scroll.
		vi.spyOn(tab, "getBoundingClientRect").mockReturnValue(box(291, 387));
		const isKeyboard = vi.spyOn(tab, "matches").mockReturnValue(false);
		fireEvent.focusIn(tab);
		expect(strip().scrollLeft).toBe(0);
		isKeyboard.mockReturnValue(true);
		fireEvent.focusIn(tab);
		expect(isKeyboard).toHaveBeenLastCalledWith(":focus-visible");
		expect(strip().scrollLeft).toBe(144);
	});

	it("keeps the current tab clear of the arrow when the strip gets narrower", () => {
		showStrip({ width: 390, scrollWidth: 460 });
		const tab = screen.getByRole("link", { name: "Data" });
		vi.spyOn(strip(), "getBoundingClientRect").mockReturnValue(box(0, 390));
		// Inside the strip, and its end under the arrow at 346 to 390.
		const place = vi.spyOn(tab, "getBoundingClientRect").mockReturnValue(box(291, 387));
		act(() => resize());
		expect(strip().scrollLeft).toBe(144);

		// Clear of both arrows: it stays where the reader left it.
		strip().scrollLeft = 30;
		place.mockReturnValue(box(250, 346));
		act(() => resize());
		expect(strip().scrollLeft).toBe(30);
		// Under the arrow at the start.
		place.mockReturnValue(box(20, 116));
		act(() => resize());
		expect(strip().scrollLeft).toBe(-97);
	});

	it("brings the current tab back when focus leaves the strip, and not before", () => {
		showStrip({ width: 390, scrollWidth: 460 });
		const nav = strip();
		const current = screen.getByRole("link", { name: "Data" });
		const other = screen.getByRole("link", { name: "Account" });
		vi.spyOn(nav, "getBoundingClientRect").mockReturnValue(box(0, 390));
		vi.spyOn(current, "getBoundingClientRect").mockReturnValue(box(391, 444));
		fireEvent.focusOut(other, { relatedTarget: current });
		expect(nav.scrollLeft).toBe(0);
		const isPressed = vi.spyOn(nav, "matches").mockReturnValue(true);
		fireEvent.focusOut(other, { relatedTarget: null });
		expect(isPressed).toHaveBeenLastCalledWith(":active");
		expect(nav.scrollLeft).toBe(0);
		isPressed.mockReturnValue(false);
		fireEvent.focusOut(other, { relatedTarget: null });
		expect(nav.scrollLeft).toBe(222.5);
	});

	it("wraps a name that is wider than the room between two arrows", () => {
		showStrip({ width: 320, scrollWidth: 960 });
		expect(strip().parentElement?.classList.contains("@container")).toBe(true);
		const classes = [...screen.getByRole("link", { name: "Spam protection" }).classList];
		expect(classes).toEqual(
			expect.arrayContaining(["max-w-[calc(100cqw-88px)]", "whitespace-normal"]),
		);
		expect(classes).not.toContain("whitespace-nowrap");
	});

	it("has no arrow when every tab fits", () => {
		showStrip({ width: 460, scrollWidth: 460 });
		expect(arrows()).toEqual([]);
	});

	it("brings the current tab back when a resize cuts it off", () => {
		showStrip({ width: 390, scrollWidth: 460 });
		const tab = screen.getByRole("link", { name: "Data" });
		expect(watched).toEqual(expect.arrayContaining([strip(), tab]));
		vi.spyOn(strip(), "getBoundingClientRect").mockReturnValue(box(0, 390));
		const place = vi.spyOn(tab, "getBoundingClientRect").mockReturnValue(box(391, 444));
		// The reader's own scrolling is never undone.
		fireEvent.scroll(strip());
		expect(strip().scrollLeft).toBe(0);
		act(() => resize());
		expect(strip().scrollLeft).toBe(222.5);

		place.mockReturnValue(box(300, 353));
		act(() => resize());
		expect(strip().scrollLeft).toBe(222.5);
	});
});
