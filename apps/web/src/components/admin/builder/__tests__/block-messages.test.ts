import type { DragOverEvent } from "@dnd-kit/core";
import { MAX_BLOCKS } from "@linkden/validators/blocks";
import { describe, expect, it } from "vitest";
import type { SavedBlock, SaveEffect } from "@/lib/save-result";
import {
	addDraftsError,
	addDraftsLabel,
	addedText,
	addResultText,
	deleteBody,
	deletedText,
	deleteTitle,
	draftsText,
	dragAnnouncements,
	FULL_PAGE,
	goneText,
	isFullPageError,
	movedText,
	notRestoredText,
	orderNote,
	placeText,
	restoredText,
	restoreError,
	visibilityText,
} from "../block-messages";
import type { Block } from "../builder-constants";

const facts = (patch: Partial<SavedBlock> = {}): SavedBlock => ({
	isDraft: false,
	isHidden: false,
	featureOff: null,
	missing: null,
	time: null,
	startsText: null,
	...patch,
});
const block = (patch: Partial<Block> = {}) =>
	({ id: "a", type: "link", title: "Shop", status: "published", ...patch }) as Block;

const DIRECT = { mode: "direct", canPublish: false } as const;
const STATIC = { mode: "static", canPublish: true } as const;
const BLOCKED = { mode: "static", canPublish: false } as const;
const UNKNOWN = { mode: undefined, canPublish: false } as const;

describe("drafts", () => {
	it("says how many there are and how many still need something", () => {
		expect(draftsText(1, 1, "direct")).toBe("1 draft isn't on your page yet.");
		expect(draftsText(3, 3, undefined)).toBe("3 drafts aren't on your page yet.");
		expect(draftsText(3, 2, "direct")).toBe(
			"3 drafts aren't on your page yet. 1 still needs details.",
		);
		expect(draftsText(4, 2, "static")).toBe(
			"4 drafts won't be in your next version. 2 still need details.",
		);
		expect(draftsText(1, 1, "static")).toBe("1 draft won't be in your next version.");
		expect(draftsText(1, 0, "direct")).toBe("1 draft still needs details.");
		expect(draftsText(2, 0, "static")).toBe("2 drafts still need details.");
	});

	it("uses the singular on the button and in the error", () => {
		expect([addDraftsLabel(1), addDraftsLabel(2)]).toEqual([
			"Add 1 draft to page",
			"Add 2 drafts to page",
		]);
		expect([addDraftsError(1), addDraftsError(2)]).toEqual([
			"Couldn't add the draft. Try again.",
			"Couldn't add the drafts. Try again.",
		]);
	});
});

describe("addResultText", () => {
	const result = (
		effect: SaveEffect,
		published: number,
		skipped = 0,
		added = [facts()],
		sent = published + skipped,
	) => addResultText({ ...effect, published, skipped, sent, added, candidates: added });

	it.each([
		[DIRECT, 1, 0, "1 block added to your page", true],
		[DIRECT, 2, 0, "2 blocks added to your page", true],
		[STATIC, 1, 0, "1 block added. Publish to update your page.", false],
		[STATIC, 2, 0, "2 blocks added. Publish to update your page.", false],
		[BLOCKED, 2, 0, "2 blocks added", false],
		[UNKNOWN, 1, 0, "1 block added", false],
		[DIRECT, 2, 1, "2 blocks added to your page. 1 draft still needs details.", true],
		[
			STATIC,
			1,
			2,
			"1 block added. Publish to update your page. 2 drafts still need details.",
			false,
		],
	])("%o, %i added and %i skipped", (effect, published, skipped, text, isOnPage) => {
		expect(result(effect, published, skipped)).toEqual({ kind: "success", text, isOnPage });
	});

	it("says why nothing was added", () => {
		const nothing = (sent: number, skipped: number) => result(DIRECT, 0, skipped, [], sent);
		expect(nothing(1, 1)).toEqual({
			kind: "info",
			text: "Nothing was added. 1 draft still needs details.",
			isOnPage: false,
		});
		expect(nothing(1, 0).text).toBe("Nothing was added. The draft was already added or deleted.");
		expect(nothing(2, 0).text).toBe("Nothing was added. The drafts were already added or deleted.");
	});

	it("does not promise a block that cannot show now", () => {
		const not = "The blocks list says why.";
		expect(result(DIRECT, 1, 0, [facts({ isHidden: true })])).toEqual({
			kind: "success",
			text: "1 block added. It's hidden.",
			isOnPage: false,
		});
		expect(
			result(STATIC, 2, 0, [facts({ featureOff: "messages" }), facts({ time: "ended" })]).text,
		).toBe(`2 blocks added. They aren't showing now. ${not}`);
		// Visitors do see the other one.
		expect(result(DIRECT, 2, 0, [facts({ isHidden: true }), facts()])).toEqual({
			kind: "success",
			text: `2 blocks added to your page. 1 isn't showing now. ${not}`,
			isOnPage: true,
		});
		const three = [facts({ isHidden: true }), facts({ time: "ended" }), facts()];
		expect(result(DIRECT, 3, 1, three).text).toBe(
			`3 blocks added to your page. 2 aren't showing now. ${not} 1 draft still needs details.`,
		);
		const later = [facts({ time: "ahead", startsText: "Jan 5, 9:00 AM" })];
		expect(result(DIRECT, 1, 0, later).text).toBe("1 block added. It starts Jan 5, 9:00 AM.");
		// A publish takes a later start with it.
		expect(result(STATIC, 1, 0, later).text).toBe("1 block added. Publish to update your page.");
		// Without one, the start promises nothing.
		for (const effect of [BLOCKED, UNKNOWN]) {
			expect(result(effect, 1, 0, later).text).toBe(`1 block added. It isn't showing now. ${not}`);
		}
	});

	it("claims nothing about the blocks when it isn't known which ones were added", () => {
		const unknown = (published: number, candidates: SavedBlock[], skipped = 0) =>
			addResultText({
				...DIRECT,
				published,
				skipped,
				sent: candidates.length,
				added: null,
				candidates,
			}).text;
		const hidden = facts({ isHidden: true });
		expect(unknown(1, [hidden, facts()])).toBe("1 block added");
		expect(unknown(1, [hidden, facts()], 1)).toBe("1 block added. 1 draft still needs details.");
		expect(unknown(2, [hidden, hidden])).toBe(
			"2 blocks added. They aren't showing now. The blocks list says why.",
		);
		expect(unknown(2, [facts(), facts()])).toBe("2 blocks added to your page");
	});
});

describe("delete", () => {
	const UNDO = "You can undo this until you leave Blocks.";

	it("follows what visitors see", () => {
		expect(deleteBody(facts({ isDraft: true }), "direct")).toBe(
			`Visitors can't see this draft. ${UNDO}`,
		);
		for (const mode of ["static", undefined] as const) {
			expect(deleteBody(facts(), mode)).toBe(
				`Visitors may still see it until you publish again. ${UNDO}`,
			);
		}
		for (const patch of [
			{ isHidden: true },
			{ featureOff: "messages" },
			{ time: "ended" },
			{ missing: "address" },
		] as const) {
			expect(deleteBody(facts(patch), "direct")).toBe(`It isn't showing on your page now. ${UNDO}`);
		}
		expect(deleteBody(facts(), "direct")).toBe(`It comes off your page right away. ${UNDO}`);
	});

	it('says "right away" only about a block showing on a direct page', () => {
		for (const mode of ["static", "direct", undefined] as const) {
			for (const isDraft of [true, false]) {
				const isShowing = mode === "direct" && !isDraft;
				expect(deleteBody(facts({ isDraft }), mode).includes("right away")).toBe(isShowing);
			}
		}
	});

	it("names the block, or its type", () => {
		expect(deleteTitle(block())).toBe('Delete "Shop"?');
		expect(deleteTitle(block({ title: null, type: "connect" }))).toBe("Delete this contact form?");
		expect(deletedText(block(), false)).toBe('Deleted "Shop"');
		expect(deletedText(block(), true)).toBe('Deleted "Shop". Publish to update your page.');
		expect(deletedText(block({ title: " ", status: "draft" }), true)).toBe("Deleted the link");
	});

	it("names a block without a title by the address in its row", () => {
		const link = block({ title: null, url: "https://user:secret@example.com/shop" });
		const image = block({ title: null, type: "image", url: "https://example.com/a" });
		const embed = block({
			title: null,
			type: "embed",
			url: null,
			embedUrl: "https://youtu.be/x",
		});
		expect([link, image, embed].map((b) => deletedText(b, false))).toEqual([
			"Deleted the link to example.com/shop",
			"Deleted the image linked to example.com/a",
			"Deleted the embed from youtu.be/x",
		]);
		expect(deleteTitle(link)).toBe("Delete the link to example.com/shop?");
		expect(restoreError(link, false)).toBe(
			"Couldn't bring back the link to example.com/shop. Try again.",
		);
		expect(restoredText(link)).toBe("The link to example.com/shop is back in the list.");
		expect(movedText(link, 2, 5)).toBe("The link to example.com/shop moved to position 2 of 5.");
		expect(visibilityText(link, false, "direct", facts())).toBe(
			"The link to example.com/shop is now hidden from your page.",
		);
		const text = block({ title: null, type: "text", url: null });
		expect([deletedText(text, true), deleteTitle(text), restoredText(text)]).toEqual([
			"Deleted the text. Publish to update your page.",
			"Delete this text?",
			"The text is back in the list.",
		]);
		expect(restoredText(block())).toBe("Shop is back in the list.");
		const long = block({ title: null, url: `https://example.com/${"a".repeat(80)}` });
		expect(deletedText(long, false)).toBe(`Deleted the link to example.com/${"a".repeat(47)}…`);
	});
});

it("names the block that did not come back", () => {
	expect(restoreError(block(), false)).toBe('Couldn\'t bring back "Shop". Try again.');
	expect(restoreError(block(), true)).toBe(
		`Couldn't bring back "Shop". Your page has ${MAX_BLOCKS} blocks, which is the most it can hold. Delete one, then try again.`,
	);
	expect(restoreError(block({ title: " ", type: "connect" }), false)).toBe(
		"Couldn't bring back the contact form. Try again.",
	);
	expect(notRestoredText(block())).toBe('Couldn\'t bring back "Shop".');
});

it("announces adding, moving and hiding", () => {
	const hiding = (patch: Partial<Block>, mode: "direct" | "static") =>
		visibilityText(block(patch), false, mode, facts());
	expect(addedText("connect")).toBe("Contact form added as a draft");
	expect(movedText(block(), 2, 5)).toBe("Shop moved to position 2 of 5.");
	expect(placeText(block(), 2, 5)).toBe("Shop is at position 2 of 5.");
	expect(goneText(block())).toBe("Shop is no longer in the list.");
	expect(hiding({}, "direct")).toBe("Shop is now hidden from your page.");
	expect(hiding({}, "static")).toBe("Shop is hidden.");
	expect(hiding({ status: "draft" }, "direct")).toBe("Shop is hidden.");
});

it("says how to change the order again", () => {
	expect(orderNote(false, false)).toBeNull();
	expect(orderNote(true, false)).toBe("Show all blocks to change the order.");
	expect(orderNote(false, true)).toBe("Clear the search to change the order.");
	expect(orderNote(true, true)).toBe("Clear the search and choose All to change the order.");
});

it.each([
	[{ url: null }, { isDraft: true }, " It still needs an address."],
	[{ type: "text", url: null }, {}, " It still needs text."],
	[{}, { featureOff: "messages", isDraft: true }, " Messages are off."],
	[{}, { featureOff: "contact cards" }, " Contact cards are off."],
	[{}, { time: "ended", isDraft: true }, " Its end time has passed."],
	[{}, { time: "ahead", startsText: "Jan 5, 9:00 AM" }, " It starts Jan 5, 9:00 AM."],
	[{}, { isDraft: true }, " It's still a draft."],
	[{}, {}, ""],
] as const)("says why a block that is on doesn't show: %o %o", (patch, state, rest) => {
	const shop = block({ url: "https://example.com", ...patch });
	expect(visibilityText(shop, true, "direct", facts(state))).toBe(`Shop is turned on.${rest}`);
});

it("says where a dragged row is, once for each place", () => {
	const places = ["a", "b", "c", "d"];
	const says = dragAnnouncements(
		(id) => `Block ${id}`,
		(id) => `position ${places.indexOf(String(id)) + 1} of 4`,
	);
	const at = (over: string | null) =>
		({ active: { id: "b" }, over: over && { id: over } }) as unknown as DragOverEvent;
	expect(says.onDragStart(at(null))).toBe("Picked up Block b, position 2 of 4.");
	expect(["b", "c", "c", "b", null, null].map((over) => says.onDragOver(at(over)))).toEqual([
		undefined,
		"Block b moved to position 3 of 4.",
		undefined,
		"Block b moved to position 2 of 4.",
		"Block b is no longer over the list.",
		undefined,
	]);
	expect(says.onDragEnd(at("c"))).toBe("Block b dropped at position 3 of 4.");
	// The next drag starts afresh.
	says.onDragStart(at(null));
	expect(says.onDragOver(at("b"))).toBeUndefined();
});

it("knows the server's answer for a full page", () => {
	expect(FULL_PAGE).toContain(`${MAX_BLOCKS} blocks`);
	expect(isFullPageError(new Error(`Page is limited to ${MAX_BLOCKS} blocks`))).toBe(true);
	expect(isFullPageError(new Error("offline"))).toBe(false);
	expect(isFullPageError(null)).toBe(false);
});
