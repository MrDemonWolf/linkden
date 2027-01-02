import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { palette } from "../page-colors";
import { allowSlowImports } from "./page-fixture";

allowSlowImports();
const block = {
	id: "e1",
	title: "My clip",
	embedType: null,
	embedUrl: "https://player.example.com/embed/1",
};

const youtube = { embedType: "youtube", embedUrl: "https://youtu.be/Ex4mpleVid0" };

const frames = () => document.querySelectorAll("iframe");
const grant = (functional: boolean, v = 3) =>
	localStorage.setItem("linkden-consent", JSON.stringify({ functional, v, ts: Date.now() }));

// The last answer on a page is kept in memory, so each test gets its own page.
let EmbedBlock: typeof import("../embed-block").EmbedBlock;
let saveConsent: typeof import("../consent-store").saveConsent;
beforeEach(async () => {
	localStorage.clear();
	vi.resetModules();
	({ EmbedBlock } = await import("../embed-block"));
	({ saveConsent } = await import("../consent-store"));
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

const gated = { config: {}, gated: true, consentStored: true };
const load = () => screen.getAllByRole("button", { name: "Load embed" });

describe("EmbedBlock", () => {
	it("shows the notice instead of contacting the provider, until Load", () => {
		render(<EmbedBlock block={block} {...gated} />);
		expect(frames()).toHaveLength(0);
		expect(screen.getByText(/loads from player\.example\.com, which receives/)).toBeTruthy();
		expect(screen.getByRole("group", { name: "My clip" })).toHaveClass("rounded-2xl");
		expect(load()[0]?.style.border).toBe(`1px solid ${palette.primaryEdge}`);
		fireEvent.click(load()[0]!);
		expect(frames()[0]).toHaveAttribute("src", block.embedUrl);
		expect(frames()[0]?.parentElement).toHaveClass("aspect-video");
		// The notice stays, unseen and unreachable, so the box keeps its height.
		expect(screen.queryByRole("button", { name: "Load embed" })).toBeNull();
		expect(screen.getByText(/which receives/)).not.toBeVisible();
		// The box around the player has focus and its name.
		const box = screen.getByRole("group", { name: "My clip" });
		expect(box).toHaveFocus();
		// Its ring is for the keyboard, not left behind by a tap.
		expect(box).toHaveClass("focus-visible:outline-2");
		expect(box).not.toHaveClass("focus:outline-2");
	});

	it.each(["constructor", "__proto__", "toString"])(
		"a stored type %s that is no service has no name",
		(embedType) => {
			render(<EmbedBlock block={{ ...block, embedType }} {...gated} />);
			expect(load()).toHaveLength(1);
		},
	);

	it("loads straight away when the visitor allowed embedded media", () => {
		grant(true);
		render(<EmbedBlock block={block} {...gated} />);
		expect(frames()).toHaveLength(1);
	});

	it("loads once the visitor grants it in the banner, and not after a no", () => {
		render(<EmbedBlock block={block} {...gated} />);
		act(() => saveConsent({ functional: false }));
		expect(frames()).toHaveLength(0);
		act(() => saveConsent({ functional: true }));
		expect(frames()).toHaveLength(1);
	});

	it("with the banner off, the player is in the server's HTML", () => {
		render(<EmbedBlock block={block} {...gated} gated={false} />);
		expect(frames()).toHaveLength(1);
		// YouTube refuses players whose page hides the Referer.
		expect(frames()[0]).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
		// No forms and no leading this page elsewhere; a link the visitor presses may open a tab.
		expect(frames()[0]).toHaveAttribute(
			"sandbox",
			"allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox",
		);
		expect(renderToStaticMarkup(<EmbedBlock block={block} {...gated} gated={false} />)).toContain(
			"<iframe",
		);
	});

	it("turns the address someone copied into the player's own", () => {
		const player = (embedType: string, embedUrl: string) =>
			new DOMParser()
				.parseFromString(
					renderToStaticMarkup(
						<EmbedBlock block={{ ...block, embedType, embedUrl }} {...gated} gated={false} />,
					),
					"text/html",
				)
				.querySelector("iframe")
				?.getAttribute("src");
		expect(player("youtube", "https://youtu.be/Ex4mpleVid0?si=abc")).toContain(
			"/embed/Ex4mpleVid0",
		);
		expect(player("youtube", "javascript:alert(1)")).toBeUndefined();
	});

	it.each([true, false])("the preview shows only a placeholder (banner %s)", (on) => {
		grant(true);
		const draw = (more = {}) => (
			<EmbedBlock block={{ ...block, ...more }} {...gated} gated={on} isPreview />
		);
		const { container, rerender } = render(draw());
		expect(container.querySelector("iframe, button, noscript")).toBeNull();
		expect(screen.getByText("Embed")).toBeTruthy();
		// The service's name, not the stored word.
		rerender(draw(youtube));
		expect(screen.getByText("YouTube embed")).toBeTruthy();
		rerender(draw({ embedType: "custom" }));
		expect(screen.getByText("Embed")).toBeTruthy();
	});

	it("links to the address under the card, in the server's HTML", () => {
		const dom = (more = {}) =>
			new DOMParser().parseFromString(
				renderToStaticMarkup(<EmbedBlock block={{ ...block, ...more }} {...gated} />),
				"text/html",
			);
		const page = dom();
		const link = page.querySelector(".ld-embed-block a");
		expect(link?.getAttribute("href")).toBe(block.embedUrl);
		expect(link?.textContent).toBe("Open on player.example.com: My clip (opens in new tab)");
		expect(link?.classList).toContain("pointer-coarse:min-h-11");
		expect(link?.closest("[data-ld-needs-js]")).toBeNull();
		expect(page.querySelector("noscript")).toBeNull();
		const words = (more: object) => dom(more).querySelector(".ld-embed-block a")?.textContent;
		expect(words({ title: null })).toBe("Open on player.example.com (opens in new tab)");
		expect(words(youtube)).toMatch(/^Open on YouTube/);
	});

	it("the link stays when the player opens", () => {
		const { rerender } = render(<EmbedBlock block={block} {...gated} />);
		const link = screen.getByRole("link", { name: /^Open on player\.example\.com/ });
		fireEvent.click(load()[0]!);
		expect(frames()).toHaveLength(1);
		expect(link).toBeInTheDocument();
		expect(screen.getByRole("group", { name: "My clip" })).not.toContainElement(link);
		rerender(<EmbedBlock block={block} {...gated} gated={false} />);
		expect(screen.getByRole("link", { name: /^Open on player\.example\.com/ })).toBeTruthy();
	});
});

describe("EmbedGate", () => {
	it("ignores a saved grant when the banner does not offer the choice", () => {
		grant(true);
		render(<EmbedBlock block={block} {...gated} consentStored={false} />);
		expect(frames()).toHaveLength(0);
		fireEvent.click(load()[0]!);
		expect(frames()).toHaveLength(1);
	});

	it("'Essential only' closes every embed, also when it can't be stored", async () => {
		grant(true);
		const view = render(
			<>
				<EmbedBlock block={block} {...gated} />
				<EmbedBlock block={{ ...block, id: "e2" }} {...gated} />
			</>,
		);
		expect(frames()).toHaveLength(2);
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("full", "QuotaExceededError");
		});
		act(() => saveConsent({ functional: false }));
		expect(frames()).toHaveLength(0);
		expect(localStorage.getItem("linkden-consent")).toBeNull();
		view.unmount();
		render(<EmbedBlock block={{ ...block, id: "e3" }} {...gated} />);
		await waitFor(() => expect(load()).toHaveLength(1));
		expect(frames()).toHaveLength(0);
	});

	it("Load opens one embed; a later no closes it too", () => {
		render(
			<>
				<EmbedBlock block={block} {...gated} />
				<EmbedBlock block={{ ...block, id: "e2" }} {...gated} />
			</>,
		);
		fireEvent.click(load()[0]!);
		expect(frames()).toHaveLength(1);
		act(() => saveConsent({ functional: true }));
		expect(frames()).toHaveLength(2);
		act(() => saveConsent({ functional: false }));
		expect(frames()).toHaveLength(0);
		expect(load()).toHaveLength(2);
	});
});
