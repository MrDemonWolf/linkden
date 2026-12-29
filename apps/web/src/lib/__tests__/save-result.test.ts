import { describe, expect, it } from "vitest";
import {
	type SavedBlock,
	saveOutcomeText,
	saveResultText,
	settingsAudience,
	toSavedBlock,
} from "../save-result";

const direct = { mode: "direct", canPublish: false } as const;
const ready = { mode: "static", canPublish: true } as const;
const notReady = { mode: "static", canPublish: false } as const;
const unknown = { mode: undefined, canPublish: false };
const effects = [direct, ready, notReady, unknown];

const live: SavedBlock = {
	isDraft: false,
	isHidden: false,
	featureOff: null,
	missing: null,
	time: null,
	startsText: null,
	endsText: null,
};
const PUBLISH = "Changes saved. Publish to update your page.";
const CANNOT = "Changes saved. Publishing isn't ready. Open the publishing status to see why.";
const PARTS = [
	["address", "an address"],
	["media", "a media link"],
	["image", "an image"],
	["text", "some text"],
	["title", "a title"],
	["place", "a place"],
	["contact", "contact details"],
] as const;

describe("saveResultText", () => {
	const toast = (block: Partial<SavedBlock>) =>
		effects.map((effect) =>
			saveResultText({ ...effect, audience: "visitors", block: { ...live, ...block } }),
		);
	const same = (text: string) => [text, text, text, text];

	it("says the same in every mode for drafts, hidden blocks and features that are off", () => {
		expect(toast({ isDraft: true })).toEqual(same("Draft saved. Visitors can't see it yet."));
		expect(toast({ isHidden: true })).toEqual(same("Changes saved. This block is still hidden."));
		expect(toast({ featureOff: "messages" })).toEqual(same("Changes saved"));
		expect(toast({ featureOff: "contact cards" })).toEqual(same("Changes saved"));
	});

	it.each(PARTS)("names the part a draft still needs: %s", (missing, words) => {
		expect(toast({ isDraft: true, missing })).toEqual(
			same(`Draft saved. It still needs ${words}.`),
		);
	});

	it("takes the first row that matches", () => {
		expect(toast({ isDraft: true, isHidden: true, featureOff: "messages" })).toEqual(
			same("Draft saved. Visitors can't see it yet."),
		);
		expect(toast({ isHidden: true, missing: "title", time: "ended" })).toEqual(
			same("Changes saved. This block is still hidden."),
		);
		expect(toast({ featureOff: "messages", missing: "title" })).toEqual(same("Changes saved"));
	});

	it.each([{ missing: "image" }, { time: "ended" }, { time: "ahead" }] as const)(
		"does not promise visitors a block that doesn't show: %j",
		(block) => {
			expect(toast(block)).toEqual(["Changes saved", PUBLISH, CANNOT, "Changes saved"]);
		},
	);

	it("covers a block that shows and every settings audience", () => {
		const visitors = ["Changes saved. Your page is updated.", PUBLISH, CANNOT, "Changes saved"];
		expect(toast({})).toEqual(visitors);
		const settings = (audience: "visitors" | "sign-in" | "owner") =>
			effects.map((effect) => saveResultText({ ...effect, audience }));
		expect(settings("visitors")).toEqual(visitors);
		expect(settings("sign-in")).toEqual(same("Changes saved. The sign-in page is updated."));
		expect(settings("owner")).toEqual(same("Changes saved"));
	});
});

describe("saveOutcomeText", () => {
	const line = (block: Partial<SavedBlock>) =>
		effects.map((effect) => saveOutcomeText({ ...effect, block: { ...live, ...block } }));
	const same = (text: string) => [text, text, text, text];
	const AFTER = "After you save, publish to update your page.";
	const NOT_READY = "Publishing isn't ready. Open the publishing status to see why.";

	it("knows the first four rows without a mode", () => {
		expect(line({ isDraft: true, isHidden: true })).toEqual(
			same("Saves as a draft. Visitors can't see it until you add it to your page."),
		);
		expect(line({ isHidden: true, featureOff: "messages" })).toEqual(
			same("This block is hidden. Saving won't show it."),
		);
		expect(line({ featureOff: "messages", missing: "title" })).toEqual(
			same("Messages are off. Saving won't show this block."),
		);
		expect(line({ featureOff: "contact cards" })).toEqual(
			same("Contact cards are off. Saving won't show this block."),
		);
	});

	it.each(PARTS)("names the missing part: %s", (missing, words) => {
		const text = `This block needs ${words}. Your page may still show the old one until you publish again.`;
		expect(line({ missing, time: "ended" })).toEqual([
			`Visitors won't see this block until it has ${words}.`,
			text,
			text,
			null,
		]);
	});

	it("covers the schedule and everything else", () => {
		const ended =
			"The end time has passed. Your page may still show this block until you publish again.";
		expect(line({ time: "ended" })).toEqual([
			"The end time has passed. Saving won't show this block.",
			ended,
			ended,
			null,
		]);
		expect(line({ time: "ahead", startsText: "Jan 5, 9:00 AM" })).toEqual([
			"Visitors will see this block from Jan 5, 9:00 AM.",
			AFTER,
			NOT_READY,
			null,
		]);
		expect(
			line({ time: "ahead", startsText: "Jan 5, 9:00 AM", endsText: "Jan 9, 5:00 PM" }),
		).toEqual([
			"Visitors will see this block from Jan 5, 9:00 AM until Jan 9, 5:00 PM.",
			AFTER,
			NOT_READY,
			null,
		]);
		expect(line({})).toEqual(["Saving updates your page.", AFTER, NOT_READY, null]);
	});
});

describe("toSavedBlock", () => {
	const now = new Date(2027, 0, 1, 12, 0);
	const on = { messages: true, contactCards: true };
	const row = {
		type: "link",
		title: "Shop",
		url: "https://example.com",
		status: "published",
		isEnabled: true,
	};

	it("reads a finished link", () => {
		expect(toSavedBlock(row, on, now)).toEqual(live);
	});

	it("reads draft, hidden and what is missing", () => {
		expect(
			toSavedBlock({ ...row, status: "draft", isEnabled: false, url: "" }, on, now),
		).toMatchObject({ isDraft: true, isHidden: true, missing: "address" });
	});

	it("names the feature that is off, for its own block type only", () => {
		const off = { messages: false, contactCards: false };
		expect(toSavedBlock({ ...row, type: "connect" }, off, now).featureOff).toBe("messages");
		expect(toSavedBlock({ ...row, type: "vcard" }, off, now).featureOff).toBe("contact cards");
		expect(toSavedBlock(row, off, now).featureOff).toBeNull();
		expect(toSavedBlock({ ...row, type: "connect" }, on, now).featureOff).toBeNull();
	});

	it("writes a start time as the chips do, with the year only when it differs", () => {
		expect(
			toSavedBlock({ ...row, scheduledStart: new Date(2027, 0, 5, 9, 0) }, on, now),
		).toMatchObject({ time: "ahead", startsText: "Jan 5, 9:00 AM" });
		expect(
			toSavedBlock({ ...row, scheduledStart: new Date(2028, 0, 5, 9, 0) }, on, now).startsText,
		).toBe("Jan 5, 2028, 9:00 AM");
	});

	it("writes the end too, but not one before the start", () => {
		const ends = (day: number) =>
			toSavedBlock(
				{
					...row,
					scheduledStart: new Date(2027, 0, 5, 9, 0),
					scheduledEnd: new Date(2027, 0, day, 17, 0),
				},
				on,
				now,
			);
		expect(ends(9)).toMatchObject({ time: "ahead", endsText: "Jan 9, 5:00 PM" });
		expect(ends(3)).toMatchObject({ time: "ahead", endsText: null });
	});

	it("reads the end first, and ignores a half-typed time", () => {
		expect(
			toSavedBlock({ ...row, scheduledEnd: new Date(2026, 11, 31).toISOString() }, on, now),
		).toMatchObject({ time: "ended", startsText: null });
		expect(toSavedBlock({ ...row, scheduledStart: "2027-" }, on, now).time).toBeNull();
	});
});

describe("settingsAudience", () => {
	const audience = (keys: string[], values: Record<string, string> = {}) =>
		settingsAudience(
			keys.map((key) => ({ key })),
			values,
		);
	const text = { branding_pp_mode: "text", branding_tos_mode: "text" };
	const url = { branding_pp_mode: "url", branding_tos_mode: "url" };

	it("says sign-in for the terms in use", () => {
		expect(audience(["branding_tos_text"], text)).toBe("sign-in");
		expect(audience(["branding_tos_url"], url)).toBe("sign-in");
		expect(audience(["branding_tos_mode"], text)).toBe("sign-in");
	});

	it("says owner for what is not in use or never shows", () => {
		expect(audience(["branding_pp_text"], url)).toBe("owner");
		expect(audience(["branding_tos_url"], text)).toBe("owner");
		expect(audience(["branding_pp_text", "branding_tos_text"], url)).toBe("owner");
		expect(audience(["email_api_key"])).toBe("owner");
		expect(audience([])).toBe("owner");
	});

	it("says visitors for anything else on the page", () => {
		expect(audience(["branding_tos_text", "branding_logo_url"], text)).toBe("visitors");
		expect(audience(["branding_tos_text", "branding_pp_text"], text)).toBe("visitors");
		expect(audience(["branding_pp_mode"], text)).toBe("visitors");
		expect(audience(["theme_preset"])).toBe("visitors");
	});
});
