import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ColorModeScript } from "../color-mode-script";
import { modePair, palette } from "../page-colors";
import { PublicPage } from "../public-page";
import { allowSlowImports, block, everyBlock, pageData, runtime, video } from "./page-fixture";

allowSlowImports();

const fetchFn = vi.fn();
const page = (
	data = pageData(),
	props: Partial<ComponentProps<typeof PublicPage>> = {},
): React.ReactElement => (
	<PublicPage data={data} initialColorMode="light" runtime={runtime} {...props} />
);
const parse = (element: React.ReactElement) =>
	new DOMParser().parseFromString(renderToString(element), "text/html");
const wrapper = (root: ParentNode) => root.querySelector<HTMLElement>(".ld-theme")!;

beforeEach(() => {
	localStorage.clear();
	fetchFn.mockReset();
	vi.stubGlobal("fetch", fetchFn);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	const root = document.documentElement;
	for (const name of ["data-ld-mode", "class", "style", "dir"]) root.removeAttribute(name);
	root.lang = "en";
	// biome-ignore lint/suspicious/noDocumentCookie: clears the switch's cookie
	document.cookie = "linkden-color-mode=; max-age=0; path=/";
});

describe("PublicPage privacy", () => {
	it.each([true, false])(
		"does not collect views or clicks with consent banner %s",
		async (consentBannerEnabled) => {
			const data = pageData({ consentBannerEnabled, vcardEnabled: true }, [
				block("link", { title: "Website", url: "https://example.com/" }),
				block("image", {
					title: "Gallery",
					url: "https://example.com/gallery",
					config: { src: "https://example.com/image.png" },
				}),
				block("location", { config: { address: "Chicago", linkType: "google" } }),
				block("vcard", { title: "Save contact" }),
			]);
			data.socialNetworks = [
				{ slug: "github", name: "GitHub", url: "https://github.com/ada", hex: "", svgPath: "M0 0" },
			];
			render(page(data, { maybeAdmin: true }));
			for (const link of screen.getAllByRole("link")) {
				link.addEventListener("click", (event) => event.preventDefault());
				fireEvent.click(link);
			}
			await act(async () => {});
			expect(screen.getByRole("link", { name: "Editor" })).toHaveAttribute("href", "/admin");
			expect(fetchFn).not.toHaveBeenCalled();
		},
	);

	it("a page of links holds no frame, form, banner or policy text", () => {
		const html = renderToString(
			page(pageData({}, [block("link", { title: "Site", url: "https://example.com/" })])),
		);
		expect(html).not.toMatch(/<iframe|<form|Cookie|ld-privacy-text/);
	});
});

describe("PublicPage chrome", () => {
	const cookieSettings = () => screen.queryByRole("button", { name: "Cookie settings" });
	const banner = () => screen.queryByRole("region", { name: "Cookie consent" });

	it("shows the consent banner and 'Cookie settings' on a page with a gated embed", async () => {
		render(page(pageData({}, [video])));
		expect(cookieSettings()).toBeTruthy();
		expect(await screen.findByRole("region", { name: "Cookie consent" })).toBeTruthy();
		expect(document.querySelector("iframe")).toBeNull();
		expect(screen.getByRole("button", { name: "Load YouTube" })).toHaveClass(
			"forced-colors:border",
		);
	});

	// The API and the publication snapshot drop hidden, draft and out-of-schedule
	// blocks before the page renders, so such an embed is simply absent here.
	it.each([
		["the page renders no embed", pageData(), {}],
		["it is the preview", pageData({}, [video]), { previewMode: "light" }],
		[
			"no consent category is offered",
			pageData({ consentCategories: '{"functional":false}' }, [video]),
			{},
		],
	] as const)("shows neither when %s, and no player", async (_, data, props) => {
		render(page(data, props));
		// The banner draws only once its file is here.
		await act(() => import("../consent-banner"));
		expect(cookieSettings()).toBeNull();
		expect(banner()).toBeNull();
		expect(document.querySelector("iframe")).toBeNull();
	});

	it("one box holds the space under the blocks", () => {
		const doc = parse(page(pageData({ brandingPpText: "Words" }, [video])));
		const main = doc.querySelector("main")!;
		expect(main.className).toMatch(/\bpy-8\b/);
		expect(main.querySelector("section")!.parentElement!.className).not.toMatch(/\bpb-/);
		expect(doc.querySelector(".ld-privacy-link")!.parentElement!.className).not.toMatch(/\bpt-/);
	});

	it("puts the live toolbar first inside .ld-page, on the content's column width", () => {
		const { container, unmount } = render(
			page(pageData({ pageLayout: "stacked" }), { maybeAdmin: true }),
		);
		const toolbar = container.querySelector(".ld-page")?.firstElementChild;
		expect(toolbar?.tagName).toBe("HEADER");
		expect(toolbar).toHaveAttribute("data-ld-toolbar");
		expect(toolbar).toContainElement(screen.getByRole("button", { name: "Share this page" }));
		expect(toolbar?.querySelector("[data-ld-mode-toggle]")).not.toBeNull();
		expect(toolbar).toContainElement(screen.getByRole("link", { name: "Editor" }));
		expect(screen.getByRole("link", { name: "Editor" })).toHaveClass("whitespace-nowrap");
		expect(toolbar?.className).toContain("max-w-2xl");
		expect(screen.getByRole("main").className).toContain("max-w-2xl");
		// One side margin, so their edges line up at every text size.
		for (const el of [toolbar, screen.getByRole("main")])
			expect(el?.className).toContain("px-[min(1rem,5vw)]");
		unmount();
		render(page(pageData(), { previewMode: "light" }));
		expect(screen.queryByRole("button", { name: "Share this page" })).toBeNull();
	});

	it("the sticky profile card of a two-column page ends above the consent banner", () => {
		const hero = (pageLayout: "split" | "stacked") => [
			...parse(page(pageData({ pageLayout }))).querySelector(".ld-hero")!.classList,
		];
		expect(hero("split")).toEqual(
			expect.arrayContaining([
				"@4xl:sticky",
				"@4xl:max-h-[calc(100dvh-4rem-var(--ld-consent-h,0px))]",
				"@4xl:overflow-y-auto",
			]),
		);
		expect(hero("stacked").join(" ")).not.toContain("@4xl:");
	});

	it("leaves out a link without a usable address, except in the preview", () => {
		const data = pageData({}, [
			block("link", { title: "Soon", missing: "address" }),
			block("link", { id: "bad", title: "Typo", url: "exmaple", missing: "address" }),
		]);
		const live = render(page(data));
		expect(screen.queryByText("Soon")).toBeNull();
		expect(screen.getByText("Nothing here yet.")).toBeTruthy();
		live.unmount();
		render(page(data, { previewMode: "light" }));
		expect(screen.getByText("Add an address to show this link")).toBeTruthy();
		expect(screen.getByText("Check the address to show this link")).toBeTruthy();
		expect(screen.queryByRole("link")).toBeNull();
	});

	it("leaves out a contact card without details, except in the preview", () => {
		const card = () => screen.queryByRole("link", { name: "Save contact" });
		const data = (vcardDownloadAvailable: boolean) =>
			pageData({ vcardEnabled: true, vcardDownloadAvailable }, [
				block("vcard", { missing: "contact" }),
			]);
		const view = render(page(data(false)));
		expect(card()).toBeNull();
		expect(screen.queryByText("Add contact details to show this card")).toBeNull();
		expect(screen.getByText("Nothing here yet.")).toBeTruthy();
		// The card from Branding is still offered in the footer.
		view.rerender(page(data(true)));
		expect(card()).toHaveAttribute("href", "/card");
		view.unmount();
		render(page(data(false), { previewMode: "light" }));
		expect(screen.getAllByText("Save contact")).toHaveLength(1);
		expect(screen.getByText("Add contact details to show this card")).toBeTruthy();
	});

	it("offers the page's contact card only when there is one and no block draws it", () => {
		const card = () => screen.queryByRole("link", { name: "Save contact" });
		const view = render(page(pageData({ vcardEnabled: true, vcardDownloadAvailable: true })));
		expect(card()).toHaveAttribute("href", "/card");
		view.rerender(page(pageData({ vcardEnabled: true, vcardDownloadAvailable: false })));
		expect(card()).toBeNull();
		view.rerender(page(pageData({ vcardEnabled: true }, [block("vcard")])));
		expect(screen.getAllByRole("link", { name: "Save contact" })).toHaveLength(1);
		expect(card()).toHaveAttribute("href", "/card/vcard-1");
	});

	it("the skip link has the page's 2px focus outline", () => {
		render(page());
		const skip = screen.getByRole("link", { name: "Skip to content" });
		expect(skip).toHaveClass("focus:outline-2", "focus:outline-solid");
		expect(skip.style.outlineColor).toBe(palette.fg);
		// 24px of text and 20px of padding: 44px for a thumb.
		expect(skip).toHaveClass("focus:py-2.5");
	});

	it("names the page by the owner's name alone, verified or not", () => {
		render(page(pageData({}, [], { isVerified: true })));
		expect(screen.getByRole("heading", { level: 1, name: "Ada" })).toBeTruthy();
		expect(screen.queryByRole("img", { name: /verified/i })).toBeNull();
	});

	it("keeps the mark in the room after the last word of the name", () => {
		const heading = (isVerified: boolean) =>
			parse(page(pageData({}, [], { isVerified }))).querySelector("h1")!;
		expect(heading(true).className).not.toContain("flex");
		expect(heading(true).querySelector("span")?.className).toBe("pe-8");
		expect(heading(true).querySelector("span + svg")?.getAttribute("class")).toBe(
			"absolute -ms-6 inline h-[1lh] w-6",
		);
		expect(heading(false).innerHTML).toBe("<span>Ada</span>");
	});

	it("a featured link's description keeps the page's side and chooses only its direction", () => {
		const config = {
			variant: "featured",
			thumbnail: "https://example.com/image.png",
			description: "English words",
		};
		const link = block("link", { title: "Website", url: "https://example.com/", config });
		const words = within(parse(page(pageData({}, [link]))).body).getByText("English words");
		expect(words.dir).toBe("auto");
		// The description's own box, not the link around it.
		expect(words.parentElement?.tagName).toBe("SPAN");
		expect(words.parentElement?.className.split(" ")).toEqual(
			expect.arrayContaining(["block", "text-small"]),
		);
		expect(words.parentElement?.hasAttribute("dir")).toBe(false);
	});

	it("five social icons stand in one row on a 320px phone", () => {
		const data = pageData();
		data.socialNetworks = [
			{ slug: "github", name: "GitHub", url: "https://github.com/ada", hex: "", svgPath: "M0 0" },
		];
		// 5 × 44px and 4 × 4px fit in the 238px of that card.
		expect(parse(page(data)).querySelector(".ld-social-icons")?.className).toContain(
			"@max-[21rem]:gap-1",
		);
	});
});

describe("PublicPage colors", () => {
	const ldNames = [
		"primary",
		"secondary",
		"accent",
		"background",
		"foreground",
		"card",
		"card-foreground",
		"border",
		"muted",
		"muted-foreground",
	];

	it("the custom CSS names follow the switch", () => {
		const { container } = render(page());
		const { style } = container.querySelector<HTMLElement>(".ld-page")!;
		for (const name of ldNames)
			expect(style.getPropertyValue(`--ld-${name}`)).toMatch(/^var\(--pt-\w+\)$/);
	});

	it("the wrapper keeps its language, its room and its fade", () => {
		const live = parse(page(pageData({ siteLanguage: "de-AT" })));
		const { style, lang, dir, lastElementChild } = wrapper(live);
		expect([lang, dir]).toEqual(["de-AT", "ltr"]);
		expect(style.paddingBottom).toBe("var(--ld-consent-h, 0px)");
		expect(style.transition).toBe("background-color 0.5s ease, color 0.5s ease");
		const skip = live.querySelector('a[href="#main-content"]');
		expect(skip?.textContent).toBe("Skip to content");
		// The privacy banner opens here: second with the Tab key, and jumped over by the link.
		expect(skip?.nextElementSibling?.id).toBe("ld-consent");
		expect(skip?.nextElementSibling?.childElementCount).toBe(0);
		expect(live.querySelector("noscript style")).toBeNull();
		expect(lastElementChild?.id).toBe("ld-portal");
		expect(lastElementChild?.childElementCount).toBe(0);
		// The document behind the page is the page's ground, not the base palette's.
		expect(live.querySelector(".ld-theme > style")?.textContent).toBe(
			'body{background-color:#F6F6F7}:where(html[data-ld-mode="dark"],html:not([data-ld-mode]):has(.ld-theme[data-ld-initial="dark"])) body{background-color:#101012}',
		);

		const preview = parse(page(pageData(), { previewMode: "dark" }));
		expect(wrapper(preview).style.paddingBottom).toBe("");
		expect(wrapper(preview).dataset).toMatchObject({ ldInitial: "dark", ldPreview: "" });
		expect(
			preview.querySelector("#ld-consent, #ld-portal, #main-content, noscript, style"),
		).toBeNull();
		expect(wrapper(parse(page(pageData({ siteLanguage: '"><script>' })))).lang).toBe("");
	});

	it("the owner's own CSS comes after the document's ground and is as strong, so it wins", () => {
		const live = parse(page(pageData({ customCss: "body{background-color:#112233}" })));
		expect([...live.querySelectorAll("style")].map((style) => style.textContent)).toEqual([
			// Two rules, each as weak as a plain `body`: all of the dark one's conditions are inside
			// one `:where()`, which adds nothing to a selector's weight.
			expect.stringMatching(/^body\{[^{}]+\}:where\((?:[^()]|\([^()]*\))+\) body\{[^{}]+\}$/),
			"body{background-color:#112233}",
		]);
	});

	it("a Hebrew page runs right to left", () => {
		const { lang, dir } = wrapper(parse(page(pageData({ siteLanguage: "he" }))));
		expect([lang, dir]).toEqual(["he", "rtl"]);
	});

	it("a light and a dark visitor get the same HTML but for the starting mode", () => {
		const data = pageData({ bannerEnabled: true, bannerPreset: "theme-fade" }, everyBlock());
		const [light, dark] = (["light", "dark"] as const).map((initialColorMode) =>
			renderToString(page(data, { initialColorMode })),
		);
		expect(dark).toContain('data-ld-initial="dark"');
		expect(dark?.replace('data-ld-initial="dark"', 'data-ld-initial="light"')).toBe(light);
	});

	it("a stored color cannot add a style of its own", () => {
		const customPrimary = "red;background-image:url(https://evil.test/x)";
		expect(renderToString(page(pageData({ customPrimary }, everyBlock())))).not.toContain(
			"evil.test",
		);
	});

	it("no state fades or brightens words: hover and sending keep their contrast", () => {
		const folder = path.resolve(__dirname, "..");
		const fades = readdirSync(folder)
			.filter((file) => file.endsWith(".tsx"))
			.flatMap((file) =>
				(
					readFileSync(path.join(folder, file), "utf8").match(
						/(?:group-)?(?:hover:(?:brightness|opacity)-\d+)|aria-disabled:opacity-\d+/g,
					) ?? []
				).map((name) => `${file} ${name}`),
			);
		// Both are drawings: the Close cross and a link's arrow.
		expect(fades).toEqual([
			"contact-dialog.tsx hover:opacity-70",
			"link-block.tsx group-hover:opacity-100",
		]);
	});

	it("no color is joined to text", () => {
		const html = renderToString(page(pageData({ bannerEnabled: true }, everyBlock())));
		expect(html).toContain("var(--pt-");
		expect(html).not.toMatch(/var\(--pt-[\w-]+\)[\w#]/);
	});
});

describe("the page's inline script", () => {
	const root = document.documentElement;
	/** Runs the real script; its document listeners stay for this file. */
	const run = (props: ComponentProps<typeof ColorModeScript>) => {
		const { container } = render(<ColorModeScript {...props} />);
		// biome-ignore lint/security/noGlobalEval: runs the component's own inline script
		window.eval(container.querySelector("script")?.textContent ?? "");
	};
	const toggles: [string, EventListenerOrEventListenerObject][] = [];
	const add = document.addEventListener.bind(document);
	beforeEach(() => {
		vi.spyOn(document, "addEventListener").mockImplementation((type, listener, options) => {
			toggles.push([type, listener]);
			add(type, listener, options);
		});
	});
	afterEach(() => {
		for (const [type, listener] of toggles.splice(0)) {
			document.removeEventListener(type, listener);
			document.removeEventListener(type, listener, true);
		}
		vi.restoreAllMocks();
	});
	const osDark = (matches: boolean) => vi.stubGlobal("matchMedia", () => ({ matches }));
	const press = () => fireEvent.click(document.querySelector("[data-ld-mode-toggle]")!);

	it.each([
		["system", true, "dark"],
		["system", false, "light"],
		["light", true, "light"],
		["dark", false, "dark"],
	])("a %s default with a dark system (%s) shows %s", (defaultColorMode, dark, expected) => {
		osDark(dark);
		run({ defaultColorMode });
		expect([root.dataset.ldMode, root.className, root.style.colorScheme]).toEqual([
			expected,
			expected,
			expected,
		]);
	});

	it("sets the document's language and direction, or English without a usable one", () => {
		osDark(false);
		run({ defaultColorMode: "light", lang: "fa-IR" });
		expect([root.lang, root.dir]).toEqual(["fa-IR", "rtl"]);
		run({ defaultColorMode: "light", lang: '"><script>' });
		expect([root.lang, root.dir]).toEqual(["en", "ltr"]);
	});

	it("answers the switch, remembers it, and marks a photo that failed", () => {
		osDark(false);
		run({ defaultColorMode: "light" });
		render(page(pageData({}, [], { image: "https://example.com/ada.png" })));
		press();
		expect([root.dataset.ldMode, root.className]).toEqual(["dark", "dark"]);
		expect(document.cookie).toContain("linkden-color-mode=dark");
		press();
		expect(root.dataset.ldMode).toBe("light");
		const photo = document.querySelector("img")!;
		fireEvent.error(photo);
		expect(photo).toHaveAttribute("data-ld-failed");
	});

	it("gives the browser bar the color of a known mode, and only then", () => {
		osDark(false);
		const bars = [
			["(prefers-color-scheme: light)", "#111111"],
			["(prefers-color-scheme: dark)", "#222222"],
		].map(([media, content]) => {
			const meta = document.createElement("meta");
			Object.assign(meta, { name: "theme-color", media, content });
			return document.head.appendChild(meta);
		});
		const colors = () => bars.map((meta) => meta.content);
		try {
			const bar = { light: "#111111", dark: "#222222" };
			run({ defaultColorMode: "system", bar });
			expect(colors()).toEqual(["#111111", "#222222"]);
			render(page());
			press();
			expect(colors()).toEqual(["#222222", "#222222"]);
			// A cached page doesn't know the saved choice; its script does.
			bars[0]!.content = "#111111";
			run({ defaultColorMode: "system", bar });
			expect(colors()).toEqual(["#222222", "#222222"]);
			const { container } = render(
				<ColorModeScript defaultColorMode="light" bar={{ light: '"</script>', dark: "#222222" }} />,
			);
			expect(container.innerHTML).not.toContain("theme-color");
		} finally {
			for (const meta of bars) meta.remove();
		}
	});

	it("saves the choice for encrypted requests only where the page is encrypted", () => {
		osDark(false);
		const saved: string[] = [];
		Object.defineProperty(document, "cookie", {
			configurable: true,
			get: () => "",
			set: (value: string) => saved.push(value),
		});
		try {
			run({ defaultColorMode: "light" });
			render(page());
			press();
			// The test page is http.
			expect(saved.at(-1)).toBe("linkden-color-mode=dark; path=/; max-age=31536000; SameSite=Lax");
			const script = renderToString(<ColorModeScript defaultColorMode="light" />);
			expect(script).toContain('location.protocol==="https:"?"; Secure":""');
		} finally {
			Reflect.deleteProperty(document, "cookie");
		}
	});

	it("works where cookies are refused", () => {
		osDark(true);
		const refuse = () => {
			throw new DOMException("no", "SecurityError");
		};
		Object.defineProperty(document, "cookie", { configurable: true, get: refuse, set: refuse });
		try {
			run({ defaultColorMode: "system", lang: "he" });
			expect([root.dataset.ldMode, root.lang, root.dir]).toEqual(["dark", "he", "rtl"]);
			render(page(pageData({}, [], { image: "https://example.com/ada.png" })));
			press();
			expect(root.dataset.ldMode).toBe("light");
			press();
			expect(root.dataset.ldMode).toBe("dark");
			fireEvent.error(document.querySelector("img")!);
			expect(document.querySelector("img")).toHaveAttribute("data-ld-failed");
		} finally {
			Reflect.deleteProperty(document, "cookie");
		}
	});

	it("the switch names what it does", () => {
		const { container } = render(page());
		const [toDark, toLight] = container.querySelectorAll<HTMLElement>(
			"[data-ld-mode-toggle] > span",
		);
		expect(within(toDark!).getByText("Switch to dark mode")).toBeTruthy();
		expect(within(toLight!).getByText("Switch to light mode")).toBeTruthy();
		const html = renderToString(page());
		expect(html).toContain(`display:${modePair("inline-flex", "none")}`);
		expect(html).toContain(`display:${modePair("none", "inline-flex")}`);
	});
});

describe("what opens on the page", () => {
	const portal = () => document.getElementById("ld-portal");

	it("the share menu, contact dialog and policy stand in #ld-portal, in the page's colors", async () => {
		render(
			page(
				pageData({ brandingPpText: "Line one.\n\nLine two." }, [
					block("connect", { title: "Say hi", config: { buttonText: "Write" } }),
				]),
			),
		);
		fireEvent.click(screen.getByRole("button", { name: "Share this page" }));
		const menu = await screen.findByRole("menu");
		expect(portal()).toContainElement(menu);
		expect(menu).toHaveClass("focus-ring-inset");
		expect(menu).not.toHaveClass("outline-none");
		fireEvent.click(screen.getByRole("menuitem", { name: "QR code" }));
		const code = await screen.findByRole("dialog", { name: /scan with a phone camera/i });
		expect(portal()).toContainElement(code);
		fireEvent.click(within(code).getByRole("button", { name: "Close" }));
		await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

		fireEvent.click(screen.getByRole("button", { name: "Write" }));
		const form = await screen.findByRole("dialog", { name: "Say hi" });
		expect(portal()).toContainElement(form);
		expect(form.style.backgroundColor).toBe(palette.card);
		expect(form).toHaveClass("focus-ring-inset");
		expect(form).not.toHaveClass("outline-none");
		await vi.waitFor(() => expect(form).toContainElement(document.activeElement as HTMLElement));
		fireEvent.click(within(form).getByRole("button", { name: "Privacy Policy" }));
		const policy = await screen.findByRole("dialog", { name: "Privacy Policy" });
		expect(portal()).toContainElement(policy);
		expect(policy.querySelector(".whitespace-pre-wrap")?.textContent).toBe(
			"Line one.\n\nLine two.",
		);
		expect(document.querySelector('[aria-describedby~="ld-privacy-text"]')).toBeNull();
	});
});
