import { createFromSource } from "fumadocs-core/search/server";
import { indexOptions, searchable } from "@/lib/search-index";
import { source } from "@/lib/source";

export const revalidate = false;
export const { staticGET: GET } = createFromSource(source, {
	...indexOptions,
	buildIndex: ({ url, data }) => ({
		id: url,
		url,
		title: data.title,
		description: data.description,
		structuredData: searchable(url, data.structuredData),
	}),
});
