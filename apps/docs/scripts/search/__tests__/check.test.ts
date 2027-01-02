// @vitest-environment node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { structure } from "fumadocs-core/mdx-plugins";
import { type AdvancedIndex, initAdvancedSearch } from "fumadocs-core/search/server";
import { beforeAll, describe, expect, it } from "vitest";
import { docsPath } from "../../../src/components/seo/metadata";
import { indexOptions, searchable } from "../../../src/lib/search-index";
import { readDocsPages } from "../../share-cards/pages";
import { FIRST_RESULTS, searchIn, searchProblems } from "../check";

const contentDir = path.resolve(__dirname, "../../../content/docs");
const SETTINGS_PAGE = "/docs/self-hosting/environment-variables";

async function readPage(slugs: string[]) {
	const base = path.join(contentDir, ...slugs);
	const file = await readFile(`${base}.mdx`, "utf8").catch(() =>
		readFile(path.join(base, "index.mdx"), "utf8"),
	);
	return file.replace(/^---[\s\S]*?\n---/, "").replace(/^import .*$/gm, "");
}

let pages: AdvancedIndex[];
let index: string;

// The same index as the export: every guide, through the same filter and options. `next build`
// checks its own file with the same function (scripts/search/check.ts).
beforeAll(async () => {
	pages = await Promise.all(
		(await readDocsPages(contentDir)).map(async ({ slugs, title, description }) => {
			const url = docsPath(slugs);
			const structuredData = searchable(url, structure(await readPage(slugs)));
			return { id: url, url, title, description, structuredData };
		}),
	);
	index = JSON.stringify(await initAdvancedSearch({ ...indexOptions, indexes: pages }).export());
}, 60_000);

describe("search index", () => {
	it("stays small and gives the right guide first", async () => {
		expect(await searchProblems(index)).toEqual([]);
	});

	it("names a wrong first result", async () => {
		const without = pages.filter(({ url }) => url !== FIRST_RESULTS[0][1]);
		const smaller = await initAdvancedSearch({ ...indexOptions, indexes: without }).export();
		expect(await searchProblems(JSON.stringify(smaller))).toEqual([
			expect.stringMatching(/^"wallet" finds .* first, not \/docs\/guide\/apple-wallet$/),
		]);
	});

	it("leaves bare setting names out, except on the page that explains them", async () => {
		const bare = pages
			.filter(({ structuredData }) =>
				structuredData.contents.some(({ content }) => content === "`WALLET_SIGNER_KEY`"),
			)
			.map(({ url }) => url);
		expect(bare).toEqual([SETTINGS_PAGE]);
		const found = await searchIn(index)("WALLET_SIGNER_KEY");
		expect(found.some(({ url }) => url.startsWith(SETTINGS_PAGE))).toBe(true);
	});

	it("leaves out the word list of the page address, which search only groups by", async () => {
		const { frequencies, fieldLengths } = JSON.parse(index).index;
		expect(frequencies.page_id).toEqual({});
		expect(fieldLengths.page_id).toEqual({});
		const pagesFound = (await searchIn(index)("email")).filter(({ type }) => type === "page");
		expect(pagesFound.length).toBeGreaterThan(1);
	});

	it("keeps only titles and headings of the design system, the changelog and the API reference", () => {
		for (const { url, structuredData } of pages) {
			if (!/^\/docs\/(design-system|changelog|reference\/api)/.test(url)) continue;
			expect(structuredData.contents, url).toEqual([]);
			expect(structuredData.headings.length, url).toBeGreaterThan(0);
		}
	});
});
