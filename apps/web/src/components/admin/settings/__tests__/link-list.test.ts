import { describe, expect, it } from "vitest";
import {
	addressProblem,
	linksAsCsv,
	linksAsText,
	linksOnPage,
	readLinks,
	rowsAsText,
	sameAddressKey,
	titleProblem,
} from "../link-list";

const block = (over: object) => ({
	type: "link",
	title: "Shop",
	url: "https://example.com/shop",
	status: "published",
	isEnabled: true,
	...over,
});
const NOW = new Date("2027-01-01T12:00:00Z");

const SPACED =
	"There is a space in this address, so this is left out. Take the space out, or move the title to its field.";

describe("readLinks", () => {
	it("reads a title and an address on one line", () => {
		expect(
			readLinks(
				[
					"My shop https://example.com/shop",
					"Blog\thttps://example.com/blog",
					"Talks - https://example.com/talks",
					"Music: https://example.com/music",
					"https://example.com/news\tNews",
					"https://example.com/a,b, Press",
				].join("\r\n"),
			),
		).toEqual([
			{ title: "My shop", url: "https://example.com/shop" },
			{ title: "Blog", url: "https://example.com/blog" },
			{ title: "Talks", url: "https://example.com/talks" },
			{ title: "Music", url: "https://example.com/music" },
			{ title: "News", url: "https://example.com/news" },
			{ title: "Press", url: "https://example.com/a,b" },
		]);
	});

	it("reads an address on the line under its title, with or without empty lines", () => {
		expect(
			readLinks("My shop\nhttps://example.com/shop\n\n  Blog \n\nhttps://example.com/blog\n"),
		).toEqual([
			{ title: "My shop", url: "https://example.com/shop" },
			{ title: "Blog", url: "https://example.com/blog" },
		]);
	});

	it("keeps a title without an address as its own row, and doesn't guess one", () => {
		expect(readLinks("Shop\nBlog\nhttps://example.com/blog\nexample.com\nMusic")).toEqual([
			{ title: "Shop", url: "" },
			{ title: "Blog", url: "https://example.com/blog" },
			{ title: "example.com", url: "" },
			{ title: "Music", url: "" },
		]);
		expect(addressProblem("")).toMatch(/^No address/);
	});

	it("reads an address with a space in it as the address of the title above, and refuses it", () => {
		for (const url of ["https://my store.example", "https://example.com/a and more"]) {
			expect(readLinks(`Shop\n${url}\nBlog https://example.com/blog`)).toEqual([
				{ title: "Shop", url },
				{ title: "Blog", url: "https://example.com/blog" },
			]);
			expect(addressProblem(url)).toBe(SPACED);
		}
	});

	it.each([
		"https://my store.example",
		"https://example.com/a and more",
		"https://example.com/shop more",
		"https://example.com/news News",
	])("reads %s alone on its line as one address, and refuses it", (url) => {
		expect(readLinks(`${url}\nBlog https://example.com/blog\n${url}`)).toEqual([
			{ title: "", url },
			{ title: "Blog", url: "https://example.com/blog" },
			{ title: "", url },
		]);
		expect(addressProblem(` ${url} `)).toBe(SPACED);
	});

	it("takes a tab after an address as a mark, and no other tab", () => {
		const rows = [
			"Address\tTitle",
			"https://example.com/a\tNews",
			" https://example.com/b \t\tMy shop",
		];
		expect(readLinks(rows.join("\n"))).toEqual([
			{ title: "Address Title", url: "" },
			{ title: "News", url: "https://example.com/a" },
			{ title: "My shop", url: "https://example.com/b" },
		]);
		expect(readLinks("https://my store.example\tShop")).toEqual([
			{ title: "", url: "https://my store.example Shop" },
		]);
	});

	it("reads an address before its title under another line when a mark divides the two", () => {
		const marked = ["/a, Press", "/b - News", "/c | Shop"].map(
			(end) => `https://example.com${end}`,
		);
		expect(readLinks(`My links\n${marked.join("\n")}`)).toEqual([
			{ title: "My links", url: "" },
			{ title: "Press", url: "https://example.com/a" },
			{ title: "News", url: "https://example.com/b" },
			{ title: "Shop", url: "https://example.com/c" },
		]);
	});

	it("takes one comma off an address at the end of its line", () => {
		const url = "https://example.com/news";
		expect(readLinks(`News ${url},\nBlog\n${url},\n${url},\nPress ${url},,`)).toEqual([
			{ title: "News", url },
			{ title: "Blog", url },
			{ title: "", url },
			{ title: "Press", url: `${url},` },
		]);
	});

	it("drops the characters nobody sees, and keeps the joiners in a title", () => {
		const shop = [{ title: "Shop", url: "https://example.com/shop" }];
		for (const between of ["\n\u200B", "\n\u200B\n", "\n\uFEFF\u2066"]) {
			expect(readLinks(`Shop${between}https://example.com/shop\u200B`)).toEqual(shop);
		}
		expect(readLinks("👩\u200D💻 https://example.com")[0]?.title).toBe("👩\u200D💻");
	});

	it("keeps an address without a title", () => {
		expect(readLinks("https://example.com/a\nhttps://example.com/b")).toEqual([
			{ title: "", url: "https://example.com/a" },
			{ title: "", url: "https://example.com/b" },
		]);
	});

	it.each(["javascript:alert(1)", "data:text/html,x", "ftp://example.com/x", "mailto:a@b.example"])(
		"shows %s as the address of its title, and refuses it",
		(url) => {
			expect(readLinks(`Shop\n${url}`)).toEqual([{ title: "Shop", url }]);
			expect(addressProblem(url)).toBe("Enter a web address, like https://example.com");
		},
	);

	it("refuses a sign-in name, and text over the limits", () => {
		expect(addressProblem("https://me:secret@example.com")).toBe(
			"Take out the part before the @ in this link.",
		);
		expect(addressProblem(`https://example.com/${"a".repeat(2048)}`)).toBe(
			"Shorten this to 2,048 characters or fewer.",
		);
		expect(addressProblem("example.com/me")).toBeUndefined();
		expect(titleProblem("a".repeat(200))).toBeUndefined();
		expect(titleProblem("a".repeat(201))).toBe("Shorten this to 200 characters or fewer.");
	});

	it("shows a title as the server will save it", () => {
		expect(readLinks("<b>Shop</b> https://example.com")).toEqual([
			{ title: "Shop", url: "https://example.com" },
		]);
	});

	it("reads 1 MB of text without a stall", () => {
		const started = performance.now();
		readLinks(`${"a ".repeat(250_000)}\n${"<a ".repeat(160_000)}`);
		const nested = `${"<a".repeat(330_000)}${">".repeat(330_000)}`;
		const [link] = readLinks(`${nested}\nhttps://example.com`);
		expect(performance.now() - started).toBeLessThan(2_000);
		expect(titleProblem(link?.title ?? "")).toBe("Shorten this to 200 characters or fewer.");
	});
});

describe("the list of links on the page", () => {
	it("has only links that are on, in their schedule and no drafts, each under its heading", () => {
		const links = linksOnPage(
			[
				block({ title: "First" }),
				block({ type: "header", title: "Work", url: null }),
				block({ title: "Second", config: '{"description":"All my work"}' }),
				block({ title: "Draft", status: "draft" }),
				block({ title: "Hidden", isEnabled: false }),
				block({ title: "Later", scheduledStart: "2027-01-02T00:00:00Z" }),
				block({ title: "Over", scheduledEnd: "2026-12-31T00:00:00Z" }),
				block({ title: "No address", url: null }),
				block({ type: "header", title: "Hidden heading", url: null, isEnabled: false }),
				block({ type: "text", title: "Text", url: null, config: '{"body":"x"}' }),
				block({ title: "Login", url: "https://me:secret@example.com/x" }),
			],
			NOW,
		);
		expect(links).toEqual([
			{ section: "", title: "First", url: "https://example.com/shop", description: "" },
			{
				section: "Work",
				title: "Second",
				url: "https://example.com/shop",
				description: "All my work",
			},
			{ section: "Work", title: "Login", url: "https://example.com/x", description: "" },
		]);
	});

	it("is read back unchanged by the paste import", () => {
		const titles = [
			"My shop",
			"",
			"",
			"Music:",
			"Talks -",
			"=SUM(1)",
			"Über uns 🐺 | Team",
			"https://example.com",
			"See https://example.com/a",
			"https://example.com/a -",
			"https://example.com/a and more",
			"example.com",
			"x < 5",
			"1,000, and more,",
		];
		const list = titles.map((title, n) => ({ title, url: `https://example.com/${n}?a=b|c,d:` }));
		expect(readLinks(linksAsText(list))).toEqual(list);
		expect(
			linksAsText([{ title: "https://example.com/a\tNews", url: "https://example.com" }]),
		).toBe("https://example.com/a\tNews | https://example.com");
		expect(linksAsText(list.slice(0, 1))).toBe("My shop\nhttps://example.com/0?a=b|c,d:");

		// Copied from a web page: the title loses what nobody sees, and the list gets no extra link.
		const url = "https://example.com/b";
		const copied = [
			"See \u200Bhttps://example.com/a",
			"\uFEFF https://example.com/a",
			"See\u00A0https://example.com/a",
		];
		expect(readLinks(linksAsText(copied.map((title) => ({ title, url }))))).toEqual([
			{ title: "See https://example.com/a", url },
			{ title: "https://example.com/a", url },
			{ title: "See https://example.com/a", url },
		]);
	});

	it("keeps an address that holds a character nobody sees", () => {
		const saved = ["https://example.com/a\u200Bb", "https://example.com/?q=a\u200Bb&c=\uFEFF"];
		const list = saved.map((url) => ({ title: "Shop", url }));
		expect(readLinks(linksAsText(list)).map(({ url }) => new URL(url).href)).toEqual(
			saved.map((url) => new URL(url).href),
		);
	});
});

it.each([linksAsText, rowsAsText])("writes a comma at the end of an address encoded", (write) => {
	const url = "https://example.com/a,b";
	const list = ["Shop", "", "See https://example.com"].map((title) => ({ title, url: `${url},` }));
	expect(readLinks(write(list))).toEqual(list.map(({ title }) => ({ title, url: `${url}%2C` })));
	expect(sameAddressKey(`${url}%2C`)).toBe(sameAddressKey(`${url},`));
	expect(sameAddressKey(`${url}%2c`)).toBe(sameAddressKey(`${url},`));
	expect(sameAddressKey(`${url}%2C`)).not.toBe(sameAddressKey(url));
	expect(sameAddressKey(`${url}%252C`)).not.toBe(sameAddressKey(`${url},`));
});

describe("rowsAsText", () => {
	it("keeps an address with a space in one piece, whatever its title and its words are", () => {
		const text = rowsAsText([
			{ title: "", url: "https://example.com/a - b c" },
			{ title: "Shop", url: "https://example.com/a | b" },
			{ title: "", url: "https://example.com/a, b" },
			{ title: "", url: "https://example.com/a https://example.com/b" },
			{ title: "https://example.com", url: "https://example.com/news News" },
			{ title: "", url: "https://example.com/news News" },
		]);
		expect(readLinks(text)).toEqual([
			// Refused before, so still refused.
			{ title: "", url: "https://example.com/a -%20b%20c" },
			{ title: "Shop", url: "https://example.com/a |%20b" },
			// No spelling with a space stays in one piece here.
			{ title: "", url: "https://example.com/a,%20b" },
			{ title: "", url: "https://example.com/a%20https://example.com/b" },
			{ title: "https://example.com", url: "https://example.com/news%20News" },
			{ title: "", url: "https://example.com/news News" },
		]);
	});

	it("keeps every checked row, and never gives an address to another title", () => {
		const text = rowsAsText([
			{ title: "Music", url: " " },
			{ title: "", url: "https://example.com/a" },
			{ title: "", url: "" },
			{ title: "Shop", url: "example.com/shop" },
			{ title: "Bad", url: "javascript:alert(1)" },
			{ title: "Map", url: "https://example.com/my map" },
			// A mistyped address, then a link without a title: it must not take that text as its title.
			{ title: "Typo", url: "https:/example.com/typo" },
			{ title: "", url: "https://example.com/b" },
		]);
		expect(readLinks(text)).toEqual([
			{ title: "", url: "https://example.com/a" },
			{ title: "Shop", url: "https://example.com/shop" },
			{ title: "Bad", url: "javascript:alert(1)" },
			// Refused before, so still refused.
			{ title: "Map", url: "https://example.com/my map" },
			{ title: "", url: "https://example.com/b" },
			{ title: "Music", url: "" },
			{ title: "Typo", url: "" },
			{ title: "https:/example.com/typo", url: "" },
		]);
	});
});

describe("linksAsCsv", () => {
	it("quotes every field, doubles quotes and keeps formulas from running", () => {
		const row = (title: string) => ({
			section: "",
			title,
			url: "https://example.com",
			description: "",
		});
		const starts = ["=1+1", "+1", "-1", "@SUM(1)", "\t=1", "\r=1"];
		const lines = linksAsCsv([row('Say "hi", all'), ...starts.map(row)]).split("\r\n");
		expect(lines[0]).toBe('\uFEFF"position","section","title","url","description"');
		expect(lines[1]).toBe('"1","","Say ""hi"", all","https://example.com",""');
		starts.forEach((start, n) => {
			expect(lines[n + 2]).toBe(`"${n + 2}","","'${start}","https://example.com",""`);
		});
		expect(lines.at(-1)).toBe("");
	});
});
