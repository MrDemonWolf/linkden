import { type MissingPart, missingPart } from "@linkden/validators/block-readiness";
import { PUBLIC_PAGE_SETTING_KEYS } from "@linkden/validators/public-settings";

/** After this long without an answer, a save that can be repeated without harm stops waiting. */
export const SAVE_TIMEOUT_MS = 30_000;

/** Rejects when `deadline` passes first. The late answer is ignored. */
export function before<R>(deadline: number, request: Promise<R>): Promise<R> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new DOMException("The save timed out", "TimeoutError")),
			Math.max(0, deadline - Date.now()),
		);
		request.then(resolve, reject).finally(() => clearTimeout(timer));
	});
}

/** What a save does for visitors. `useSaveEffect` returns it. */
export interface SaveEffect {
	/** Undefined while loading, or when the check failed. */
	mode: "direct" | "static" | undefined;
	canPublish: boolean;
}

/** The facts about a saved block that decide what visitors see. */
export interface SavedBlock {
	isDraft: boolean;
	isHidden: boolean;
	featureOff: "messages" | "contact cards" | null;
	missing: MissingPart | null;
	time: "ended" | "ahead" | null;
	/** "Jan 5, 9:00 AM", only when `time` is "ahead". */
	startsText: string | null;
	/** The end, in the same words, when `time` is "ahead" and the end is after the start. */
	endsText?: string | null;
}

/** A `blocks.list` row, or the same fields from the open form. */
export interface BlockInput {
	type: string;
	title?: string | null;
	url?: string | null;
	embedType?: string | null;
	embedUrl?: string | null;
	config?: string | null;
	status: string;
	isEnabled: boolean;
	scheduledStart?: string | Date | null;
	scheduledEnd?: string | Date | null;
}

const PARTS: Record<MissingPart, string> = {
	address: "an address",
	media: "a media link",
	image: "an image",
	text: "some text",
	title: "a title",
	place: "a place",
	contact: "contact details",
};

const SAVED = "Changes saved";
const CANNOT_PUBLISH = "Publishing isn't ready. Open the publishing status to see why.";

/** A schedule time as chips show it, in this device's zone. The year only when it isn't this year. */
export function formatScheduleTime(value: string | Date, now: Date = new Date()): string {
	const date = new Date(value);
	return (
		date
			.toLocaleString("en-US", {
				month: "short",
				day: "numeric",
				hour: "numeric",
				minute: "2-digit",
				...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }),
			})
			// Some browsers put a narrow no-break space before AM and PM.
			.replace(/\u202f/g, " ")
	);
}

/** Milliseconds, or null when there is no time or a half-typed one. */
function timeOf(value: string | Date | null | undefined): number | null {
	if (!value) return null;
	const ms = new Date(value).getTime();
	return Number.isNaN(ms) ? null : ms;
}

export function toSavedBlock(
	block: BlockInput,
	features: { messages: boolean; contactCards: boolean },
	now: Date = new Date(),
): SavedBlock {
	const start = timeOf(block.scheduledStart);
	const end = timeOf(block.scheduledEnd);
	let time: SavedBlock["time"] = null;
	// Same edges as the server's schedule check, which counts both ends as showing.
	if (end !== null && end < now.getTime()) time = "ended";
	else if (start !== null && start > now.getTime()) time = "ahead";

	let featureOff: SavedBlock["featureOff"] = null;
	if (block.type === "connect" && !features.messages) featureOff = "messages";
	else if (block.type === "vcard" && !features.contactCards) featureOff = "contact cards";

	return {
		isDraft: block.status === "draft",
		isHidden: !block.isEnabled,
		featureOff,
		missing: missingPart({
			type: block.type,
			title: block.title ?? null,
			url: block.url ?? null,
			embedType: block.embedType ?? null,
			embedUrl: block.embedUrl ?? null,
			config: block.config ?? null,
		}),
		time,
		startsText:
			time === "ahead" && start !== null ? formatScheduleTime(new Date(start), now) : null,
		endsText:
			time === "ahead" && start !== null && end !== null && end > start
				? formatScheduleTime(new Date(end), now)
				: null,
	};
}

/** What a save means in static mode. */
const staticResult = (canPublish: boolean) =>
	canPublish ? `${SAVED}. Publish to update your page.` : `${SAVED}. ${CANNOT_PUBLISH}`;

/** The toast after a save. */
export function saveResultText({
	mode,
	canPublish,
	audience,
	block,
}: SaveEffect & { audience: "visitors" | "sign-in" | "owner"; block?: SavedBlock }): string {
	if (block?.isDraft) {
		return block.missing
			? `Draft saved. It still needs ${PARTS[block.missing]}.`
			: "Draft saved. Visitors can't see it yet.";
	}
	if (block?.isHidden) return `${SAVED}. This block is still hidden.`;
	if (block?.featureOff) return SAVED;
	if (!block && audience === "owner") return SAVED;
	if (!block && audience === "sign-in") return `${SAVED}. The sign-in page is updated.`;
	if (mode === undefined) return SAVED;
	if (mode === "static") return staticResult(canPublish);
	return block?.missing || block?.time ? SAVED : `${SAVED}. Your page is updated.`;
}

/**
 * The line in the block editor's footer before a save. Null when it depends on a
 * publishing mode that isn't known yet.
 */
export function saveOutcomeText({
	mode,
	canPublish,
	block,
}: SaveEffect & { block: SavedBlock }): string | null {
	if (block.isDraft)
		return "Saves as a draft. Visitors can't see it until you add it to your page.";
	if (block.isHidden) return "This block is hidden. Saving won't show it.";
	if (block.featureOff === "messages") return "Messages are off. Saving won't show this block.";
	if (block.featureOff) return "Contact cards are off. Saving won't show this block.";
	if (mode === undefined) return null;
	const direct = mode === "direct";
	if (block.missing) {
		const part = PARTS[block.missing];
		return direct
			? `Visitors won't see this block until it has ${part}.`
			: `This block needs ${part}. Your page may still show the old one until you publish again.`;
	}
	if (block.time === "ended") {
		return direct
			? "The end time has passed. Saving won't show this block."
			: "The end time has passed. Your page may still show this block until you publish again.";
	}
	if (!direct) return canPublish ? "After you save, publish to update your page." : CANNOT_PUBLISH;
	return block.time === "ahead"
		? `Visitors will see this block from ${block.startsText}${block.endsText ? ` until ${block.endsText}` : ""}.`
		: "Saving updates your page.";
}

const PAGE_KEYS: ReadonlySet<string> = new Set(PUBLIC_PAGE_SETTING_KEYS);

/** Who sees a settings save. `values` is every setting of the form as it is saved now. */
export function settingsAudience(
	sent: readonly { key: string }[],
	values: Readonly<Record<string, string | undefined>>,
): "visitors" | "sign-in" | "owner" {
	// The privacy policy and the terms each keep a link and a text; only the chosen one shows.
	const unused = ["pp", "tos"].map(
		(doc) => `branding_${doc}_${values[`branding_${doc}_mode`] === "text" ? "url" : "text"}`,
	);
	const seen = sent.filter(({ key }) => PAGE_KEYS.has(key) && !unused.includes(key));
	if (seen.length === 0) return "owner";
	return seen.every(({ key }) => key.startsWith("branding_tos_")) ? "sign-in" : "visitors";
}
