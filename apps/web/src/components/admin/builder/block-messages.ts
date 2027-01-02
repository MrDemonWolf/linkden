import type { Announcements, UniqueIdentifier } from "@dnd-kit/core";
import { MAX_BLOCKS } from "@linkden/validators/blocks";
import type { SavedBlock, SaveEffect } from "@/lib/save-result";
import { blockDetail, needsText } from "./block-status";
import { type Block, blockTypeLabel } from "./builder-constants";

const PUBLISH = "Publish to update your page.";
const typeName = (block: Block) => blockTypeLabel(block.type).toLowerCase();

/** The longest address in a sentence. */
const ADDRESS_MAX = 60;
/** What an address is to each kind of block that shows one in its row. */
const BEFORE_ADDRESS: Partial<Record<string, string>> = {
	link: "to",
	image: "linked to",
	embed: "from",
};

/** `link to example.com/shop` for a block without a title, or only its type when the row shows no address. */
function untitled(block: Block): string {
	// Without a title this is the address or nothing.
	const address = blockDetail({ ...block, title: null });
	const before = BEFORE_ADDRESS[block.type];
	if (!address || !before) return typeName(block);
	const letters = [...address];
	const short =
		letters.length > ADDRESS_MAX ? `${letters.slice(0, ADDRESS_MAX - 1).join("")}…` : address;
	return `${typeName(block)} ${before} ${short}`;
}

/** Inside a sentence: `"Shop"`, or `the link to example.com/shop`. */
const inSentence = (block: Block) =>
	block.title?.trim() ? `"${block.title.trim()}"` : `the ${untitled(block)}`;

/** At the start of a spoken sentence: `Shop`, or `The link to example.com/shop`. */
const asSubject = (block: Block) => block.title?.trim() || `The ${untitled(block)}`;

/** `1 ${one}`, or the number with `many`. */
const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

const stillNeed = (n: number) =>
	count(n, "draft still needs details.", "drafts still need details.");

export const FULL_PAGE = `Your page has ${MAX_BLOCKS} blocks, which is the most it can hold. Delete one to add another.`;

/** The server refuses the block after the last one in its own words. */
export const isFullPageError = (error: unknown) =>
	/^Page is limited to \d+ blocks/.test((error as { message?: string } | null)?.message ?? "");

export const SLOW = "This is taking longer than usual. It may still finish.";

// ── Drafts ──────────────────────────────────────────────────────────────────

/** The strip above the list. The page's mode counts as direct until it is known. */
export function draftsText(drafts: number, ready: number, mode: SaveEffect["mode"]): string {
	if (ready === 0) return stillNeed(drafts);
	const lead =
		mode === "static"
			? count(
					drafts,
					"draft won't be in your next version.",
					"drafts won't be in your next version.",
				)
			: count(drafts, "draft isn't on your page yet.", "drafts aren't on your page yet.");
	const rest = drafts - ready;
	return rest === 0
		? lead
		: `${lead} ${count(rest, "still needs details.", "still need details.")}`;
}

export const addDraftsLabel = (ready: number) => `Add ${count(ready, "draft", "drafts")} to page`;

export const addDraftsError = (sent: number) =>
	`Couldn't add the ${sent === 1 ? "draft" : "drafts"}. Try again.`;

/** Nobody sees this block once it is on the page, and a publish would not change that. */
const cannotShow = (block: SavedBlock, { mode, canPublish }: SaveEffect) =>
	block.isHidden ||
	block.featureOff !== null ||
	block.time === "ended" ||
	(block.time === "ahead" && !(mode === "static" && canPublish));

/** Why visitors don't see a block whose parts are all there, in the order of the chips. */
function offText(facts: SavedBlock): string | null {
	if (facts.featureOff === "messages") return "Messages are off.";
	if (facts.featureOff) return "Contact cards are off.";
	if (facts.time === "ended") return "Its end time has passed.";
	if (facts.time === "ahead") return `It starts ${facts.startsText}.`;
	return null;
}

/** The one reason a block that was just added doesn't show. Its start promises nothing on a page that waits for a publish. */
function whyOff(facts: SavedBlock, mode: SaveEffect["mode"]): string | null {
	if (facts.isHidden) return "It's hidden.";
	return facts.time === "ahead" && !facts.featureOff && mode !== "direct" ? null : offText(facts);
}

/** The toast after drafts were added. */
export function addResultText({
	mode,
	canPublish,
	published,
	skipped,
	sent,
	added,
	candidates,
}: SaveEffect & {
	published: number;
	skipped: number;
	/** How many ids were sent. */
	sent: number;
	/** The blocks that made it, or null when that is not known. */
	added: readonly SavedBlock[] | null;
	/** The blocks that were sent. */
	candidates: readonly SavedBlock[];
}): {
	kind: "success" | "info";
	text: string;
	/** Visitors can see it now. */
	isOnPage: boolean;
} {
	if (published === 0) {
		if (skipped > 0) {
			return {
				kind: "info",
				text: `Nothing was added. ${stillNeed(skipped)}`,
				isOnPage: false,
			};
		}
		return {
			kind: "info",
			isOnPage: false,
			text:
				sent === 1
					? "Nothing was added. The draft was already added or deleted."
					: "Nothing was added. The drafts were already added or deleted.",
		};
	}
	const lead = count(published, "block added", "blocks added");
	const outcomes = (added ?? candidates).map((block) => cannotShow(block, { mode, canPublish }));
	const off = outcomes.filter(Boolean).length;
	const [only, ...others] = added ?? candidates;
	let text = lead;
	let isOnPage = false;
	if (off > 0 && off === outcomes.length) {
		const why = only && others.length === 0 ? whyOff(only, mode) : null;
		text = `${lead}. ${why ?? `${published === 1 ? "It isn't" : "They aren't"} showing now. The blocks list says why.`}`;
	} else if (!added && outcomes.some(Boolean)) {
		// Some would show and some would not, and which ones made it is not known.
	} else if (mode === "direct") {
		text = `${lead} to your page`;
		if (off > 0) {
			text += `. ${count(off, "isn't showing now.", "aren't showing now.")} The blocks list says why.`;
		}
		isOnPage = true;
	} else if (canPublish) text = `${lead}. ${PUBLISH}`;
	if (skipped > 0) text = `${text}${text.endsWith(".") ? "" : "."} ${stillNeed(skipped)}`;
	return { kind: "success", text, isOnPage };
}

// ── Adding, moving, hiding ──────────────────────────────────────────────────

export const addedText = (type: string) => `${blockTypeLabel(type)} added as a draft`;

/** Why the order can't be changed now, and what to do about it. Null when it can. */
export function orderNote(hasChip: boolean, isFinding: boolean): string | null {
	if (isFinding) {
		return hasChip
			? "Clear the search and choose All to change the order."
			: "Clear the search to change the order.";
	}
	return hasChip ? "Show all blocks to change the order." : null;
}

export const movedText = (block: Block, position: number, total: number) =>
	`${asSubject(block)} moved to position ${position} of ${total}.`;

/** Where a block stands after its move was stored and a later move failed. */
export const placeText = (block: Block, position: number, total: number) =>
	`${asSubject(block)} is at position ${position} of ${total}.`;

/** A move of a block that was deleted meanwhile, somewhere else or here. */
export const goneText = (block: Block) => `${asSubject(block)} is no longer in the list.`;

/** Why visitors still don't see a block that was just turned on, in the order of the chips. */
function stillOff(block: Block, facts: SavedBlock): string | null {
	const needs = needsText(block);
	if (needs) return `It still ${needs.charAt(0).toLowerCase()}${needs.slice(1)}.`;
	return offText(facts) ?? (facts.isDraft ? "It's still a draft." : null);
}

export function visibilityText(
	block: Block,
	isShown: boolean,
	mode: SaveEffect["mode"],
	facts: SavedBlock,
): string {
	if (isShown) {
		const rest = stillOff(block, facts);
		return `${asSubject(block)} is turned on.${rest ? ` ${rest}` : ""}`;
	}
	return mode === "direct" && block.status !== "draft"
		? `${asSubject(block)} is now hidden from your page.`
		: `${asSubject(block)} is hidden.`;
}

/**
 * What dragging says. dnd-kit would read out the ids, and it reports the row itself as the
 * first row it is over, which would replace "Picked up" at once. Build it once for a list.
 */
export function dragAnnouncements(
	nameOf: (id: UniqueIdentifier) => string,
	placeOf: (id: UniqueIdentifier) => string,
): Announcements {
	let last: UniqueIdentifier | null = null;
	return {
		onDragStart: ({ active }) => {
			last = active.id;
			return `Picked up ${nameOf(active.id)}, ${placeOf(active.id)}.`;
		},
		onDragOver: ({ active, over }) => {
			const now = over?.id ?? null;
			if (now === last) return;
			last = now;
			return now === null
				? `${nameOf(active.id)} is no longer over the list.`
				: `${nameOf(active.id)} moved to ${placeOf(now)}.`;
		},
		onDragEnd: ({ active, over }) =>
			over
				? `${nameOf(active.id)} dropped at ${placeOf(over.id)}.`
				: `${nameOf(active.id)} dropped. The order is unchanged.`,
		onDragCancel: ({ active }) =>
			`Reordering canceled. ${nameOf(active.id)} stays at ${placeOf(active.id)}.`,
	};
}

// ── Deleting ────────────────────────────────────────────────────────────────

export function deleteTitle(block: Block): string {
	const name = inSentence(block);
	return name === `the ${typeName(block)}` ? `Delete this ${typeName(block)}?` : `Delete ${name}?`;
}

export function deleteBody(block: SavedBlock, mode: SaveEffect["mode"]): string {
	const rest = "You can undo this until you leave Blocks.";
	if (block.isDraft) return `Visitors can't see this draft. ${rest}`;
	if (mode !== "direct") return `Visitors may still see it until you publish again. ${rest}`;
	if (block.isHidden || block.featureOff || block.time || block.missing) {
		return `It isn't showing on your page now. ${rest}`;
	}
	return `It comes off your page right away. ${rest}`;
}

export const restoredText = (block: Block) => `${asSubject(block)} is back in the list.`;

export const alreadyDeletedText = "This block was already deleted.";

/** Undo that failed after the page was left: nothing there can try it again. */
export const notRestoredText = (block: Block) => `Couldn't bring back ${inSentence(block)}.`;

/** Undo that failed. Every delete has its own Undo, so it names the block. */
export function restoreError(block: Block, isFull: boolean): string {
	const lead = notRestoredText(block);
	return isFull
		? `${lead} Your page has ${MAX_BLOCKS} blocks, which is the most it can hold. Delete one, then try again.`
		: `${lead} Try again.`;
}

export function deletedText(block: Block, canPublish: boolean): string {
	const lead = `Deleted ${inSentence(block)}`;
	return canPublish && block.status !== "draft" ? `${lead}. ${PUBLISH}` : lead;
}
