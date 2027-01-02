import { describe, expect, it } from "vitest";
import {
	BLOCK_FILTERS,
	blockDetail,
	blockFacts,
	blockName,
	blockStatus,
	matchesFilter,
	matchesText,
	needsText,
} from "../block-status";
import type { Block } from "../builder-constants";

const NOW = new Date(2026, 5, 15, 12);
const block = (patch: Partial<Block> = {}): Block => ({
	id: "a",
	type: "link",
	title: "Portfolio",
	url: "https://example.com/",
	icon: null,
	embedType: null,
	embedUrl: null,
	socialIcons: null,
	isEnabled: true,
	position: 0,
	status: "published",
	scheduledStart: null,
	scheduledEnd: null,
	config: "{}",
	createdAt: NOW,
	updatedAt: NOW,
	...patch,
});
const ON = { contact_form_enabled: "true", vcard_enabled: "true" };
const OFF = { contact_form_enabled: "false", vcard_enabled: "false" };
const status = (patch: Partial<Block>, settings = {}) => blockStatus(block(patch), settings, NOW);

describe("blockStatus", () => {
	it("says nothing about a block that shows", () => {
		expect(status({})).toEqual({ chip: null, states: [], needs: null });
	});

	it("shows the first of: needs, feature off, schedule, draft", () => {
		const start = new Date(2026, 6, 3, 9);
		expect(status({ url: null, status: "draft", scheduledStart: start }).chip).toEqual({
			kind: "needs",
			text: "Needs an address",
		});
		expect(status({ type: "connect", status: "draft", scheduledStart: start }, OFF).chip).toEqual({
			kind: "feature",
			text: "Messages are off",
			name: "Messages are off. Turn on in Inbox",
			href: "/admin/inbox",
		});
		const card = { type: "vcard", config: JSON.stringify({ fullName: "Sam Lee" }) };
		expect(status(card, OFF).chip).toEqual({
			kind: "feature",
			text: "Contact cards are off",
			name: "Contact cards are off. Turn on in Branding",
			href: "/admin/design/branding",
		});
		expect(status({ status: "draft", scheduledStart: start }).chip).toEqual({
			kind: "schedule",
			text: "Starts Jul 3, 9:00 AM",
		});
		expect(status({ status: "draft" }).chip).toEqual({ kind: "draft", text: "Draft" });
	});

	it("puts every state the chip leaves out on the second line", () => {
		const start = new Date(2026, 6, 3, 9);
		expect(status({ status: "draft", scheduledStart: start }).states).toEqual(["Draft"]);
		expect(status({ isEnabled: false })).toMatchObject({ chip: null, states: ["Hidden"] });
		expect(status({ status: "draft", isEnabled: false }).states).toEqual(["Hidden"]);
		expect(status({ url: null, scheduledStart: start }).states).toEqual(["Starts Jul 3, 9:00 AM"]);
		expect(
			status({ type: "connect", status: "draft", isEnabled: false, scheduledStart: start }, OFF)
				.states,
		).toEqual(["Draft", "Hidden", "Starts Jul 3, 9:00 AM"]);
	});

	it("keeps a Heading to Draft and Hidden", () => {
		const result = status({
			type: "header",
			title: null,
			status: "draft",
			isEnabled: false,
			scheduledStart: new Date(2026, 6, 3, 9),
		});
		expect(result.chip?.text).toBe("Needs a title");
		expect(result.states).toEqual(["Draft", "Hidden"]);
		expect(blockDetail(block({ type: "header" }))).toBeNull();
	});

	it("says when a block without an end started", () => {
		const scheduledStart = new Date(2026, 0, 3);
		expect(status({ scheduledStart })).toMatchObject({ chip: null, states: ["Started Jan 3"] });
		expect(status({ scheduledStart, status: "draft" })).toMatchObject({
			chip: { text: "Draft" },
			states: ["Started Jan 3"],
		});
		expect(status({ scheduledStart, type: "header" }).states).toEqual(["Started Jan 3"]);
	});

	// What `publicBlockWhere`, `isBlockFeatureEnabled` and a missing part keep off the page.
	it("gives a reason exactly when visitors can't see the block", () => {
		const from = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
		const card = JSON.stringify({ fullName: "Sam Lee" });
		const parts: Array<[isWhole: boolean, patch: Partial<Block>]> = [
			[true, { type: "link" }],
			[false, { type: "link", url: null }],
			[true, { type: "connect" }],
			[true, { type: "vcard", config: card }],
			[false, { type: "vcard" }],
			[true, { type: "header" }],
			[false, { type: "header", title: null }],
			[true, { type: "divider", title: null }],
		];
		const times: Array<[isNow: boolean, patch: Partial<Block>]> = [
			[true, {}],
			[false, { scheduledStart: from(1) }],
			[true, { scheduledEnd: from(1) }],
			[false, { scheduledEnd: from(-1) }],
			[true, { scheduledStart: from(-1) }],
			[true, { scheduledStart: NOW }],
			[true, { scheduledEnd: NOW }],
		];
		const REASON = /^(Needs |Starts |Ended |Draft$|Hidden$)|are off$/;
		for (const [isWhole, part] of parts)
			for (const [isNow, time] of times)
				for (const stage of ["published", "draft"] as const)
					for (const isEnabled of [true, false])
						for (const settings of [ON, OFF]) {
							const patch = { ...part, ...time, status: stage, isEnabled };
							const isOn = settings !== OFF || !["connect", "vcard"].includes(patch.type ?? "");
							const shows = isWhole && isNow && stage === "published" && isEnabled && isOn;
							const { chip, states } = status(patch, settings);
							expect(
								[chip?.text ?? "", ...states].some((text) => REASON.test(text)),
								JSON.stringify([patch, settings, chip, states]),
							).toBe(!shows);
						}
	});

	it("shows times in this device's zone, from the text the server sends", () => {
		const start = new Date(2026, 6, 3, 9);
		expect(status({ scheduledStart: start.toISOString() as unknown as Date }).chip?.text).toBe(
			"Starts Jul 3, 9:00 AM",
		);
	});

	it("names each missing part", () => {
		const needs = (patch: Partial<Block>) => needsText(block({ url: null, ...patch }));
		expect(needs({})).toBe("Needs an address");
		expect(needs({ type: "embed" })).toBe("Needs a media link");
		expect(needs({ type: "image" })).toBe("Needs an image");
		expect(needs({ type: "text" })).toBe("Needs text");
		expect(needs({ type: "header", title: " " })).toBe("Needs a title");
		expect(needs({ type: "location", title: null })).toBe("Needs a place");
		expect(needs({ type: "vcard" })).toBe("Needs contact details");
		expect(needs({ type: "divider" })).toBeNull();
	});
});

it("counts features as on until the settings are there", () => {
	expect(blockFacts(block({ type: "connect" }), undefined, NOW).featureOff).toBeNull();
	expect(blockFacts(block({ type: "connect" }), OFF, NOW).featureOff).toBe("messages");
});

it("names a block by its title, else by its type", () => {
	expect(blockName(block({ title: "  Shop " }))).toBe("Shop");
	expect(blockName(block({ title: " ", type: "connect" }))).toBe("Contact form");
});

it("ends the second line with the address, or the type when the title hides it", () => {
	expect(blockDetail(block())).toBe("example.com");
	expect(blockDetail(block({ url: "http://a.test/b/" }))).toBe("a.test/b/");
	expect(blockDetail(block({ url: "https://user:secret@example.com/x" }))).toBe("example.com/x");
	// One address glued to another: the login is in the path.
	for (const [url, text] of [
		["https://https://user:secret@example.com/", "https//example.com/"],
		["https://http://user:secret@example.com/x", "http//example.com/x"],
		["https://https//user:secret@example.com/x", "https//example.com/x"],
		["https://https://https://user:secret@example.com/", "https//https://example.com/"],
		// The browser can't read this one.
		["https://user:secret@bad host/x", "bad host/x"],
	]) {
		expect(blockDetail(block({ url }))).toBe(text);
	}
	// An @ that is no login stays.
	expect(blockDetail(block({ url: "https://medium.com/@ada" }))).toBe("medium.com/@ada");
	expect(blockDetail(block({ url: "https://a.test?q=a@b.c" }))).toBe("a.test?q=a@b.c");
	expect(blockDetail(block({ type: "embed", embedUrl: "https://youtu.be/x" }))).toBe("youtu.be/x");
	expect(blockDetail(block({ type: "text", url: null }))).toBe("Text");
	expect(blockDetail(block({ type: "text", url: null, title: null }))).toBeNull();
});

describe("filters", () => {
	it("has All, Drafts, Hidden and Scheduled, each with words for none left", () => {
		expect(BLOCK_FILTERS.map(({ label, empty }) => [label, empty])).toEqual([
			["All", ""],
			["Drafts", "No drafts"],
			["Hidden", "No hidden blocks"],
			["Scheduled", "No scheduled blocks"],
		]);
	});

	it("matches a block to each", () => {
		const past = new Date(2020, 0, 1);
		const matching = (patch: Partial<Block>) =>
			BLOCK_FILTERS.filter(({ id }) => matchesFilter(block(patch), id)).map(({ id }) => id);
		expect(matching({})).toEqual(["all"]);
		expect(matching({ status: "draft", isEnabled: false })).toEqual(["all", "drafts", "hidden"]);
		// One that has started, and one that has ended, still have a schedule.
		expect(matching({ scheduledStart: past })).toEqual(["all", "scheduled"]);
		expect(matching({ scheduledEnd: past })).toEqual(["all", "scheduled"]);
	});

	it("finds text in the title, the address and the type name", () => {
		expect(matchesText(block(), " PORT ")).toBe(true);
		expect(matchesText(block(), "example")).toBe(true);
		expect(matchesText(block({ type: "connect", title: null, url: null }), "contact f")).toBe(true);
		expect(matchesText(block({ embedUrl: "https://youtu.be/x" }), "youtu")).toBe(true);
		expect(matchesText(block(), "shop")).toBe(false);
		expect(matchesText(block(), "  ")).toBe(true);
	});
});
