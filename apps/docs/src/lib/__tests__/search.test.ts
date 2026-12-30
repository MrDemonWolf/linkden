// @vitest-environment node
import { describe, expect, it } from "vitest";
import { searchable } from "../search-index";
import { rankResults, searchTerms } from "../search-rank";
import { shorten, snippet } from "../search-short";

const page = (url: string, content: string) => ({ type: "page" as const, url, content });
const heading = (url: string, content: string) => ({ type: "heading" as const, url, content });
const text = (url: string, content: string) => ({ type: "text" as const, url, content });

describe("search results", () => {
	it("leaves common words and endings out of a search", () => {
		expect(searchTerms("Emails not sending")).toBe("Email send");
		expect(searchTerms("how to")).toBe("how to");
		expect(searchTerms("dns")).toBe("dns");
		expect(searchTerms("address")).toBe("address");
		expect(searchTerms("import links")).toBe("import links");
		expect(searchTerms("emails not sending?")).toBe("email send");
		expect(searchTerms("Why are my emails not sending?")).toBe("email send");
		expect(searchTerms("why?")).toBe("why");
		expect(searchTerms("WALLET_SIGNER_KEY")).toBe("WALLET_SIGNER_KEY");
	});

	it("puts titles before headings, headings before text, and contributor pages last", () => {
		const system = [page("/docs/design-system", "<mark>Theme</mark> tokens")];
		const mention = [page("/docs/a", "First"), text("/docs/a", "a <mark>theme</mark>")];
		const inHeading = [
			page("/docs/b", "Second"),
			heading("/docs/b#x", "Pick a <mark>theme</mark>"),
		];
		const inTitle = [page("/docs/c", "<mark>Theme</mark>s and design"), text("/docs/c", "text")];
		expect(rankResults([...system, ...mention, ...inHeading, ...inTitle], " THEME ")).toEqual([
			...inTitle,
			...inHeading,
			...mention,
			...system,
		]);
	});

	it("wants every word, and only at the start of a word", () => {
		const own = page("/docs/domain", "Custom domain");
		const other = page("/docs/other", "Customers");
		expect(rankResults([other, own], "custom dom")[0]).toBe(own);
		expect(rankResults([page("/docs/x", "Subdomain"), own], "domain")[0]).toBe(own);
	});

	it("keeps the engine's order when nothing tells the pages apart", () => {
		const results = [page("/docs/a", "A"), page("/docs/b", "B")];
		expect(rankResults(results, "zzz")).toEqual(results);
		expect(rankResults([], "zzz")).toEqual([]);
	});
});

describe("short results", () => {
	it("shows a page with its introduction, then headings, and two hits at most", () => {
		const title = page("/docs/a", "<mark>Theme</mark>s");
		const results = [
			title,
			text("/docs/a#a", "a <mark>theme</mark>"),
			heading("/docs/a#b", "Pick a <mark>theme</mark>"),
			text("/docs/a", "How it looks."),
		];
		expect(shorten(results)).toEqual([
			title,
			{ ...text("/docs/a", "How it looks."), page: "Themes" },
			{ ...heading("/docs/a#b", "Pick a <mark>theme</mark>"), page: "Themes" },
		]);
	});

	it("gives every hit under a page a place of its own", () => {
		const results = [
			page("/docs/a", "First"),
			text("/docs/a", "One <mark>theme</mark>."),
			text("/docs/a", "One <mark>theme</mark> again."),
			text("/docs/a#b", "Pick a <mark>theme</mark>."),
			page("/docs/c", "Second"),
			text("/docs/c", "A <mark>theme</mark>."),
			text("/docs/c", "The same <mark>theme</mark>."),
		];
		expect(shorten(results).map(({ url }) => url)).toEqual([
			"/docs/a",
			"/docs/a",
			"/docs/a#b",
			"/docs/c",
			"/docs/c",
		]);
	});

	it("cuts a long paragraph around the match", () => {
		const long = `${"One more plain sentence here. ".repeat(6)}Set \`NAME\` in **bold** or [a <mark>theme</mark>](/docs/x) now. ${"And after it. ".repeat(12)}`;
		expect(long.length).toBeGreaterThan(400);
		const short = snippet(long);
		expect(short).toContain("<mark>theme</mark> now.");
		expect(short).not.toMatch(/`|\*\*|\/docs\/x/);
		expect(short.replace(/<\/?mark>/g, "").length).toBeLessThanOrEqual(112);
		expect(short).toMatch(/^….*…$/);
	});

	it("leaves short text whole", () => {
		expect(snippet("Pick a <mark>theme</mark> you like.")).toBe(
			"Pick a <mark>theme</mark> you like.",
		);
	});
});

describe("searchable text", () => {
	const contents = ["`ONE`", "`one`, `two` / `three`", "Set `ONE` to a value", "Plain"].map(
		(content) => ({ heading: undefined, content }),
	);
	const data = { headings: [{ id: "h", content: "Heading" }], contents };

	it("drops cells that hold only code names", () => {
		expect(searchable("/docs/guide/x", data).contents.map(({ content }) => content)).toEqual([
			"Set `ONE` to a value",
			"Plain",
		]);
		expect(searchable("/docs/self-hosting/environment-variables", data)).toBe(data);
	});

	it("keeps only the headings of the long pages for contributors", () => {
		expect(searchable("/docs/reference/api", data)).toEqual({
			headings: data.headings,
			contents: [],
		});
		expect(searchable("/docs/reference/faq", data).contents).toHaveLength(2);
	});
});
