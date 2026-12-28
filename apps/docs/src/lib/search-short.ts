/** The parts of a Fumadocs search result that a list row shows. */
interface Result {
	type: "page" | "heading" | "text";
	url: string;
	content: string;
}

/** Rows shown under each page. Every row is an option to arrow through. */
const HITS = 2;
/** Letters in a snippet, and how many of them may stand before the match. */
const LENGTH = 110;
const LEAD = 25;

/** Markdown as plain words. The `<mark>` around each matched word stays. */
const words = (markdown: string) =>
	markdown
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/```\w*|`|\*\*/g, "")
		.replace(/\s+/g, " ")
		.trim();

/** A short piece of the text with the first match near its start. */
export function snippet(markdown: string): string {
	// Every second part is a matched word.
	const parts = words(markdown).split(/<\/?mark>/);
	const text = parts.join("");
	const match = parts.length > 1 ? (parts[0]?.length ?? 0) : 0;
	const from = text.length > LENGTH && match > LEAD ? text.lastIndexOf(" ", match - LEAD) + 1 : 0;
	let to = text.length;
	if (to - from > LENGTH) {
		const space = text.lastIndexOf(" ", from + LENGTH);
		to = space > match ? space : from + LENGTH;
	}
	let at = 0;
	const cut = parts.map((part, index) => {
		const piece = part.slice(Math.max(0, from - at), Math.max(0, to - at));
		at += part.length;
		return index % 2 && piece ? `<mark>${piece}</mark>` : piece;
	});
	return `${from ? "…" : ""}${cut.join("")}${to < text.length ? "…" : ""}`;
}

/**
 * Each page with its best few hits: its own introduction, then headings, then other text. Every hit
 * opens a different place.
 */
export function shorten<T extends Result>(results: readonly T[]): (T & { page?: string })[] {
	const pages: { page: T; hits: T[] }[] = [];
	for (const result of results) {
		if (result.type === "page") pages.push({ page: result, hits: [] });
		else pages.at(-1)?.hits.push(result);
	}
	return pages.flatMap(({ page, hits }) => {
		const title = page.content.replace(/<\/?mark>/g, "");
		const place = (hit: T) => {
			if (hit.url === page.url) return 0;
			if (hit.type === "heading") return 1;
			return hit.content.includes("<mark>") ? 2 : 3;
		};
		return [
			page,
			...hits
				.sort((a, b) => place(a) - place(b))
				.filter((hit, index, all) => all.findIndex(({ url }) => url === hit.url) === index)
				.slice(0, HITS)
				.map((hit) => ({ ...hit, content: snippet(hit.content), page: title })),
		];
	});
}
