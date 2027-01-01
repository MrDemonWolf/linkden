import { stripHtml } from "@linkden/api/utils/sanitize";
import { httpUrlSchema } from "@linkden/validators/blocks";
import { LINKSTACK_LIMITS } from "@linkden/validators/linkstack";
import { WEB_ADDRESS_TEXT, webAddressProblem, withoutLogin } from "@linkden/validators/primitives";
import { z } from "zod";
import { type BlockInput, toSavedBlock } from "@/lib/save-result";
import { fieldError, normalizeUrl } from "@/lib/validate";

/** The list of links a person pastes, copies or downloads. Nothing here asks another service. */
export interface ListedLink {
	title: string;
	/** As pasted, so it can be anything. Empty when the title had no address. */
	url: string;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// ─── Reading pasted text ────────────────────────────────────────────────────

/** One word that is meant as an address, a refused kind too, so that its row can say why. */
const ADDRESS = /^(?:[a-z][a-z\d+.-]*:\/\/|(?:javascript|vbscript|data|mailto|tel|sms):)\S+$/i;

/** "Shop - https://…", "Shop | https://…" and "Shop: https://…" hold one mark that isn't the title. */
const MARK_AT_END = /(?: [-–—|]|[:,])$/;
const MARK_AT_START = /^[-–—|] /;

interface ReadLine extends ListedLink {
	/** An address, then text with no mark between the two: also what an address with a space looks like. */
	isUnmarked?: boolean;
}

/** A title and an address on one line, or an address alone. Null for a line without one. */
function readLine(line: string): ReadLine | null {
	const words = line.split(" ");
	const last = words.pop() ?? "";
	if (ADDRESS.test(last)) return { title: words.join(" ").replace(MARK_AT_END, ""), url: last };
	const [first = "", ...rest] = line.split(" ");
	if (!ADDRESS.test(first)) return null;
	// "https://…, Shop": the comma stands between the two.
	const url = first.replace(/,$/, "");
	const after = rest.join(" ");
	const title = after.replace(MARK_AT_START, "");
	return { title, url, isUnmarked: url === first && title === after };
}

/** Copied along from a web page and seen by nobody. Not the joiners U+200C and U+200D: emoji and some scripts need them. */
const INVISIBLE = /[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;

/** As the server saves a title, so the review shows what the page will say. */
const savedTitle = (title: string) =>
	// One over the limit is refused as it is, and `stripHtml` takes seconds on long nested tags.
	title.length > LINKSTACK_LIMITS.title ? title : oneLine(stripHtml(title));

/** Both layouts: title and address on one line, or the address on the line under its title. */
export function readLinks(text: string): ListedLink[] {
	const links: ListedLink[] = [];
	/** A title whose address may be on the next line. */
	let waiting: string | null = null;
	const endWaiting = () => {
		if (waiting !== null) links.push({ title: waiting, url: "" });
		waiting = null;
	};
	for (const raw of text.replace(INVISIBLE, "").split(/[\r\n\u2028\u2029]+/)) {
		const line = oneLine(raw);
		if (!line) continue;
		const link = readLine(line);
		if (!link) {
			endWaiting();
			waiting = line;
		} else if (waiting !== null && link.isUnmarked) {
			// "Shop", then "https://my store.example": one address with a space, which its row refuses.
			links.push({ title: waiting, url: line });
			waiting = null;
		} else if (link.title || waiting === null) {
			endWaiting();
			links.push(link);
		} else {
			links.push({ title: waiting, url: link.url });
			waiting = null;
		}
	}
	endWaiting();
	return links.map(({ title, url }) => ({ title: savedTitle(title), url }));
}

const titleSchema = z.string().max(LINKSTACK_LIMITS.title);

export const titleProblem = (title: string): string | undefined =>
	fieldError(titleSchema, title) ?? undefined;

/** Why this can't be a block's address. The same rule and words as in the block editor. */
export function addressProblem(typed: string): string | undefined {
	const url = normalizeUrl(typed);
	if (!url) return "No address, so this is left out. Add one or remove the link.";
	const problem = webAddressProblem(url);
	return fieldError(httpUrlSchema, url) ?? (problem ? WEB_ADDRESS_TEXT[problem] : undefined);
}

/** One text for two spellings of an address, such as with and without the last slash of a site. */
export function sameAddressKey(typed: string): string {
	const url = normalizeUrl(typed);
	return URL.canParse(url) ? new URL(url).href : url;
}

// ─── Writing the list ───────────────────────────────────────────────────────

interface PageLink extends ListedLink {
	section: string;
	description: string;
}

function descriptionOf(config: string | null | undefined): string {
	try {
		const { description } = JSON.parse(config || "{}") as { description?: unknown };
		return typeof description === "string" ? oneLine(description) : "";
	} catch {
		return "";
	}
}

/**
 * The saved Link blocks that are on, not drafts and in their schedule at `now`, in page order, each
 * with the Heading above it. On a setup that publishes, visitors may not see the newest ones yet.
 */
export function linksOnPage(blocks: readonly BlockInput[], now: Date): PageLink[] {
	let section = "";
	return blocks.flatMap((block) => {
		const { isDraft, isHidden, missing, time } = toSavedBlock(
			block,
			{ messages: true, contactCards: true },
			now,
		);
		if (isDraft || isHidden || missing || time) return [];
		const title = oneLine(block.title ?? "");
		if (block.type === "header") section = title;
		if (block.type !== "link") return [];
		const url = withoutLogin(block.url ?? "");
		return [{ section, title, url, description: descriptionOf(block.config) }];
	});
}

/** The title, then the address on the next line. `readLinks` reads it back, without `INVISIBLE`. */
export const linksAsText = (links: ListedLink[]): string =>
	links
		.map(({ title, url }) => {
			if (!title) return url;
			// As `readLinks` will see it: with an address at its start or end it would be a link of its own.
			return readLine(oneLine(title.replace(INVISIBLE, "")))
				? `${title} | ${url}`
				: `${title}\n${url}`;
		})
		.join("\n");

/**
 * The checked rows as text to go on from. Those without an address that `readLine` can read,
 * an empty or a mistyped one, come last: the next address alone on its line would be read
 * as theirs, or their mistyped text as the title of the next link.
 */
export const rowsAsText = (links: ListedLink[]): string => {
	// Typed without https:// or with a space, it would be read as a title.
	const rows = links.map(({ title, url }) => ({
		title,
		url: normalizeUrl(url).replace(/\s+/g, "%20"),
	}));
	return [
		linksAsText(rows.filter(({ url }) => readLine(url))),
		...rows.filter(({ url }) => !readLine(url)).flatMap(({ title, url }) => [title, url]),
	]
		.filter(Boolean)
		.join("\n");
};

/** A cell that a spreadsheet would run as a formula gets OWASP's prefix. */
const cell = (text: string) =>
	`"${/^[=+\-@\t\r]/.test(text) ? "'" : ""}${text.replaceAll('"', '""')}"`;

/** The byte order mark tells Excel that the text is UTF-8. */
export const linksAsCsv = (links: PageLink[]): string =>
	`\uFEFF${[
		["position", "section", "title", "url", "description"],
		...links.map(({ section, title, url, description }, index) => [
			String(index + 1),
			section,
			title,
			url,
			description,
		]),
	]
		.map((row) => `${row.map(cell).join(",")}\r\n`)
		.join("")}`;
