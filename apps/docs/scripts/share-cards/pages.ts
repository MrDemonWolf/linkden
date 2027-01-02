import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export interface CardPage {
	slugs: string[];
	title: string;
	description: string;
	section: string;
}

function field(frontmatter: string, name: string): string {
	const value = frontmatter.match(new RegExp(`^${name}:[ \\t]*(.+)$`, "m"))?.[1]?.trim() ?? "";
	// Titles here are plain or simply quoted YAML strings. Block scalars would need a parser.
	if (/^[|>&*!{[]/.test(value)) throw new Error(`Unsupported YAML for "${name}": ${value}`);
	return value.replace(/^(["'])(.*)\1$/, "$2");
}

/** Every docs page, read from the MDX files so the generator can run without Next. */
export async function readDocsPages(contentDir: string): Promise<CardPage[]> {
	const files = (await readdir(contentDir, { recursive: true }))
		.filter((file) => file.endsWith(".mdx"))
		.sort();
	return Promise.all(
		files.map(async (file) => {
			const segments = file.replace(/\.mdx$/, "").split(path.sep);
			const isIndex = segments.at(-1) === "index";
			const slugs = isIndex ? segments.slice(0, -1) : segments;
			const text = await readFile(path.join(contentDir, file), "utf8");
			const frontmatter = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
			const title = field(frontmatter, "title");
			if (!title) throw new Error(`${file} has no title`);
			let section = "Documentation";
			// A folder's own index page carries the folder's name as its title already.
			if (!isIndex && slugs.length > 1) {
				const meta = path.join(contentDir, ...slugs.slice(0, -1), "meta.json");
				section = JSON.parse(await readFile(meta, "utf8")).title;
			}
			return { slugs, title, description: field(frontmatter, "description"), section };
		}),
	);
}
