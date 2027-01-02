import { docs } from "fumadocs-mdx:collections/server";
import { loader } from "fumadocs-core/source";

// By path: the disk gives files in any order, and equal search results keep the order of the pages.
const files = docs.toFumadocsSource().files.sort((a, b) => (a.path < b.path ? -1 : 1));

export const source = loader({
	baseUrl: "/docs",
	source: { files },
	plugins: [],
});
