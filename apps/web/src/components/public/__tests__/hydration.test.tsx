import { act, cleanup, screen, waitFor } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToReadableStream } from "react-dom/server.browser";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PageData } from "../page-data";
import { PublicPage } from "../public-page";
import { allowSlowImports, block, everyBlock, pageData, runtime } from "./page-fixture";

allowSlowImports();

vi.mock("@paper-design/shaders-react", () => {
	const Stub = () => <canvas data-testid="shader" />;
	return { MeshGradient: Stub, NeuroNoise: Stub, Waves: Stub, GrainGradient: Stub, Swirl: Stub };
});

const links = [
	block("link", { title: "Site", url: "https://example.com/" }),
	block("link", { id: "two", title: "Shop", url: "https://shop.test/" }),
];
const inlineForm = block("connect", { title: "Write to me", config: { displayMode: "inline" } });
const pages: Record<string, PageData> = {
	links: pageData({}, links),
	"all nine blocks": pageData({ vcardEnabled: true }, everyBlock()),
	"a form on the page": pageData({ captchaProvider: "turnstile", captchaSiteKey: "k" }, [
		...links,
		inlineForm,
	]),
	"an animated banner": pageData({ bannerEnabled: true, bannerPreset: "shader-swirl" }, links),
	"right to left": pageData({ siteLanguage: "he" }, everyBlock()),
};

let root: Root | null = null;
let host: HTMLElement;
beforeEach(() => {
	localStorage.clear();
	host = document.body.appendChild(document.createElement("div"));
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	document.documentElement.dataset.ldMode = "dark";
});
afterEach(async () => {
	await act(async () => root?.unmount());
	root = null;
	host.remove();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	delete document.documentElement.dataset.ldMode;
});

/** Drawn the way static-document.tsx does: renderToString gives up on Suspense. */
async function serve(data: PageData) {
	const page = <PublicPage data={data} initialColorMode="light" runtime={runtime} />;
	const stream = await renderToReadableStream(page);
	await stream.allReady;
	return { page, html: await new Response(stream).text() };
}

async function hydrate(page: React.ReactElement, html: string) {
	host.innerHTML = html;
	const problems = vi.fn();
	const errors = vi.spyOn(console, "error").mockImplementation(() => {});
	await act(async () => {
		root = hydrateRoot(host, page, { onRecoverableError: problems });
	});
	return () => {
		expect(errors.mock.calls).toEqual([]);
		expect(problems).not.toHaveBeenCalled();
	};
}

it.each(Object.entries(pages))(
	"a page with %s starts from the server's HTML without a word",
	async (_, data) => {
		const { page, html } = await serve(data);
		// `<!--$!-->` is a part the server gave up on.
		expect(html).not.toContain("<!--$!-->");
		const clean = await hydrate(page, html);
		await act(() => new Promise((r) => setTimeout(r, 100)));
		clean();
	},
);

it("a year in the footer doesn't draw the page again after New Year", async () => {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T12:00:00Z") });
	try {
		const { page, html } = await serve(
			pageData({ brandingEnabled: true, brandingText: "© {{year}} Ada" }, links),
		);
		vi.setSystemTime(new Date("2027-01-02T12:00:00Z"));
		const clean = await hydrate(page, html);
		await act(() => new Promise((r) => setTimeout(r, 100)));
		clean();
		expect(host.querySelector(".ld-footer")?.textContent).toBe("© 2026 Ada");
	} finally {
		vi.useRealTimers();
	}
});

it("keeps the form's place until it has loaded, with one line outside the busy box", async () => {
	const { page, html } = await serve(pages["a form on the page"]!);
	expect(html).not.toContain("<form");
	host.innerHTML = html;
	const line = [...host.querySelectorAll('[role="status"]')].find(
		(el) => el.textContent === "Loading the form…",
	)!;
	expect(line.closest("[aria-busy]")).toBeNull();
	// Without JavaScript the noscript style hides it with the boxes.
	expect(line.closest("[data-ld-needs-js]")).not.toBeNull();
	const clean = await hydrate(page, html);
	const hydratedLine = [...host.querySelectorAll('[role="status"]')].find((el) =>
		el.closest("[data-ld-needs-js]")?.parentElement?.querySelector('[role="group"]'),
	)!;
	await waitFor(() => expect(screen.getByLabelText("First name")).toBeTruthy());
	expect(hydratedLine.isConnected).toBe(true);
	expect(hydratedLine.textContent).toBe("");
	expect(host.querySelector("[aria-busy]")).toBeNull();
	clean();
});
