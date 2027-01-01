import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	allowSlowImports,
	everyBlock,
	block as fixture,
	pageData,
} from "@/components/public/__tests__/page-fixture";
import type { PageData } from "@/components/public/page-data";
import { PagePreview, type PreviewBlock, previewCaption } from "../page-preview";
import { PreviewFrameContext } from "../page-preview-viewport";

allowSlowImports();

const api = vi.hoisted(() => ({
	page: vi.fn(),
	blocks: vi.fn(),
	settings: vi.fn(),
	publication: vi.fn(),
}));
vi.mock("@linkden/env/web", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://public.example" } }));
vi.mock("@/utils/trpc", () => {
	const query = (key: string[], run: () => unknown) => ({
		queryOptions: () => ({ queryKey: [key], queryFn: run }),
		queryKey: () => [key],
	});
	return {
		trpc: {
			public: { getPage: query(["public", "getPage"], () => api.page()) },
			blocks: { list: query(["blocks", "list"], () => api.blocks()) },
			settings: { getAll: query(["settings", "getAll"], () => api.settings()) },
			publication: { status: query(["publication", "status"], () => api.publication()) },
		},
	};
});
// The real page, watched: `data` is what the picture draws.
const drawn = vi.hoisted(() => ({ data: null as PageData | null, mode: "" }));
vi.mock("@/components/public/public-page-preview", async (original) => {
	const real = await original<typeof import("@/components/public/public-page-preview")>();
	return {
		PublicPagePreview: (props: ComponentProps<typeof real.PublicPagePreview>) => {
			drawn.data = props.data;
			drawn.mode = props.mode;
			return <real.PublicPagePreview {...props} />;
		},
	};
});

const row = (id: string, more: Partial<PreviewBlock> = {}): PreviewBlock => ({
	...fixture("link", { id, title: id, url: "https://example.com" }),
	isEnabled: true,
	status: "published",
	scheduledStart: null,
	scheduledEnd: null,
	...more,
});
const shownIds = () => drawn.data?.blocks.map((b) => b.id);

function mount(props: ComponentProps<typeof PagePreview> = {}, place?: "rail" | "sheet") {
	const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const preview = <PagePreview {...props} />;
	render(
		<QueryClientProvider client={client}>
			{place ? (
				<PreviewFrameContext value={{ place, mode: "dark" }}>{preview}</PreviewFrameContext>
			) : (
				preview
			)}
		</QueryClientProvider>,
	);
	return client;
}

beforeEach(() => {
	drawn.data = null;
	api.page.mockReset().mockResolvedValue(pageData());
	api.blocks.mockReset().mockResolvedValue([]);
	api.settings.mockReset().mockResolvedValue({});
	api.publication.mockReset().mockResolvedValue({ mode: "direct", available: false });
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("what the preview shows", () => {
	it("shows example links only when there are no blocks", async () => {
		mount();
		await screen.findByText("Example links. They go when you add your own.");
		expect(shownIds()?.[0]).toBe("sample-0");
	});

	it("leaves out hidden blocks, a feature that is off and blocks outside their schedule", async () => {
		api.blocks.mockResolvedValue([
			row("shown"),
			row("hidden", { isEnabled: false }),
			row("form", { type: "connect" }),
			row("later", { scheduledStart: "2099-01-05T09:00:00Z" }),
			row("over", { scheduledEnd: "2020-01-05T09:00:00Z" }),
			row("draft", { status: "draft" }),
		]);
		mount();
		await screen.findByText(
			"Includes 1 draft visitors can't see. 2 blocks are outside their schedule.",
		);
		expect(shownIds()).toEqual(["shown", "draft"]);
	});

	it.each([
		["hidden", { isEnabled: false }, "Preview only. This block is hidden."],
		[
			"later",
			{ scheduledStart: new Date(2099, 0, 5, 9) },
			"Preview only. This block starts Jan 5, 2099, 9:00 AM.",
		],
		[
			"over",
			{ scheduledEnd: new Date(2020, 0, 3, 17) },
			"Preview only. This block ended Jan 3, 2020, 5:00 PM.",
		],
	])("always shows the open block: %s", async (id, more, caption) => {
		api.blocks.mockResolvedValue([row("a"), row(id, more)]);
		mount({ focusBlockId: id });
		await screen.findByText(caption);
		expect(shownIds()).toEqual(["a", id]);
	});

	it("draws a saved embed address without its sign-in name, as visitors get it", async () => {
		api.blocks.mockResolvedValue([
			row("clip", {
				type: "embed",
				url: null,
				embedType: "youtube",
				embedUrl: "https://user:secret@www.youtube.com/watch?v=Ex4mpleVid0",
			}),
		]);
		mount({ focusBlockId: "clip" });
		await screen.findByText("What visitors see");
		expect(drawn.data?.blocks[0]?.embedUrl).toBe("https://www.youtube.com/watch?v=Ex4mpleVid0");
	});

	it("follows the clock while nobody touches the page", async () => {
		const start = Date.now() + 60_000;
		vi.useFakeTimers({ now: start - 60_000, toFake: ["Date", "setTimeout", "clearTimeout"] });
		try {
			api.blocks.mockResolvedValue([
				row("a"),
				row("timed", {
					scheduledStart: new Date(start),
					scheduledEnd: new Date(start + 60_000),
				}),
			]);
			mount();
			const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
			await wait(100);
			expect(shownIds()).toEqual(["a"]);
			await wait(60_000);
			expect(shownIds()).toEqual(["a", "timed"]);
			await wait(60_000);
			expect(shownIds()).toEqual(["a"]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not show the open block while its feature is off", async () => {
		api.blocks.mockResolvedValue([row("form", { type: "connect", isEnabled: false })]);
		mount({ focusBlockId: "form" });
		await screen.findByText(/^Messages are off, so this block isn't in the preview\./);
		expect(shownIds()).toEqual([]);
	});

	it("lays unsaved blocks over the saved list, whichever way it is passed", async () => {
		api.blocks.mockResolvedValue([row("a"), row("b")]);
		mount({ overrides: { blocks: [row("b", { title: "Typed" })] } });
		await waitFor(() => expect(shownIds()).toEqual(["a", "b"]));
		expect(drawn.data?.blocks[1]?.title).toBe("Typed");
	});

	it("draws the saved photo or the unsaved one, never the account's picture", async () => {
		api.page.mockResolvedValue(pageData({}, [], { image: "https://photos.example/me" }));
		mount();
		await waitFor(() => expect(drawn.data).not.toBeNull());
		expect(drawn.data?.profile.image).toBeNull();
		cleanup();

		api.settings.mockResolvedValue({ avatar_url: "/api/images/avatar/saved.webp" });
		mount();
		await waitFor(() => expect(drawn.data?.profile.image).toBe("/api/images/avatar/saved.webp"));
		cleanup();

		mount({ overrides: { profile: { image: "" } } });
		await waitFor(() => expect(drawn.data?.profile.image).toBeNull());
	});

	it("waits for the settings, and one Try again covers whatever failed", async () => {
		api.settings.mockRejectedValueOnce(new Error("no"));
		mount();
		expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load the preview");
		expect(drawn.data).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		await waitFor(() => expect(drawn.data).not.toBeNull());
		expect(api.page).toHaveBeenCalledTimes(1);
	});

	it("follows a saved change of the contact card, and keeps the unsaved bio", async () => {
		const client = mount({ overrides: { profile: { bio: "Unsaved" } } });
		await screen.findByText(/^Example links/);
		client.setQueryData([["vcard", "getConfig"]], { enabled: false });
		api.page.mockResolvedValue(pageData({ vcardEnabled: true }));
		await act(() => client.invalidateQueries({ queryKey: [["vcard", "getConfig"]] }));
		await waitFor(() => expect(drawn.data?.settings.vcardEnabled).toBe(true));
		expect(drawn.data?.profile.bio).toBe("Unsaved");
	});
});

describe("around the picture", () => {
	it("has its own light and dark control outside the column and the sheets", async () => {
		const onModeChange = vi.fn();
		mount({ headerLabel: null, onModeChange });
		await screen.findByText(/^Example links/);
		fireEvent.click(screen.getByRole("radio", { name: "Preview in dark mode" }));
		expect(onModeChange).toHaveBeenCalledWith("dark");
		expect(drawn.mode).toBe("dark");
		expect(screen.queryByText(/not here\.$/)).toBeNull();
		expect(screen.queryByRole("button", { name: /copy|open/i })).toBeNull();
	});

	it("leaves the header to the column and to the sheet, and links to the page in the sheet", async () => {
		mount({}, "rail");
		const note = await screen.findByText(
			"Your page as it looks on a phone. Links, forms and embeds work there, not here.",
		);
		expect(note.parentElement?.className).not.toContain("max-w-");
		expect(screen.queryByRole("radiogroup")).toBeNull();
		expect(screen.queryByRole("link", { name: /View page/ })).toBeNull();
		await waitFor(() => expect(drawn.mode).toBe("dark"));
		cleanup();
		mount({}, "sheet");
		const link = await screen.findByRole("link", { name: /^View page ?\(opens in new tab\)$/ });
		expect(link.getAttribute("href")).toBe("https://public.example");
		// One column with the frame, and a tall target that leaves the lines of the note together.
		expect(link.parentElement?.parentElement?.classList).toContain("max-w-[390px]");
		expect(link.classList).toContain("py-1.25");
		expect(link.classList).toContain("pointer-coarse:py-3.75");
		expect(link.classList).not.toContain("inline-flex");
	});

	it("takes no header, a height, a mode and a class from a page of its own", async () => {
		mount({ showHeader: false, maxHeight: "50vh", mode: "dark", className: "look-step" });
		const caption = await screen.findByText(/^Example links/);
		expect(screen.queryByRole("radiogroup")).toBeNull();
		expect(screen.getByRole("region", { name: "Page preview" }).style.maxHeight).toBe("50vh");
		expect(caption.closest(".look-step")).toBeTruthy();
		await waitFor(() => expect(drawn.mode).toBe("dark"));
	});

	it.each([
		["rail", "min-h-[240px]"],
		["sheet", "basis-[160px]"],
	] as const)("keeps the caption and the note whole in the %s", async (place, height) => {
		mount({}, place);
		const caption = await screen.findByText(/^Example links/);
		expect(caption.className).toContain("shrink-0");
		expect(screen.getByText(/^Your page as it looks on a phone/).className).toContain("shrink-0");
		expect(screen.getByRole("region", { name: "Page preview" }).parentElement?.className).toContain(
			height,
		);
	});

	it("puts a plain caption on the scrolling box", async () => {
		mount();
		const caption = await screen.findByText(/^Example links/);
		expect(caption.closest("[role=status], [aria-live]")).toBeNull();
		expect(
			screen.getByRole("region", { name: "Page preview" }).getAttribute("aria-describedby"),
		).toBe(caption.id);
	});

	it("says in words what the picture shows, with unsaved text and without private titles", async () => {
		api.page.mockResolvedValue({
			...pageData({ contactFormEnabled: true, vcardEnabled: true }, [], { bio: "Maps" }),
			socialNetworks: [
				{ slug: "github", name: "GitHub", url: "https://github.com", hex: "#000", svgPath: "" },
				{ slug: "x", name: "X", url: "https://x.com", hex: "#000", svgPath: "" },
			],
		});
		const own = (type: string, more: Parameters<typeof fixture>[1]) =>
			row(type, { ...fixture(type, more), id: type });
		api.blocks.mockResolvedValue([
			own("header", { title: "My work" }),
			own("text", { title: "Private", config: { body: "Some words" } }),
			own("divider", { title: "Private too" }),
			own("image", { config: { src: "https://example.com/a.png", caption: "Lakes" } }),
			own("embed", {
				title: "Clip",
				embedType: "youtube",
				embedUrl: "https://youtu.be/Ex4mpleVid0",
				config: { showTitle: false },
			}),
			own("connect", { title: "Write to me", config: { displayMode: "inline" } }),
			own("vcard", { title: "My card", config: { fullName: "Ada", buttonText: "Keep me" } }),
			{ ...own("location", { title: "Chicago" }), status: "draft" },
			row("talks"),
		]);
		mount({
			focusBlockId: "talks",
			overrides: {
				blocks: [row("talks", { title: "Talks", config: JSON.stringify({ description: "2026" }) })],
			},
		});
		const intro = await screen.findByText("In this preview, from top to bottom:");
		const items = intro.parentElement?.querySelectorAll("ol > li") ?? [];
		expect(Array.from(items, (item) => item.textContent)).toEqual([
			"Profile: Ada. Maps",
			"Social links: GitHub, X",
			"Heading: My work",
			"Text: Some words",
			"Divider",
			"Image: Picture with no description. Lakes",
			"Embed: YouTube",
			"Contact form: Write to me",
			"Contact card: Keep me",
			"Location, draft: Chicago",
			"Link, open in the editor: Talks. 2026",
		]);
	});

	it.each([true, false])(
		"says nothing of an embed without its link (Show title: %s)",
		async (showTitle) => {
			const clip = (embedUrl: string) =>
				row("clip", {
					...fixture("embed", {
						title: "Clip",
						embedType: "youtube",
						embedUrl,
						config: { showTitle },
					}),
					id: "clip",
				});
			api.blocks.mockResolvedValue([clip("https://youtu.be/Ex4mpleVid0")]);
			mount({ focusBlockId: "clip", overrides: { blocks: [clip("")] } });
			await screen.findByText("In this preview, from top to bottom:");
			const last = () => document.querySelector("ol > li:last-child")?.textContent;
			expect(last()).toBe("Embed, open in the editor");
		},
	);
});

describe("two previews at once", () => {
	it("load nothing from other sites, draw only in their own box and repeat no id", async () => {
		api.page.mockResolvedValue(
			pageData({
				contactFormEnabled: true,
				vcardEnabled: true,
				captchaProvider: "turnstile",
				captchaSiteKey: "key",
			}),
		);
		api.blocks.mockResolvedValue(everyBlock().map((b) => ({ ...row(b.id), ...b })));
		const client = new QueryClient();
		const { container } = render(
			<QueryClientProvider client={client}>
				<PagePreview />
				<PagePreview />
			</QueryClientProvider>,
		);
		await waitFor(() => expect(container.querySelectorAll(".ld-page")).toHaveLength(2));
		await waitFor(() => expect(container.querySelectorAll("form")).toHaveLength(2));
		expect(document.querySelectorAll("iframe, script[src], link[rel=stylesheet]")).toHaveLength(0);
		// Nothing but the test's own container: no toaster, dialog or banner beside it.
		expect(Array.from(document.body.children)).toEqual([container]);
		const ids = Array.from(document.querySelectorAll("[id]"), (element) => element.id);
		expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
		expect(container.querySelectorAll("[inert] .ld-page")).toHaveLength(2);
	});
});

describe("previewCaption", () => {
	const nothing: Parameters<typeof previewCaption>[0] = {
		isSample: false,
		open: null,
		isUnsaved: false,
		drafts: 0,
		outsideSchedule: 0,
		unfinished: 0,
		empty: null,
		mode: "direct",
	};
	const caption = (more: Partial<typeof nothing>) => previewCaption({ ...nothing, ...more });
	const open = { ...row("a"), featureOff: false };

	it("says 'What visitors see' alone, and only in direct mode", () => {
		expect(caption({})).toBe("What visitors see");
		expect(caption({ mode: undefined })).toBe("Your saved page.");
		expect(caption({ mode: "static" })).toBe(
			"Your saved page. Visitors see changes after you publish.",
		);
		expect(caption({ isUnsaved: true })).toBe("Includes changes you haven't saved.");
	});

	it("says what else is in the picture beside the example links", () => {
		// With no blocks, every one of them is hidden.
		const sample = { isSample: true, empty: "all-hidden" } as const;
		expect(caption(sample)).toBe("Example links. They go when you add your own.");
		expect(caption({ ...sample, isUnsaved: true, mode: "static" })).toBe(
			"Example links. They go when you add your own. Includes changes you haven't saved. Visitors see changes after you publish.",
		);
	});

	it("joins the lines in order, with the publish line last", () => {
		expect(
			caption({ isUnsaved: true, drafts: 2, outsideSchedule: 1, empty: "other", mode: "static" }),
		).toBe(
			"Includes unsaved changes and 2 drafts visitors can't see. 1 block is outside its schedule. No blocks to show. The blocks list says why. Visitors see changes after you publish.",
		);
		expect(caption({ empty: "all-hidden" })).toBe("All your blocks are hidden.");
	});

	it("uses one line about the open block, and then leaves out the others' schedules", () => {
		expect(caption({ open, outsideSchedule: 2 })).toBe("What visitors see");
		expect(
			caption({
				open: { ...open, type: "vcard", featureOff: true, isEnabled: false },
				isUnsaved: true,
			}),
		).toBe(
			"Contact cards are off, so this block isn't in the preview. Includes changes you haven't saved.",
		);
		const image = { ...open, type: "image", config: "{}" };
		expect(caption({ open: image })).toBe("This block shows nothing until it has an image.");
		expect(caption({ open: { ...image, isEnabled: false } })).toBe(
			"Preview only. This block is hidden.",
		);
		expect(caption({ open: { ...image, config: '{"src":"https://a.example/a.png"}' } })).toBe(
			"What visitors see",
		);
		// It draws its own "Add an address" box.
		expect(caption({ open: { ...open, url: null } })).toBe("What visitors see");
	});

	it("says when a block is left out until it is finished", async () => {
		const one = "Visitors won't see 1 block until it's finished.";
		expect(caption({ unfinished: 1 })).toBe(one);
		expect(caption({ unfinished: 2, isUnsaved: true })).toBe(
			"Includes changes you haven't saved. Visitors won't see 2 blocks until they're finished.",
		);

		const card = { ...fixture("vcard", { id: "card", title: "Card" }), config: "{}" };
		api.page.mockResolvedValue(pageData({ vcardEnabled: true }));
		api.blocks.mockResolvedValue([
			row("link"),
			row("card", card),
			// These have words of their own.
			row("hidden", { url: null, isEnabled: false }),
			row("draft", { url: null, status: "draft" }),
		]);
		mount();
		await screen.findByText(`Includes 1 draft visitors can't see. ${one}`);
		expect(screen.queryByText("What visitors see")).toBeNull();
	});
});

it("moves the year of the footer text on at New Year", async () => {
	vi.useFakeTimers({ now: new Date(2026, 11, 31, 23, 59, 50), shouldAdvanceTime: true });
	try {
		mount({ overrides: { settings: { brandingText: "Since {{year}}" } } });
		await waitFor(() => expect(drawn.data?.settings.brandingText).toBe("Since 2026"));
		await act(async () => vi.advanceTimersByTime(11_000));
		expect(drawn.data?.settings.brandingText).toBe("Since 2027");
	} finally {
		vi.useRealTimers();
	}
});
