import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { docsCardPath } from "../../src/components/seo/metadata";
import { homeCard, siteUrl } from "../../src/lib/site";
import { createCardRenderer } from "./card";
import { readDocsPages } from "./pages";

const contentDir = fileURLToPath(new URL("../../content/docs", import.meta.url));

/** Draws one card per docs page plus the home card. Returns the site paths written. */
export async function generateCards(outDir: string): Promise<string[]> {
	const pages = await readDocsPages(contentDir);
	const cards = [
		{ file: "/og/home.png", card: homeCard },
		...pages.map((page) => ({ file: docsCardPath(page.slugs), card: page })),
	];
	const render = await createCardRenderer();
	for (const { file, card } of cards) {
		const target = path.join(outDir, file);
		await mkdir(path.dirname(target), { recursive: true });
		await writeFile(target, await render(card));
	}
	return cards.map(({ file }) => file);
}

/** Docs pages in the exported sitemap that have no card. */
export function pagesWithoutCard(sitemapXml: string, files: string[]): string[] {
	const paths = [...sitemapXml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) =>
		(url ?? "").slice(siteUrl.length),
	);
	if (!paths.some((page) => page.startsWith("/docs"))) throw new Error("The sitemap has no docs");
	return paths.filter((page) => page !== "/" && !files.includes(`/og${page}.png`));
}

/**
 * Runs after `next build`: `bun scripts/share-cards/generate.ts` writes into the export in out/.
 * With a folder argument it only draws the cards there, for a quick look.
 */
if (import.meta.main) {
	const preview = process.argv[2];
	const outDir = preview
		? path.resolve(preview)
		: fileURLToPath(new URL("../../out", import.meta.url));
	const sitemap = preview ? undefined : await readFile(path.join(outDir, "sitemap.xml"), "utf8");
	const files = await generateCards(outDir);
	const missing = sitemap ? pagesWithoutCard(sitemap, files) : [];
	if (missing.length) throw new Error(`No share card for ${missing.join(", ")}`);
	console.log(`Drew ${files.length} share cards in ${path.join(outDir, "og")}`);
}
