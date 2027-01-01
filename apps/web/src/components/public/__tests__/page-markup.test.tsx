import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageData } from "../page-data";
import { PublicPage } from "../public-page";
import { allowSlowImports, block, everyBlock, pageData, runtime, video } from "./page-fixture";

allowSlowImports();
beforeEach(() => localStorage.clear());
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const page = (data: PageData, previewMode?: "light") => (
	<PublicPage data={data} initialColorMode="light" runtime={runtime} previewMode={previewMode} />
);
const parse = (data: PageData, previewMode?: "light") =>
	new DOMParser().parseFromString(renderToString(page(data, previewMode)), "text/html");

describe("a written privacy policy", () => {
	const TEXT = "First line.\n\nسطر ثان.";
	const policy = async () => {
		fireEvent.click(screen.getByRole("button", { name: "Privacy Policy" }));
		const dialog = await screen.findByRole("dialog", { name: "Privacy Policy" });
		return within(dialog).getByRole("region", { name: "Privacy Policy" });
	};

	it("opens from the footer with its line breaks", async () => {
		render(page(pageData({ brandingPpText: TEXT })));
		const text = await policy();
		expect(text.textContent).toBe(TEXT);
		expect(text).toHaveClass("whitespace-pre-wrap");
	});

	it("in two languages follows each paragraph, on a page of either direction", async () => {
		render(page(pageData({ brandingPpText: TEXT, siteLanguage: "ar" })));
		const text = await policy();
		expect(text).toHaveAttribute("dir", "auto");
		expect(text).toHaveAttribute("lang", "ar");
		expect(text).toHaveClass("[unicode-bidi:plaintext]");
	});

	it("is printed once, in a details element that only shows without JavaScript", () => {
		const doc = parse(pageData({ brandingPpText: TEXT }));
		const [text, ...more] = doc.querySelectorAll("#ld-privacy-text");
		expect(more).toEqual([]);
		expect(text?.textContent).toBe(TEXT);
		const details = text?.closest("details");
		expect(details?.style.display).toBe("none");
		expect(details?.hasAttribute("hidden")).toBe(false);
		expect(details?.querySelector("summary")?.textContent).toBe("Privacy Policy");
		// In the middle, like the row it stands in for.
		expect(details?.querySelector("summary")?.className).toContain("text-center");
		expect(details?.closest(".ld-page")).not.toBeNull();
	});

	it("stands in the page's one footer, with the credit or without it", () => {
		for (const brandingEnabled of [true, false]) {
			const doc = parse(pageData({ brandingPpText: TEXT, brandingEnabled }));
			expect(doc.querySelectorAll("footer")).toHaveLength(1);
			expect(doc.querySelector("footer .ld-privacy-link")).not.toBeNull();
			expect(doc.querySelector("main footer")).toBeNull();
		}
	});

	it("isn't printed when a link takes its place, or for a text of spaces", () => {
		for (const settings of [
			{ brandingPpUrl: "https://ada.test/privacy", brandingPpText: null },
			{ brandingPpText: "  \n " },
		])
			expect(parse(pageData(settings)).querySelector("#ld-privacy-text, details")).toBeNull();
	});

	it("is printed for a banner that needs it, though the footer has a link", () => {
		const settings = { brandingPpUrl: "https://ada.test/privacy", brandingPpText: TEXT };
		expect(parse(pageData(settings)).querySelector("#ld-privacy-text")).toBeNull();
		expect(parse(pageData(settings, [video])).querySelector("#ld-privacy-text")).not.toBeNull();
	});

	it("is in no preview, so two at once share no id", () => {
		render(
			<>
				{page(pageData({ brandingPpText: TEXT }), "light")}
				{page(pageData({ brandingPpText: TEXT }), "light")}
			</>,
		);
		expect(document.querySelector("#ld-privacy-text, details")).toBeNull();
	});
});

it("every picture of the page says when it failed", () => {
	const src = "https://ada.test/picture.png";
	const link = (id: string, variant: string) =>
		block("link", { id, title: id, url: "https://ada.test/", config: { thumbnail: src, variant } });
	const data = pageData({ bannerEnabled: true, bannerMode: "custom", bannerCustomUrl: src }, [
		link("featured", "featured"),
		link("thumbnail", "thumbnail"),
		block("image", { id: "image", config: { src } }),
	]);
	const pictures = [...parse({ ...data, profile: { ...data.profile, image: src } }).images];
	expect(pictures).toHaveLength(5);
	for (const picture of pictures) expect(picture.hasAttribute("data-ld-img")).toBe(true);
	// The three that only decorate leave their box empty; the photo and the image block say more.
	expect(pictures.map((p) => p.classList.contains("data-ld-failed:invisible"))).toEqual([
		true,
		false,
		true,
		true,
		false,
	]);
});

describe("headings", () => {
	const levels = (blocks: PageData["blocks"]) =>
		[...parse(pageData({}, blocks)).querySelectorAll("h1,h2,h3,h4,h5,h6")].map(
			(h) => `${h.tagName} ${h.textContent}`,
		);

	it("never skip a level, whatever sizes the owner chose", () => {
		const small = block("header", { title: "Small", config: { headingLevel: "h6" } });
		const big = block("header", { id: "h2", title: "Big", config: { headingLevel: "h3" } });
		const form = block("connect", { title: "Write", config: { displayMode: "inline" } });
		expect(levels([video, small, form, big])).toEqual([
			"H1 Ada",
			"H2 Clip",
			"H3 Small",
			"H4 Write",
			"H3 Big",
		]);
	});

	it.each(["h2.5", "h9", "h0", "x", "constructor", true])(
		"a stored level of %s counts as h2",
		(level) => {
			const titled = (id: string, headingLevel?: unknown) =>
				block("header", { id, title: id, config: { headingLevel } });
			expect(levels([titled("a", "h2"), titled("b", level)])).toEqual(["H1 Ada", "H2 a", "H2 b"]);
			const many = Array.from({ length: 7 }, (_, i) => titled(`t${i}`, level));
			expect(
				new Set(
					levels(many)
						.slice(1)
						.map((h) => h.slice(0, 2)),
				),
			).toEqual(new Set(["H2"]));
		},
	);

	it("keep the size the owner chose", () => {
		const doc = parse(
			pageData({}, [block("header", { title: "Small", config: { headingLevel: "h6" } })]),
		);
		expect(doc.querySelector("h2")?.className).toContain("text-micro");
	});

	it("leave out a header without words and an embed that hides its title", () => {
		expect(
			levels([
				block("header"),
				{ ...video, config: JSON.stringify({ showTitle: false }) },
				block("header", { id: "next", title: "Next", config: { headingLevel: "h4" } }),
			]),
		).toEqual(["H1 Ada", "H2 Next"]);
	});
});

describe("a right-to-left page", () => {
	const hebrew = () =>
		parse(
			pageData(
				{ siteLanguage: "he", brandingEnabled: true, brandingText: "שלי", vcardEnabled: true },
				everyBlock().filter((b) => b.type !== "vcard"),
				{ bio: "Hello" },
			),
		);

	it("lets each of the owner's texts run its own way", () => {
		const doc = hebrew();
		for (const [selector, text] of [
			["h1", "Ada"],
			[".ld-bio", "Hello"],
			[".ld-header-block span[dir]", "My work"],
			[".ld-link-block span[dir]", "Site"],
			[".ld-text-block span[dir]", "Some words"],
			[".ld-location-block span[dir]", "Chicago"],
			[".ld-embed-block h3 span[dir]", "Clip"],
			[".ld-footer span[dir]", "שלי"],
		] as const) {
			const el = doc.querySelector(selector);
			expect(el?.textContent?.trim(), selector).toBe(text);
			expect(el?.getAttribute("dir"), selector).toBe("auto");
		}
	});

	it("marks LinkDen's own words as English, one by one", () => {
		const doc = hebrew();
		const ENGLISH = [
			"Skip to content",
			"Cookie settings",
			"Load YouTube",
			"Save contact",
			"(opens in new tab)",
			"which receives your IP address.",
		];
		for (const words of ENGLISH) {
			const found = [...doc.querySelectorAll("*")].filter(
				(el) => !el.children.length && el.textContent?.includes(words),
			);
			expect(found.length, words).toBeGreaterThan(0);
			for (const el of found) expect(el.closest<HTMLElement>("[lang]")?.lang, words).toBe("en");
		}
		// The page itself, and so every text of the owner's, is Hebrew.
		expect(doc.querySelector("h1")?.closest<HTMLElement>("[lang]")?.lang).toBe("he");
	});

	it("turns the arrow of a link around", () => {
		const arrow = hebrew().querySelector(".ld-link-block svg:last-of-type");
		expect(arrow?.getAttribute("class")).toContain("rtl:-scale-x-100");
	});

	it("starts text and headers at the page's side, and keeps a side the owner chose", () => {
		const row = (textAlign?: string) =>
			parse(pageData({}, [block("header", { title: "T", config: { textAlign } })])).querySelector(
				".ld-header-block > div",
			)?.className;
		expect(row()).not.toMatch(/rtl:|flex-row-reverse|justify-center/);
		expect(row("left")).toContain("rtl:flex-row-reverse");
		expect(row("right")).toContain("ltr:flex-row-reverse");
		const text = (textAlign?: string) =>
			parse(pageData({}, [block("text", { config: { body: "T", textAlign } })])).querySelector("p")
				?.className;
		expect(text()).toContain("text-start");
		expect(text("left")).toContain("text-left");
	});

	it("says that the English words of a form and an embed without a title are English", async () => {
		const untitled = block("embed", { embedType: "custom", embedUrl: "https://a.test/e" });
		const thanks = "شكرا";
		render(
			page(
				pageData({ siteLanguage: "ar" }, [
					untitled,
					block("connect", { id: "a", config: {} }),
					block("connect", { id: "b", config: { displayMode: "inline", successMessage: thanks } }),
				]),
			),
		);
		const lang = (el: Element) => el.closest<HTMLElement>("[lang]")?.lang;
		expect(lang(screen.getByRole("group", { name: "Embedded content" }))).toBe("en");
		expect(lang(await screen.findByRole("group", { name: "Contact me" }))).toBe("en");
		fireEvent.click(screen.getByRole("button", { name: "Contact me" }));
		const dialog = await screen.findByRole("dialog", { name: "Contact me" });
		expect(lang(within(dialog).getByText("Contact me"))).toBe("en");
		expect(lang(dialog)).toBe("ar");
	});

	it("leaves the owner's own form title in the page's language, in both places", async () => {
		const title = "כתבו לי";
		render(
			page(
				pageData({ siteLanguage: "he" }, [
					block("connect", { id: "a", title, config: {} }),
					block("connect", { id: "b", title, config: { displayMode: "inline" } }),
				]),
			),
		);
		expect(await screen.findByRole("group", { name: title })).not.toHaveAttribute("lang");
		fireEvent.click(screen.getByRole("button", { name: "Contact me" }));
		const dialog = await screen.findByRole("dialog", { name: title });
		const words = within(dialog).getByText(title);
		expect(words).toHaveAttribute("dir", "auto");
		expect(words).not.toHaveAttribute("lang");
	});

	it("opens the contact form with English words around the visitor's own", async () => {
		vi.stubGlobal("matchMedia", () => ({
			matches: false,
			addEventListener() {},
			removeEventListener() {},
		}));
		render(
			page(
				pageData({ siteLanguage: "he" }, [
					block("connect", { title: "כתבו לי", config: { buttonText: "כתבו" } }),
				]),
			),
		);
		fireEvent.click(screen.getByRole("button", { name: "כתבו" }));
		const dialog = await screen.findByRole("dialog", { name: "כתבו לי" });
		expect(within(dialog).getByText("כתבו לי")).toHaveAttribute("dir", "auto");
		expect(dialog.querySelector("form")).toHaveAttribute("lang", "en");
		expect(within(dialog).getByLabelText("Email")).toHaveAttribute("dir", "ltr");
		fireEvent.click(within(dialog).getByRole("button", { name: "Send message" }));
		await waitFor(() =>
			expect(within(dialog).getByText("Enter your email.")).toHaveAttribute("dir", "ltr"),
		);
	});
});

describe("loading", () => {
	const picture = (id: string) =>
		block("image", { id, title: id, config: { src: `https://example.com/${id}.png` } });

	it("the photo comes first, and only the first block's picture doesn't wait", () => {
		const doc = parse(
			pageData(
				{},
				[
					block("header", { title: "Work" }),
					block("link", {
						title: "Shop",
						url: "https://shop.test/",
						config: { variant: "featured", thumbnail: "https://example.com/cover.png" },
					}),
					picture("one"),
				],
				{ image: "https://example.com/ada.png" },
			),
		);
		expect(
			[...doc.querySelectorAll("img")].map((img) => [
				img.getAttribute("src")?.split("/").pop(),
				img.getAttribute("loading"),
				img.getAttribute("fetchpriority"),
			]),
		).toEqual([
			["ada.png", null, "high"],
			["cover.png", null, null],
			["one.png", "lazy", null],
		]);
		const [photo] = doc.querySelectorAll("img");
		expect([photo?.getAttribute("width"), photo?.getAttribute("height")]).toEqual(["96", "96"]);
	});
});

it("writes the footer's Save contact in the color checked against its tint", () => {
	const doc = parse(
		pageData({ vcardEnabled: true, vcardDownloadAvailable: true }, [
			block("link", { title: "S", url: "https://s.test" }),
		]),
	);
	const style = doc.querySelector('a[download="contact.vcf"]')?.getAttribute("style");
	expect(style).toContain("background-color:var(--pt-pillFill)");
	expect(style).toMatch(/(^|;)color:var\(--pt-pillInk\)/);
});

describe("print", () => {
	const settings = {
		brandingPpText: "Policy",
		vcardEnabled: true,
		vcardDownloadAvailable: true,
	};

	it("leaves out everything that only works on a screen", () => {
		const doc = parse(pageData(settings, everyBlock()));
		for (const selector of [
			'a[href="#main-content"]',
			".ld-vcard-block",
			".ld-consent-settings",
			".ld-embed-block [role=group]",
			".ld-connect-block [data-ld-needs-js]",
			".ld-privacy-link",
		]) {
			const found = doc.querySelectorAll(selector);
			expect(found.length, selector).toBeGreaterThan(0);
			for (const el of found) expect(el.closest('[data-ld-print="hide"]'), selector).not.toBeNull();
		}
		expect(doc.querySelector("[data-ld-toolbar] button")).not.toBeNull();
		const footer = parse(
			pageData(settings, [block("link", { title: "S", url: "https://s.test" })]),
		);
		expect(
			footer.querySelector('a[download="contact.vcf"]')?.closest('[data-ld-print="hide"]'),
		).not.toBeNull();
	});

	it("prints the address of a linked policy", () => {
		const url = "https://example.com/privacy";
		const link = parse(pageData({ brandingPpUrl: url })).querySelector(".ld-privacy-link");
		expect(link?.querySelector("[data-ld-print-url]")?.getAttribute("data-ld-print-url")).toBe(url);
		expect(link?.closest('[data-ld-print="hide"]')).toBeNull();
	});

	it("prints where each link, place and player leads", () => {
		const doc = parse(pageData(settings, everyBlock()));
		const printed = [...doc.querySelectorAll("[data-ld-print-url]")].map((el) => [
			el.textContent?.trim(),
			el.getAttribute("data-ld-print-url"),
		]);
		expect(printed).toEqual([
			["Site", "https://example.com/"],
			["Chicago", expect.stringContaining("google.com/maps")],
		]);
		expect(doc.querySelector('[data-ld-print="only"]')?.textContent).toBe(video.embedUrl);
		const hidden = parse(
			pageData({}, [{ ...video, config: JSON.stringify({ showTitle: false }) }]),
		).querySelector('[data-ld-print="only"]');
		expect(hidden?.textContent).toBe(`Clip (${video.embedUrl})`);
	});
});

it("under 18rem a link drops its empty slot and arrow, and its title takes the whole width", () => {
	const url = "https://a.test/";
	const link = (id: string, config: object = {}, icon?: string) =>
		block("link", { id, title: id, url, icon, config });
	const { container } = render(
		page(
			pageData({}, [
				link("plain"),
				link("left", { textAlign: "left", emoji: "A" }),
				link("right", { emoji: "B", emojiPosition: "right", textAlign: "right" }),
				link("old", { textAlign: "constructor", emoji: "C" }),
				link("cover", { variant: "featured", thumbnail: "https://a.test/a.png", description: "D" }),
			]),
		),
	);
	const [plain, left, right, old, cover] = [...container.querySelectorAll("a.ld-link-block")];
	const HIDDEN = "@max-[18rem]:hidden";
	/** The slots at the start and the end, around the words. */
	const slots = (card?: Element) => {
		const words = card!.querySelector("span.min-w-0")!;
		expect(card).toHaveClass("@max-[18rem]:flex-col");
		expect(words).toHaveClass("@max-[18rem]:w-full", "@max-[18rem]:flex-none");
		return [words.previousElementSibling!, words.nextElementSibling!] as const;
	};
	for (const slot of slots(plain)) expect(slot).toHaveClass(HIDDEN);
	const [icon, arrow] = slots(left);
	expect(icon).not.toHaveClass(HIDDEN);
	expect(icon).toHaveClass("@max-[18rem]:ltr:self-start");
	expect(arrow).toHaveClass(HIDDEN);
	const [empty, emoji] = slots(right);
	expect(empty.textContent).toBe("");
	expect(emoji).not.toHaveClass(HIDDEN);
	expect(emoji).toHaveClass("@max-[18rem]:ltr:self-end");
	expect(slots(old)[0].className).not.toMatch(/self-|native code/);
	expect(cover!.querySelector("span.-mt-8")).toHaveClass("@max-[18rem]:flex-col");
	expect(cover!.querySelector(".mt-5")).toHaveClass("block", "@max-[18rem]:px-3");
	expect(container.querySelector('[class*="line-clamp"]')).toBeNull();
});

describe("owner words that are only spaces", () => {
	const S = "   ";
	it("count as none in every block", () => {
		const doc = parse(
			pageData({ brandingEnabled: true, brandingText: S }, [
				block("header", { title: S }),
				block("text", { config: { body: S } }),
				block("location", { title: "Chicago", config: { address: S } }),
				block("link", { title: S, url: "https://a.test/", config: { description: S } }),
				block("vcard", { title: S, config: { buttonText: S } }),
				block("connect", { title: S, config: { buttonText: S } }),
				block("connect", { id: "inline", title: S, config: { displayMode: "inline" } }),
			]),
		);
		const text = (selector: string) => doc.querySelector(selector)?.textContent?.trim();
		expect(doc.querySelector(".ld-header-block :is(h1,h2,h3,h4,h5,h6), .ld-text-block")).toBeNull();
		expect(text(".ld-location-block")).toBe("Chicago");
		expect(text(".ld-link-block")).toBe("Visit a.test (opens in new tab)");
		expect(doc.querySelector(".ld-link-block [title]")).toBeNull();
		expect(text(".ld-vcard-block")).toBe("Save contact");
		expect(text(".ld-connect-block button")).toBe("Contact me");
		expect(text(".ld-connect-block h2")).toBe("Contact me");
		expect(text(".ld-footer")).toContain("Powered by LinkDen");
	});
});

describe("settings stored before they were checked", () => {
	it.each(["constructor", "__proto__"])("a choice stored as %s counts as no choice", (choice) => {
		const config = {
			textAlign: choice,
			borderRadius: choice,
			shadow: choice,
			size: choice,
			aspectRatio: choice,
			maxWidth: choice,
			displayMode: choice,
		};
		const html = (extra: object) =>
			renderToString(
				page(
					pageData(
						{},
						everyBlock().map((b) => ({
							...b,
							config: JSON.stringify({ ...JSON.parse(b.config ?? "{}"), ...extra }),
							embedType: b.embedType && "displayMode" in extra ? choice : b.embedType,
						})),
					),
				),
			);
		expect(html(config)).not.toMatch(/native code|\[object|undefined/);
	});

	const object = { a: 1 };
	it.each([
		["location", { address: object, linkType: "google" }],
		["link", { description: object }],
		["text", { body: object }],
		["connect", { buttonText: object }],
		["vcard", { buttonText: object }],
		["header", { emoji: object }],
		// String() throws on these.
		["header", { headingLevel: { toString: null } }],
		["text", { textAlign: { toString: null } }],
	])("an object where a %s block draws words doesn't stop the page", (type, config) => {
		const doc = parse(
			pageData({}, [
				block(type, { title: "Mine", url: "https://a.test/", config }),
				block("link", { id: "next", title: "Next", url: "https://b.test/" }),
			]),
		);
		expect(doc.querySelector('a[href="https://b.test/"]')).not.toBeNull();
		expect(doc.body.textContent).not.toContain("[object");
	});

	it("a color that isn't #RRGGBB counts as none", () => {
		const evil = "red;background-image:url(https://evil.test/x)";
		const doc = parse(
			pageData({}, [
				block("link", {
					title: "Site",
					url: "https://a.test/",
					config: { customBgColor: evil, customTextColor: evil },
				}),
				block("vcard", { config: { customBgColor: evil } }),
			]),
		);
		expect(doc.documentElement.innerHTML).not.toContain("evil.test");
		expect(doc.querySelector(".ld-link-block")?.getAttribute("style")).toContain("var(--pt-card)");
	});

	it("a place without two numbers is found by its address", () => {
		const href = (coordinates: object) =>
			parse(
				pageData({}, [
					block("location", { config: { address: "Chicago", linkType: "google", coordinates } }),
				]),
			)
				.querySelector(".ld-location-block a")
				?.getAttribute("href");
		expect(href({ lat: "1&q=x", lng: null })).toMatch(/query=Chicago$/);
		expect(href({ lat: 41.9, lng: -87.6 })).toMatch(/query=41\.9,-87\.6$/);
	});

	it("older words that are only too long stay", () => {
		const description = "w".repeat(400);
		const link = block("link", {
			title: "Site",
			url: "https://a.test/",
			config: { variant: "classic", description },
		});
		expect(parse(pageData({}, [link])).body.textContent).toContain(description);
	});
});

describe("the editor's preview", () => {
	it("marks each block, and the live page doesn't", () => {
		const blocks = everyBlock();
		const data = pageData({}, blocks);
		const marks = [...parse(data, "light").querySelectorAll("[data-ld-block]")].map((el) =>
			el.getAttribute("data-ld-block"),
		);
		expect(marks).toEqual(blocks.map((b) => b.id));
		expect(parse(data).querySelector("[data-ld-block]")).toBeNull();
	});
});
