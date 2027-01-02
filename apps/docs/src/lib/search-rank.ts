/** The parts of a Fumadocs search result that decide its place. */
interface Result {
	type: "page" | "heading" | "text";
	url: string;
	content: string;
}

const CONTRIBUTOR_PAGE = /^\/docs\/(design-system|changelog)(\/|$)/;

/** Long lists of separate subjects: words from two of their headings say nothing together. */
const LIST_PAGE = /^\/docs\/(self-hosting\/troubleshooting|reference\/api)$/;

/** Results carry markdown with the matched words in `<mark>`. */
const plain = (content: string) => content.replace(/<\/?mark>/g, "").toLowerCase();

/** Every word of the query starts a word of the text, so "backup" finds "Backups and import". */
function names(content: string, words: string[]): boolean {
	const found = plain(content).split(/[^\p{L}\p{N}]+/u);
	return words.length > 0 && words.every((word) => found.some((other) => other.startsWith(word)));
}

const COMMON = new Set("a an and are do does for how i is my not no of or the to why".split(" "));

/**
 * The words worth searching for: "Why are my emails not sending?" becomes "email send". Common
 * words stay when nothing else is left. "links" stays whole, because "link" also finds LinkDen and
 * every LINKDEN_ setting. The guides say "install", never "installation".
 */
export function searchTerms(query: string): string {
	const all = query
		.trim()
		.split(/\s+/)
		.map((word) => word.replace(/(?<=\w)\p{P}+$/u, ""));
	const kept = all.filter((word) => !COMMON.has(word.toLowerCase()));
	return (kept.length ? kept : all)
		.map((word) => word.replace(/(?<=\w{4})(ing|(?<=install)ation|(?<!s|\blink)s)$/i, ""))
		.join(" ");
}

/**
 * Puts the page that is about the search first: one with the words in its title, then one with
 * them in a heading, then one with them spread over its headings, then pages that only mention
 * them. A title that holds the first word counts as part of each heading under it, so "cloudflare
 * limits" finds "Costs and limits" in the Cloudflare guide. Pages for contributors come last.
 * Within a group the search engine's own order stays.
 */
export function rankResults<T extends Result>(results: readonly T[], query: string): T[] {
	const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
	const pages: T[][] = [];
	for (const result of results) {
		if (result.type === "page" || !pages.length) pages.push([]);
		pages.at(-1)?.push(result);
	}
	const rank = (page: T[]) => {
		const { url = "", content: title = "" } = page.find(({ type }) => type === "page") ?? {};
		if (CONTRIBUTOR_PAGE.test(url)) return 4;
		if (names(title, words)) return 0;
		const headings = page.filter(({ type }) => type === "heading").map(({ content }) => content);
		if (headings.some((heading) => names(heading, words))) return 1;
		const underTitle = headings.some((heading) => names(`${title} ${heading}`, words));
		if (underTitle && names(title, words.slice(0, 1))) return 1;
		const spread = !LIST_PAGE.test(url) && names(headings.join(" "), words);
		return underTitle || spread ? 2 : 3;
	};
	return pages
		.map((page) => ({ page, rank: rank(page) }))
		.sort((a, b) => a.rank - b.rank)
		.flatMap(({ page }) => page);
}
