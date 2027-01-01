import { stripHtml } from "@linkden/api/utils/sanitize";
import { LINKSTACK_LIMITS } from "@linkden/validators/linkstack";
import { withoutLogin } from "@linkden/validators/primitives";
import { z } from "zod";
import { type BlockInput, toSavedBlock } from "@/lib/save-result";
import { fieldError, linkAddressError, normalizeUrl } from "@/lib/validate";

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
/** Two columns copied from a spreadsheet: between an address and its title, the tab is a mark too. */
const TAB_AFTER_FIRST = /^\S+\s*\t/;

/**
 * A title and an address on one line, or an address alone. Null for a line without one.
 * An address, then text with no mark between the two, is one address with a space in it,
 * which its row refuses: split, "https://my store.example" would open another site.
 */
function readLine(raw: string): ListedLink | null {
	const line = oneLine(raw);
	const words = line.split(" ");
	const last = words.pop() ?? "";
	if (ADDRESS.test(last)) {
		// The comma ends the line, as in a list, and is not the address's own.
		return { title: words.join(" ").replace(MARK_AT_END, ""), url: last.replace(/,$/, "") };
	}
	const [first = "", ...rest] = line.split(" ");
	if (!ADDRESS.test(first)) return null;
	// "https://…, Shop": the comma stands between the two.
	const url = first.replace(/,$/, "");
	const after = rest.join(" ");
	const title = after.replace(MARK_AT_START, "");
	const isMarked = url !== first || title !== after || TAB_AFTER_FIRST.test(raw.trim());
	return isMarked ? { title, url } : { title: "", url: line };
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
		const link = readLine(raw);
		if (!link) {
			endWaiting();
			waiting = line;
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

/** Why this can't be a block's address. The block editor's rule and words, but for a space. */
export function addressProblem(typed: string): string | undefined {
	const url = normalizeUrl(typed);
	if (!url) return "No address, so this is left out. Add one or remove the link.";
	if (/\s/.test(url)) {
		return "There is a space in this address, so this is left out. Take the space out, or move the title to its field.";
	}
	return linkAddressError(url);
}

/** One text for two spellings of an address, such as with and without the last slash of a site. */
export function sameAddressKey(typed: string): string {
	// A last comma is encoded, as `linksAsText` writes it. `URL` keeps "%2c" and "%2C" apart.
	const url = normalizeUrl(typed).replace(/(?:,|%2c)$/i, "%2C");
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

/**
 * The title, then the address on the next line. `readLinks` reads it back, a title without
 * `INVISIBLE`. In an address those and a last comma are written encoded: dropped, they would leave
 * another address.
 */
export const linksAsText = (links: ListedLink[]): string =>
	links
		.map(({ title, url: saved }) => {
			// shortcut: an address near the 2,048 limit can grow past it here and is refused when read back, upgrade when someone has such an address
			const url = saved.replace(/,$/, "%2C").replace(INVISIBLE, encodeURIComponent);
			if (!title) return url;
			// As `readLinks` will see it: with an address at its start or end it would be a link of its own.
			return readLine(title.replace(INVISIBLE, ""))
				? `${title} | ${url.replace(/\s/g, "%20")}`
				: `${title}\n${url}`;
		})
		.join("\n");

/**
 * The checked rows as text to go on from. Those without an address that `readLine` can read,
 * an empty or a mistyped one, come last: the next address alone on its line would be read
 * as theirs, or their mistyped text as the title of the next link.
 */
export const rowsAsText = (links: ListedLink[]): string => {
	const rows = links.map(({ title, url: typed }) => {
		// Typed without https://, it would be read as a title.
		const url = oneLine(normalizeUrl(typed));
		// An address with a space is refused, and stays so: where a mark would split it, the first
		// space is kept. After a comma, or before a second address, only encoding all holds it together.
		const [first, ...rest] = url.split(" ");
		const whole = [url, `${first} ${rest.join("%20")}`].find(
			(text) => readLine(text)?.url === text,
		);
		return { title, url: whole ?? url.replaceAll(" ", "%20") };
	});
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
