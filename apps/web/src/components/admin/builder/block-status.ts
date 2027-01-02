import { type MissingPart, missingPart } from "@linkden/validators/block-readiness";
import { withoutLogin } from "@linkden/validators/primitives";
import { isBlockFeatureEnabled } from "@linkden/validators/publication";
import type { SavedBlock } from "@/lib/save-result";
import { toSavedBlock } from "@/lib/save-result";
import { scheduleChipText, scheduleState, scheduleSummary } from "./block-schedule";
import { type Block, blockTypeLabel } from "./builder-constants";

const NEEDS: Record<MissingPart, string> = {
	address: "Needs an address",
	media: "Needs a media link",
	image: "Needs an image",
	text: "Needs text",
	title: "Needs a title",
	place: "Needs a place",
	contact: "Needs contact details",
};

/** Where a feature that is off gets turned on. */
const FEATURES = {
	messages: { off: "Messages are off", place: "Inbox", href: "/admin/inbox" },
	"contact cards": {
		off: "Contact cards are off",
		place: "Branding",
		href: "/admin/design/branding",
	},
} as const;

export type Settings = Readonly<Record<string, string | undefined>>;

/** The facts about a listed block. Without settings yet, every feature counts as on. */
export function blockFacts(block: Block, settings: Settings | undefined, now?: Date): SavedBlock {
	const isOn = (type: string) => !settings || isBlockFeatureEnabled(type, settings);
	return toSavedBlock(block, { messages: isOn("connect"), contactCards: isOn("vcard") }, now);
}

/** "Portfolio", or the type name for a block without a title. */
export const blockName = (block: Block): string =>
	block.title?.trim() || blockTypeLabel(block.type);

/** What the block still needs, as the chip says it. Null when it can go on the page. */
export function needsText(block: Block): string | null {
	const part = missingPart(block);
	return part && NEEDS[part];
}

export type BlockChip =
	| { kind: "needs" | "schedule" | "draft"; text: string }
	/** A link to the switch. Its name says what is off. */
	| {
			kind: "feature";
			text: string;
			name: string;
			href: "/admin/inbox" | "/admin/design/branding";
	  };

export interface BlockStatus {
	/** The one chip: the first of these that is true. */
	chip: BlockChip | null;
	/** Everything the chip leaves out, for the start of the second line. */
	states: string[];
	/** The same as `needsText`. */
	needs: string | null;
}

/** What a row says about its block. Dates are in this device's time zone. */
export function blockStatus(
	block: Block,
	settings: Settings | undefined,
	now: Date = new Date(),
): BlockStatus {
	const facts = blockFacts(block, settings, now);
	const needs = needsText(block);
	const feature = facts.featureOff && FEATURES[facts.featureOff];
	const schedule = scheduleChipText(block, now);

	let chip: BlockChip | null = null;
	if (needs) chip = { kind: "needs", text: needs };
	else if (feature) {
		chip = {
			kind: "feature",
			text: feature.off,
			name: `${feature.off}. Turn on in ${feature.place}`,
			href: feature.href,
		};
	} else if (schedule) chip = { kind: "schedule", text: schedule };
	else if (facts.isDraft) chip = { kind: "draft", text: "Draft" };

	const states: string[] = [];
	if (facts.isDraft && chip?.kind !== "draft") states.push("Draft");
	if (facts.isHidden) states.push("Hidden");
	// A Heading has no second line, so it leaves these out.
	if (block.type !== "header") {
		if (feature && chip?.kind !== "feature") states.push(feature.off);
		if (schedule && chip?.kind !== "schedule") states.push(schedule);
	}
	// No chip says it, because the block shows. It is why the row is under Scheduled.
	const started = scheduleState(block, now) === "open" && scheduleSummary(block, now);
	if (started) states.push(started);
	return { chip, states, needs };
}

/** `example.com/x`, and never a sign-in name or password: a screen can be shared. */
const shortAddress = (url: string) =>
	withoutLogin(url)
		.replace(/^https?:\/\//i, "")
		// Left over when the browser can't read the address.
		.replace(/^[^/?#]*@/, "")
		.replace(/^([^/]+)\/$/, "$1");

/** The end of the second line: the address, or the type name when there is none and the title hides it. */
export function blockDetail(block: Block): string | null {
	if (block.type === "header") return null;
	const address = block.type === "embed" ? block.embedUrl : block.url;
	if (address) return shortAddress(address);
	return block.title?.trim() ? blockTypeLabel(block.type) : null;
}

// ── Filters ─────────────────────────────────────────────────────────────────

export type BlockFilter = "all" | "drafts" | "hidden" | "scheduled";

/** In the order of the chips. `empty` shows when the last such block is gone. */
export const BLOCK_FILTERS: ReadonlyArray<{ id: BlockFilter; label: string; empty: string }> = [
	{ id: "all", label: "All", empty: "" },
	{ id: "drafts", label: "Drafts", empty: "No drafts" },
	{ id: "hidden", label: "Hidden", empty: "No hidden blocks" },
	{ id: "scheduled", label: "Scheduled", empty: "No scheduled blocks" },
];

export function matchesFilter(block: Block, filter: BlockFilter): boolean {
	if (filter === "drafts") return block.status === "draft";
	if (filter === "hidden") return !block.isEnabled;
	// Any start or end, one that has passed included.
	if (filter === "scheduled") return scheduleState(block) !== null;
	return true;
}

/** Title, address and type name, whatever the case. */
export function matchesText(block: Block, text: string): boolean {
	const wanted = text.trim().toLowerCase();
	return (
		!wanted ||
		[block.title, block.url, block.embedUrl, blockTypeLabel(block.type)].some((value) =>
			value?.toLowerCase().includes(wanted),
		)
	);
}
