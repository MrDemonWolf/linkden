import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const part = vi.hoisted(() => ({ fails: true }));
vi.mock("@/utils/trpc", () => ({ trpc: {} }));
vi.mock("@/components/admin/page-preview", () => ({
	// Reading it is what a failed download breaks.
	get PagePreview() {
		if (part.fails) throw new Error("offline");
		return () => <p>the page</p>;
	},
}));

import { LazyPagePreview, PagePreviewViewport } from "../page-preview-viewport";

let observer: ResizeObserverCallback;
beforeEach(() => {
	part.fails = true;
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(callback: ResizeObserverCallback) {
				observer = callback;
			}
			observe() {}
			disconnect() {}
		},
	);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const entry = (target: Element, width: number, height: number): ResizeObserverEntry => ({
	target,
	contentRect: new DOMRectReadOnly(0, 0, width, height),
	borderBoxSize: [],
	contentBoxSize: [],
	devicePixelContentBoxSize: [],
});
const resize = (...entries: ResizeObserverEntry[]) =>
	act(() => observer(entries, { observe() {}, unobserve() {}, disconnect() {} }));

const parts = () => {
	const picture = screen.getByRole("img", { name: "Picture of your page" });
	const content = screen.getByText("Public content").parentElement;
	if (!content) throw new Error("Missing the page");
	return { picture, content, scroller: screen.getByRole("region", { name: "Page preview" }) };
};

describe("page preview geometry", () => {
	it("fits a 390px page to a narrow screen, and never draws it larger than full size", () => {
		render(
			<PagePreviewViewport>
				<p>Public content</p>
			</PagePreviewViewport>,
		);
		const { picture, content, scroller } = parts();
		const size = (width: number, height = 1200) =>
			resize(entry(picture, width, 570), entry(content, 390, height));
		size(254);
		expect(content.style.width).toBe("390px");
		expect(content.style.transform).toBe(`scale(${254 / 390})`);
		expect(Number.parseFloat(picture.style.height)).toBeCloseTo((1200 * 254) / 390);
		size(425);
		expect(content.style.transform).toBe("scale(1)");
		// No height limit of its own.
		expect(scroller.style.maxHeight).toBe("");

		// Short content must not keep a blank area.
		size(308, 200);
		expect(Number.parseFloat(picture.style.height)).toBeCloseTo((200 * 308) / 390);
		expect(content.style.minHeight).toBe("");
	});

	it("fills the rail with the page's own background when the page is short", () => {
		render(
			<PagePreviewViewport fill>
				<p>Public content</p>
			</PagePreviewViewport>,
		);
		const { picture, content, scroller } = parts();
		resize(entry(picture, 195, 100), entry(scroller, 195, 600));
		expect(scroller.style.maxHeight).toBe("");
		expect(content.style.minHeight).toBe("1200px");
	});

	it("takes focus itself so the keyboard can scroll it, and nothing inside does", () => {
		render(
			<PagePreviewViewport describedBy="caption" textVersion={<p>In words</p>}>
				<p>Public content</p>
			</PagePreviewViewport>,
		);
		const { picture, content, scroller } = parts();
		expect(scroller.tabIndex).toBe(0);
		expect(scroller.className).toContain("focus-ring-inset");
		expect(scroller.getAttribute("aria-describedby")).toBe("caption");
		expect(content.hasAttribute("inert")).toBe(true);
		expect(picture.nextElementSibling?.textContent).toBe("In words");
	});

	it("announces loading, then shows the same picture", () => {
		const { rerender } = render(
			<PagePreviewViewport isLoading textVersion={<p>In words</p>}>
				<p>Public content</p>
			</PagePreviewViewport>,
		);
		const status = screen.getByRole("status");
		expect(status.textContent).toBe("Loading preview…");
		// In rem, large text would make it taller than the setup preview box.
		expect(status.classList).toContain("min-h-[240px]");
		expect(status.classList).not.toContain("min-h-64");
		expect(screen.queryByRole("img")).toBeNull();
		expect(screen.queryByText("In words")).toBeNull();
		rerender(
			<PagePreviewViewport>
				<p>Public content</p>
			</PagePreviewViewport>,
		);
		expect(screen.queryByRole("status")).toBeNull();
		expect(screen.getByRole("img", { name: "Picture of your page" })).toBeTruthy();
	});
});

describe("the open block", () => {
	const place = (element: HTMLElement, top: number, height: number) =>
		Object.defineProperties(element, {
			offsetTop: { value: top },
			offsetLeft: { value: 20 },
			offsetWidth: { value: 350 },
			offsetHeight: { value: height },
		});
	const scrollTo = vi.fn();
	const page = (focusBlockId?: string, height = 60) => (
		<PagePreviewViewport focusBlockId={focusBlockId}>
			<div
				ref={(element) => {
					if (element)
						for (const id of ["a", "b"]) {
							const block = element.querySelector<HTMLElement>(`[data-ld-block=${id}]`);
							if (block) place(block, id === "a" ? 100 : 900, height);
						}
				}}
				className="ld-page"
			>
				<div data-ld-block="a">A</div>
				<div data-ld-block="b">B</div>
			</div>
		</PagePreviewViewport>
	);
	const mount = (reducedMotion: boolean) => {
		vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
		HTMLElement.prototype.scrollTo = scrollTo;
		const view = render(page());
		const picture = screen.getByRole("img");
		resize(entry(picture, 390, 570));
		scrollTo.mockClear();
		return view;
	};

	it("is outlined outside the page and scrolled to once, without moving focus", () => {
		const { rerender, container } = mount(false);
		expect(container.querySelector("[data-open-block]")).toBeNull();
		rerender(page("b"));
		const outline = container.querySelector<HTMLElement>("[data-open-block]");
		expect(outline?.style.top).toBe("900px");
		expect(outline?.closest(".ld-page")).toBeNull();
		expect(scrollTo).toHaveBeenCalledWith({ top: 876, behavior: "smooth" });
		rerender(page("b"));
		expect(scrollTo).toHaveBeenCalledTimes(1);
		expect(document.activeElement).toBe(document.body);
	});

	it("draws no outline around a block that shows nothing, and still scrolls to its place", () => {
		vi.stubGlobal("matchMedia", () => ({ matches: false }));
		HTMLElement.prototype.scrollTo = scrollTo;
		scrollTo.mockClear();
		const { container } = render(page("b", 0));
		expect(container.querySelector("[data-open-block]")).toBeNull();
		expect(scrollTo).toHaveBeenCalledWith({ top: expect.any(Number), behavior: "smooth" });
	});

	it("comes back at the same place after it was hidden", () => {
		vi.stubGlobal("matchMedia", () => ({ matches: false }));
		HTMLElement.prototype.scrollTo = scrollTo;
		const view = (mode: "visible" | "hidden") => <Activity mode={mode}>{page("b")}</Activity>;
		const { rerender } = render(view("visible"));
		const scroller = screen.getByRole("region", { name: "Page preview" });
		const height = vi.spyOn(scroller, "clientHeight", "get").mockReturnValue(500);
		scroller.scrollTop = 30;
		fireEvent.scroll(scroller);
		scrollTo.mockClear();

		rerender(view("hidden"));
		// What a browser may do to a box without a size.
		height.mockReturnValue(0);
		scroller.scrollTop = 0;
		fireEvent.scroll(scroller);
		height.mockReturnValue(500);
		vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5000);
		rerender(view("visible"));
		expect(scroller.scrollTop).toBe(30);
		expect(scrollTo).not.toHaveBeenCalled();
		vi.restoreAllMocks();
	});

	it("jumps there with reduced motion", () => {
		const { rerender } = mount(true);
		rerender(page("b"));
		expect(scrollTo).toHaveBeenCalledWith({ top: 876, behavior: "auto" });
	});
});

describe("LazyPagePreview", () => {
	it("says so when the preview doesn't download, and tries again", async () => {
		render(<LazyPagePreview />);
		expect(screen.getByRole("status").textContent).toBe("Loading preview…");
		expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load the preview");
		part.fails = false;
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("the page")).toBeTruthy();
	});
});
