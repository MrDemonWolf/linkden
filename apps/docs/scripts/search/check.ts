import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { create } from "@orama/orama";
import { oramaStaticClient } from "fumadocs-core/search/client/orama-static";
import { rankResults, searchTerms } from "../../src/lib/search-rank";

/** The page a reader should get first for each of these words. */
export const FIRST_RESULTS = [
	["wallet", "/docs/guide/apple-wallet"],
	["domain", "/docs/self-hosting/custom-domain"],
	["backup", "/docs/guide/export-import"],
	["password", "/docs/guide/security"],
	["2FA", "/docs/guide/security"],
	["import links", "/docs/guide/export-import"],
	["emails not sending", "/docs/self-hosting/troubleshooting"],
	["why are my emails not sending?", "/docs/self-hosting/troubleshooting"],
	["upgrade", "/docs/self-hosting/cloudflare"],
	["logo", "/docs/guide/appearance"],
	["favicon", "/docs/guide/appearance"],
	["avatar", "/docs/guide/appearance"],
	["price", "/docs/reference/faq"],
	["locked out", "/docs/guide/security"],
	["lost my phone", "/docs/guide/security"],
	["schedule", "/docs/guide/blocks"],
	["schedule a link", "/docs/guide/blocks"],
	["gdpr", "/docs/guide/connections"],
	["windows", "/docs/getting-started/installation"],
	["brevo", "/docs/guide/contact-form"],
	["cloudflare email", "/docs/guide/contact-form"],
	["test email", "/docs/guide/contact-form"],
	["cloudflare limits", "/docs/self-hosting/cloudflare"],
	["deploy to cloudflare", "/docs/self-hosting/deploy"],
	["local development", "/docs/getting-started/configuration"],
	["nightly backup", "/docs/guide/export-import"],
	["installation", "/docs/getting-started/installation"],
] as const;

/** Bytes the first search may download, compressed as GitHub Pages does. */
export const SIZE_LIMIT = 300_000;

/** Searches an exported index with the code the dialog uses: same client, same ranking. */
export function searchIn(index: string) {
	const client = oramaStaticClient({
		from: `data:application/json;base64,${Buffer.from(index).toString("base64")}`,
		initOrama: () => create({ schema: { _: "string" }, language: "english" }),
	});
	return async (query: string) => {
		const terms = searchTerms(query);
		return rankResults(await client.search(terms), terms);
	};
}

/** What is wrong with an exported index. Empty when it is fine. */
export async function searchProblems(index: string): Promise<string[]> {
	const problems: string[] = [];
	const size = gzipSync(index).length;
	if (size > SIZE_LIMIT) problems.push(`The index is ${size} bytes with gzip, over ${SIZE_LIMIT}`);
	const search = searchIn(index);
	for (const [query, expected] of FIRST_RESULTS) {
		const first = (await search(query))[0]?.url;
		if (first !== expected) problems.push(`"${query}" finds ${first} first, not ${expected}`);
	}
	return problems;
}

/** Runs after `next build` and stops the build when the exported index got worse. */
if (import.meta.main) {
	const file = fileURLToPath(new URL("../../out/api/search", import.meta.url));
	const problems = await searchProblems(await readFile(file, "utf8"));
	if (problems.length) throw new Error(problems.join("\n"));
	console.log("Checked the search index");
}
