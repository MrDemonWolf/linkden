import { components } from "@orama/orama";
import type { AdvancedIndex, AdvancedOptions } from "fumadocs-core/search/server";

type StructuredData = AdvancedIndex["structuredData"];

/** Long pages for contributors. Search finds them by title, description and heading only. */
const TITLES_ONLY = /^\/docs\/(design-system|changelog|reference\/api)(\/|$)/;

/** The one page whose job is to say what a setting name means. */
const SETTINGS_PAGE = "/docs/self-hosting/environment-variables";

/** Nothing but code names, such as `WALLET_SIGNER_KEY`: a table cell that explains nothing alone. */
const CODE_ONLY = /^`[^`]+`(?:[\s,/]*`[^`]+`)*$/;

/** Leaves out text that made the index heavy and filled the first results with bare names. */
export function searchable(url: string, data: StructuredData): StructuredData {
	if (TITLES_ONLY.test(url)) return { headings: data.headings, contents: [] };
	if (url === SETTINGS_PAGE) return data;
	return {
		headings: data.headings,
		contents: data.contents.filter(({ content }) => !CODE_ONLY.test(content.trim())),
	};
}

// Search reads `content`, groups by `page_id` and filters by `tags`. Fumadocs also indexes
// addresses and breadcrumbs by default, which nobody searches and which add about 40 KB.
const schema = { content: "string", page_id: "string", tags: "enum[]" } as const;

const index = components.index.createIndex();

/**
 * Options for the exported index. Nothing sorts it, so the sort data is left out too. Search never
 * looks for words in `page_id` and groups by the stored value, so its word list (about 17 KB with
 * gzip) is left out as well.
 */
export const indexOptions = {
	language: "english",
	sort: { enabled: false },
	schema,
	components: {
		index: {
			...index,
			insert: (...args: Parameters<typeof index.insert>) =>
				args[2] === "page_id" ? undefined : index.insert(...args),
		},
	},
} satisfies Omit<AdvancedOptions, "indexes"> & { schema: typeof schema };
