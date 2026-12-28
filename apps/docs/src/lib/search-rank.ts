/** The parts of a Fumadocs search result that decide its place. */
interface Result {
	type: "page" | "heading" | "text";
	url: string;
	content: string;
}

const CONTRIBUTOR_PAGE = /^\/docs\/(design-system|changelog)(\/|$)/;

/** Results carry markdown with the matched words in `<mark>`. */
const plain = (content: string) => content.replace(/<\/?mark>/g, "").toLowerCase();

/** Every word of the query starts a word of the text, so "backup" finds "Backups and import". */
function names(content: string, words: string[]): boolean {
	const found = plain(content).split(/[^\p{L}\p{N}]+/u);
	return words.length > 0 && words.every((word) => found.some((other) => other.startsWith(word)));
}

/**
 * Puts the page that is about the search first: one with the words in its title, then one with
 * them in a heading, then pages that only mention them. Pages for contributors come last. Within
 * a group the search engine's own order stays.
 */
export function rankResults<T extends Result>(results: readonly T[], query: string): T[] {
	const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	const pages: T[][] = [];
	for (const result of results) {
		if (result.type === "page" || !pages.length) pages.push([]);
		pages.at(-1)?.push(result);
	}
	const rank = (page: T[]) => {
		if (page.some(({ type, url }) => type === "page" && CONTRIBUTOR_PAGE.test(url))) return 3;
		if (page.some(({ type, content }) => type === "page" && names(content, words))) return 0;
		return page.some(({ type, content }) => type === "heading" && names(content, words)) ? 1 : 2;
	};
	return pages
		.map((page) => ({ page, rank: rank(page) }))
		.sort((a, b) => a.rank - b.rank)
		.flatMap(({ page }) => page);
}
