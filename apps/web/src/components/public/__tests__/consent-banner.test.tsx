import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type ComponentProps, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { palette } from "../page-colors";
import { allowSlowImports } from "./page-fixture";

allowSlowImports();

const KEY = "linkden-consent";
const NOW = 1_800_000_000_000;
const embed = {
	type: "embed",
	embedType: "youtube",
	embedUrl: "https://www.youtube.com/watch?v=Ex4mpleVid0",
};

// The last answer on a page is kept in memory, so each test gets its own page.
let store: typeof import("../consent-store");
let ConsentBanner: typeof import("../consent-banner").ConsentBanner;
let ConsentLoader: typeof import("../consent-loader").ConsentLoader;
beforeEach(async () => {
	localStorage.clear();
	vi.resetModules();
	store = await import("../consent-store");
	({ ConsentBanner } = await import("../consent-banner"));
	({ ConsentLoader } = await import("../consent-loader"));
});
afterEach(cleanup);

const grant = (functional: boolean, v = store.CONSENT_VERSION) =>
	localStorage.setItem(KEY, JSON.stringify({ analytics: true, functional, v, ts: Date.now() }));
const banner = () => screen.queryByRole("region", { name: "Cookie consent" });
const settings = () => screen.getByRole("button", { name: "Cookie settings" });
const reserved = () => document.documentElement.style.getPropertyValue("--ld-consent-h");

/** The banner with a button that stands in for the one in the page's footer. */
function Harness(props: Partial<ComponentProps<typeof ConsentBanner>>) {
	const ref = useRef<HTMLButtonElement>(null);
	const [openRequests, setOpenRequests] = useState(0);
	return (
		<>
			<main id="main-content" tabIndex={-1} />
			<button ref={ref} type="button" onClick={() => setOpenRequests((n) => n + 1)}>
				Cookie settings
			</button>
			<ConsentBanner
				text={null}
				privacy={null}
				openRequests={openRequests}
				openerRef={ref}
				{...props}
			/>
		</>
	);
}

describe("parseStoredConsent", () => {
	it("treats nothing stored as no consent", () => {
		expect(store.parseStoredConsent(null)).toBeNull();
		expect(store.parseStoredConsent("{not json")).toBeNull();
	});

	it("honours legacy values but asks again", () => {
		expect(store.parseStoredConsent("accepted")).toMatchObject({
			choices: { analytics: true },
			current: false,
		});
		expect(store.parseStoredConsent("declined")).toMatchObject({
			choices: { analytics: false },
			current: false,
		});
		expect(store.parseStoredConsent('{"analytics":true}')?.current).toBe(false);
	});

	it("is current only for a dated choice under this version", () => {
		const { CONSENT_VERSION, parseStoredConsent } = store;
		const stored = JSON.stringify({ analytics: true, v: CONSENT_VERSION, ts: NOW });
		expect(parseStoredConsent(stored, NOW)).toMatchObject({
			choices: { essential: true, analytics: true, functional: false },
			current: true,
		});
		const older = JSON.stringify({ analytics: true, v: CONSENT_VERSION - 1, ts: NOW });
		expect(parseStoredConsent(older, NOW)?.current).toBe(false);
	});

	it("expires a choice older than the maximum age (it then grants nothing)", () => {
		const stored = JSON.stringify({ analytics: true, v: store.CONSENT_VERSION, ts: NOW });
		expect(store.parseStoredConsent(stored, NOW + store.CONSENT_MAX_AGE_MS)?.current).toBe(true);
		expect(store.parseStoredConsent(stored, NOW + store.CONSENT_MAX_AGE_MS + 1)).toBeNull();
	});

	it("does not take a date still to come: it would never run out", () => {
		const dated = (ts: string) => `{"functional":true,"v":${store.CONSENT_VERSION},"ts":${ts}}`;
		expect(store.parseStoredConsent(dated(`${NOW}`), NOW)?.current).toBe(true);
		expect(store.parseStoredConsent(dated(`${NOW + 1}`), NOW)).toBeNull();
		expect(store.parseStoredConsent(dated("1e999"), NOW)).toBeNull();
	});
});

describe("hasConsent", () => {
	it("grants nothing before the visitor chooses", () => {
		expect(store.hasConsent()).toBe(false);
	});

	it("reads embedded media apart from the retired categories", () => {
		grant(false);
		expect(store.hasConsent()).toBe(false);
		grant(true);
		expect(store.hasConsent()).toBe(true);
	});

	it("grants nothing on an outdated choice, until the visitor chooses again", () => {
		localStorage.setItem(KEY, "accepted");
		expect(store.hasConsent()).toBe(false);
		grant(true, store.CONSENT_VERSION - 1);
		expect(store.hasConsent()).toBe(false);
		store.saveConsent({ functional: true });
		expect(store.hasConsent()).toBe(true);
	});
});

describe("consentOffered", () => {
	it("asks for a page with a working embed, unless the banner or its one category is off", () => {
		const { consentOffered } = store;
		const on = { consentBannerEnabled: true };
		expect(consentOffered(on, [embed])).toBe(true);
		expect(consentOffered({ consentBannerEnabled: false }, [embed])).toBe(false);
		expect(consentOffered({ ...on, consentCategories: '{"functional":false}' }, [embed])).toBe(
			false,
		);
	});

	it.each([
		["no blocks", []],
		["no embed", [{ type: "link", embedType: null, embedUrl: null }]],
		["an embed with nothing to load", [{ ...embed, embedUrl: "not a video" }]],
	])("asks nothing with %s", (_, blocks) => {
		expect(store.consentOffered({ consentBannerEnabled: true }, blocks)).toBe(false);
	});
});

describe("ConsentBanner", () => {
	it("stays under a dialog, also when it arrives after one", () => {
		render(<Harness />);
		expect(banner()).toHaveClass("z-40");
		expect(banner()).not.toHaveClass("z-50");
	});

	it("records embedded-media consent without enabling retired analytics", () => {
		const listener = vi.fn();
		const off = store.onConsentChange(listener);
		render(<Harness />);
		fireEvent.click(screen.getByRole("button", { name: "Accept all" }));
		off();

		expect(listener).toHaveBeenCalledWith(
			expect.objectContaining({ analytics: false, functional: true }),
		);
		const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
		expect(stored).toMatchObject({
			analytics: false,
			functional: true,
			marketing: false,
			v: store.CONSENT_VERSION,
		});
		expect(typeof stored.ts).toBe("number");
		expect(banner()).toBeNull();
		expect(store.hasConsent()).toBe(true);
	});

	it("moves focus to the page, or back to the button that opened it", async () => {
		render(<Harness />);
		const accept = screen.getByRole("button", { name: "Accept all" });
		accept.focus();
		fireEvent.click(accept);
		expect(screen.getByRole("main")).toHaveFocus();

		settings().focus();
		fireEvent.click(settings());
		await waitFor(() => expect(banner()).toHaveFocus());
		fireEvent.keyDown(window, { key: "Escape" });
		expect(settings()).toHaveFocus();
	});

	it("gives every control a focus outline in a color checked against the banner", () => {
		render(<Harness privacy={{ kind: "url", url: "https://example.com/privacy" }} />);
		fireEvent.click(screen.getByRole("button", { name: "Manage preferences" }));
		const controls = [...banner()!.querySelectorAll<HTMLElement>("*")].filter((el) =>
			el.matches("button, a, input:not([disabled])"),
		);
		expect(controls.map((el) => el.textContent)).toEqual([
			"Privacy Policy (opens in new tab)",
			"Hide preferences",
			"",
			"Accept selected",
			"Essential only",
			"Accept all",
		]);
		for (const el of controls) {
			expect(el.className).toContain("focus-visible:outline-2");
			// page-palette.ts picks both with at least 3:1.
			expect(el.style.outlineColor).toBe(
				el.tagName === "INPUT" ? palette.bannerCheckFocus : palette.bannerFocus,
			);
		}
		// "Cookie settings" puts focus on the banner itself.
		expect(banner()).toHaveClass("focus:outline-2", "focus:outline-solid");
		expect(banner()).not.toHaveClass("outline-none");
		expect(banner()?.style.outlineColor).toBe(palette.bannerFocus);
		// Its edge is all that shows this is a button.
		const hide = screen.getByRole("button", { name: "Hide preferences" });
		expect(hide.style.borderColor).toBe(palette.fieldEdge);
		for (const name of ["Essential only", "Accept all"])
			expect(screen.getByRole("button", { name }).style.border).toBe(
				`1px solid ${palette.primaryEdge}`,
			);
	});

	it("an older yes leaves embedded media unticked until it is given again", () => {
		grant(true, store.CONSENT_VERSION - 1);
		render(<Harness />);
		const media = () => screen.getByRole("checkbox", { name: /embedded media/i });
		fireEvent.click(screen.getByRole("button", { name: "Manage preferences" }));
		expect(media()).not.toBeChecked();
		fireEvent.keyDown(window, { key: "Escape" });
		fireEvent.click(settings());
		expect(media()).not.toBeChecked();
		fireEvent.click(screen.getByRole("button", { name: "Accept selected" }));
		expect(store.hasConsent()).toBe(false);
	});

	it("opens on the present choice, so consent can be withdrawn", () => {
		grant(true);
		render(<Harness />);
		expect(banner()).toBeNull();
		fireEvent.click(settings());
		expect(screen.queryByRole("checkbox", { name: /analytics/i })).toBeNull();
		const media = screen.getByRole("checkbox", { name: /embedded media/i });
		expect(media).toBeChecked();
		expect(media.closest("label")).toHaveClass("min-h-11", "md:pointer-fine:min-h-6");
		fireEvent.click(screen.getByRole("button", { name: "Essential only" }));
		expect(store.hasConsent()).toBe(false);
	});

	it("offers neither retired analytics nor unused marketing categories", () => {
		render(<Harness />);
		fireEvent.click(screen.getByRole("button", { name: "Manage preferences" }));
		expect(screen.queryByText("Marketing")).toBeNull();
		expect(screen.queryByText("Analytics")).toBeNull();
		// Name and description run on as one sentence, so a phone doesn't squeeze the second.
		const media = screen.getByRole("checkbox", {
			name: "Embedded media — Loads videos and music from third parties (YouTube, Spotify…)",
		});
		expect(media).toBeTruthy();
		expect(screen.getByText("Embedded media").parentElement).not.toHaveClass("flex");
	});

	it("gives accept and reject the same visual weight", () => {
		render(<Harness />);
		const accept = screen.getByRole("button", { name: "Accept all" });
		const reject = screen.getByRole("button", { name: "Essential only" });
		expect(reject.className).toBe(accept.className);
		expect(accept).toHaveClass("forced-colors:border");
		expect(reject.getAttribute("style")).toBe(accept.getAttribute("style"));
		// Position is weight too: equal columns, always in view.
		expect([...accept.parentElement!.children]).toEqual([reject, accept]);
		expect(accept.parentElement).toHaveClass("grid", "shrink-0");
		expect(accept.closest(".overflow-y-auto")).toBeNull();
	});

	it("only the text scrolls, and the banner takes at most half the window until its choices are opened", () => {
		render(<Harness privacy={{ kind: "url", url: "https://ada.test/privacy" }} />);
		expect(banner()).toHaveClass("max-h-[50dvh]");
		expect(banner()).not.toHaveClass("overflow-y-auto");
		const scrolling = screen
			.getByText(/^Embedded videos and music/)
			.closest<HTMLElement>(".overflow-y-auto")!;
		expect(banner()).toContainElement(scrolling);
		// Drawn only while more text lies below.
		expect(scrolling.style.backgroundAttachment).toBe("local, scroll");
		// Only where the buttons stand below the text: beside it, the line parts nothing.
		expect(scrolling).toHaveClass("@max-[40rem]/consent:forced-colors:border-b");
		const manage = screen.getByRole("button", { name: "Manage preferences" });
		expect(scrolling).toContainElement(screen.getByRole("link", { name: /^Privacy Policy/ }));
		expect(scrolling).toContainElement(manage);
		fireEvent.click(manage);
		expect(banner()).toHaveClass("max-h-[70dvh]");
		expect(banner()).not.toHaveClass("max-h-[50dvh]");
		// The size of the contact form's.
		for (const box of screen.getAllByRole("checkbox")) expect(box).toHaveClass("h-4", "w-4");
		expect(scrolling).toContainElement(screen.getByRole("checkbox", { name: /embedded media/i }));
		expect(scrolling).toContainElement(screen.getByRole("button", { name: "Accept selected" }));
	});

	it("Escape hides it for this view without recording a choice", () => {
		render(<Harness />);
		fireEvent.keyDown(window, { key: "Escape" });
		expect(banner()).toBeNull();
		expect(localStorage.getItem(KEY)).toBeNull();
	});

	it("marks the owner's own text with the page's language, not LinkDen's", () => {
		const { rerender } = render(<Harness text="שלום" lang="he" />);
		expect(screen.getByText("שלום")).toHaveAttribute("lang", "he");
		expect(screen.getByText("שלום")).toHaveAttribute("dir", "auto");
		expect(banner()).toHaveAttribute("lang", "en");
		rerender(<Harness lang="he" />);
		const standard = screen.getByText(/^Embedded videos and music/);
		expect([standard.lang, standard.dir]).toEqual(["en", "ltr"]);
	});

	it("Tab goes from Manage preferences to what it opened", () => {
		render(<Harness privacy={{ kind: "url", url: "https://ada.test/privacy" }} />);
		const toggle = screen.getByRole("button", { name: "Manage preferences" });
		toggle.focus();
		fireEvent.click(toggle);
		expect(toggle).toHaveFocus();
		expect(toggle).toHaveTextContent("Hide preferences");
		const controls = [...banner()!.querySelectorAll("*")].filter((el) =>
			el.matches("a, button, input:not([disabled])"),
		);
		const next = controls[controls.indexOf(toggle) + 1]!;
		expect(next.closest("label")?.textContent).toMatch(/^Embedded media/);
		expect(controls.slice(-3).map((el) => el.textContent)).toEqual([
			"Accept selected",
			"Essential only",
			"Accept all",
		]);
		const policy = screen.getByRole("link", { name: /^Privacy Policy/ });
		expect(policy).toHaveClass("underline", "hover:decoration-2");
		expect(policy).not.toHaveClass("hover:underline");
	});

	it("opens a written privacy policy when the banner has no link of its own", async () => {
		render(
			<>
				<Harness privacy={{ kind: "text" }} />
				<div id="ld-privacy-text">{"One.\n\nTwo."}</div>
				<div id="ld-portal" />
			</>,
		);
		const opener = screen.getByRole("button", { name: "Privacy Policy" });
		expect(opener).toHaveClass("underline", "hover:decoration-2");
		expect(opener).not.toHaveClass("hover:underline");
		fireEvent.click(opener);
		const policy = await screen.findByRole("dialog", { name: "Privacy Policy" });
		expect(policy.querySelector("section")?.textContent).toBe("One.\n\nTwo.");
		fireEvent.keyDown(document.activeElement!, { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		// Escape answered the dialog, not the question behind it.
		expect(banner()).toBeTruthy();
		expect(localStorage.getItem(KEY)).toBeNull();
	});
});

describe("ConsentLoader", () => {
	const page = () =>
		render(
			<>
				<div id="ld-consent" />
				<div className="ld-page">
					<ConsentLoader text={null} privacy={null} />
				</div>
				<div id="ld-portal" />
			</>,
		);

	it("shows the banner by itself in #ld-consent, and only without a current answer", async () => {
		const { unmount } = page();
		await waitFor(() => expect(banner()).toBeTruthy());
		expect(banner()?.parentElement?.id).toBe("ld-consent");
		expect(banner()?.closest(".ld-page")).toBeNull();
		unmount();
		grant(false);
		page();
		await act(() => new Promise((r) => setTimeout(r, 50)));
		expect(banner()).toBeNull();
	});

	it("'Cookie settings' opens the choices with focus on them, and gets it back", async () => {
		grant(true);
		page();
		settings().focus();
		fireEvent.click(settings());
		await waitFor(() => expect(banner()).toHaveFocus());
		expect(screen.getByRole("checkbox", { name: /embedded media/i })).toBeChecked();
		fireEvent.click(screen.getByRole("button", { name: "Essential only" }));
		// The button inside had no focus here; Escape after a real press is in the test above.
		expect(banner()).toBeNull();
		settings().focus();
		fireEvent.click(settings());
		await waitFor(() => expect(banner()).toHaveFocus());
		fireEvent.keyDown(window, { key: "Escape" });
		expect(settings()).toHaveFocus();
	});

	it("keeps its height free at the end of the page while it shows", async () => {
		const bounds = vi
			.spyOn(HTMLElement.prototype, "getBoundingClientRect")
			.mockReturnValue(new DOMRect(0, 0, 320, 280));
		let notifyResize = () => {};
		vi.stubGlobal(
			"ResizeObserver",
			class {
				constructor(callback: ResizeObserverCallback) {
					notifyResize = () => callback([], this);
				}
				observe() {}
				unobserve() {}
				disconnect() {}
			},
		);
		try {
			page();
			await waitFor(() => expect(reserved()).toBe("280px"));
			bounds.mockReturnValue(new DOMRect(0, 0, 320, 160));
			act(notifyResize);
			expect(reserved()).toBe("160px");
			expect(document.documentElement.style.scrollPaddingBottom).toBe("160px");
			fireEvent.click(screen.getByRole("button", { name: "Essential only" }));
			expect(reserved()).toBe("");
			expect(document.documentElement.style.scrollPaddingBottom).toBe("");
			expect(banner()).toBeNull();
		} finally {
			bounds.mockRestore();
			vi.unstubAllGlobals();
		}
	});

	it("moves the page when the banner covers what has focus", async () => {
		const scrollBy = vi.fn();
		vi.stubGlobal("scrollBy", scrollBy);
		vi.stubGlobal("innerHeight", 844);
		const place = (el: Element, top: number, height: number) => {
			el.getBoundingClientRect = () => new DOMRect(0, top, 320, height);
		};
		try {
			render(
				<>
					<div id="ld-consent" />
					<main className="ld-page" id="main-content" tabIndex={-1}>
						<textarea />
						<a href="https://ada.test/">
							<span data-ld-print-url="ada.test">Field notes</span>
						</a>
						<ConsentLoader text={null} privacy={null} />
					</main>
					<div id="ld-portal" />
				</>,
			);
			await waitFor(() => expect(banner()).toBeTruthy());
			const main = screen.getByRole("main");
			const link = screen.getByRole("link", { name: "Field notes" });
			const title = screen.getByText("Field notes");
			// jsdom counts a script's focus as :focus-visible only in a text field; a browser after a key everywhere.
			for (const el of [main, link])
				vi.spyOn(el, "matches").mockImplementation((selector) => selector === ":focus-visible");
			place(banner()!, 597, 247);
			place(main, 76, 2700);
			place(screen.getByRole("textbox"), 536, 106);
			place(link, 100, 900);
			/** How far the page moves once `el` has focus. */
			const moved = async (el: HTMLElement) => {
				(document.activeElement as HTMLElement).blur();
				scrollBy.mockClear();
				el.focus();
				await act(() => new Promise((r) => requestAnimationFrame(r)));
				return scrollBy.mock.calls.map(([to]) => to.top);
			};
			expect(await moved(screen.getByRole("textbox"))).toEqual([53]);
			// Taller than the room: its end is clear, unless that takes its title out of view.
			place(title, 700, 26);
			expect(await moved(link)).toEqual([411]);
			place(title, 200, 26);
			expect(await moved(link)).toEqual([192]);
			// The page itself keeps its start in view.
			expect(await moved(main)).toEqual([68]);
			expect(await moved(screen.getByRole("button", { name: "Accept all" }))).toEqual([]);
			fireEvent.click(screen.getByRole("button", { name: "Essential only" }));
			await act(() => new Promise((r) => requestAnimationFrame(r)));
			expect(main).toHaveFocus();
			expect(scrollBy).not.toHaveBeenCalled();
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("a banner that can't load grants nothing, and says so only after a press", async () => {
		vi.resetModules();
		vi.doMock("../consent-banner", () => {
			throw new Error("offline");
		});
		try {
			({ ConsentLoader } = await import("../consent-loader"));
			const { hasConsent } = await import("../consent-store");
			page();
			await act(() => new Promise((r) => setTimeout(r, 50)));
			expect(screen.getByRole("status").textContent).toBe("");
			fireEvent.click(settings());
			await waitFor(() =>
				expect(screen.getByRole("status").textContent).toBe(
					"Couldn't load the cookie settings. Check your connection, then try again.",
				),
			);
			expect(hasConsent()).toBe(false);
			expect(localStorage.getItem(KEY)).toBeNull();
		} finally {
			vi.doUnmock("../consent-banner");
		}
	});
});
