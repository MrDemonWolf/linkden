import { blockTypeSchema, updateBlockSchema } from "@linkden/validators/blocks";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UNFINISHED_DATE } from "../../wallet/date-time-input";
import {
	applyBlockEdits,
	type BlockSaveRequest,
	type BlockValues,
	blockColumns,
	blockErrors,
	blockValues,
	changedBlockFields,
	conflictFields,
	editorBlockName,
	hasBlockEditChanges,
	moveValues,
	patchConfig,
	replacesLinks,
	switchFormType,
	tidyBlockValues,
	withTypedTimes,
} from "../block-edit-state";
import type { Block } from "../builder-constants";

const block = {
	id: "block-1",
	type: "link",
	title: "Website",
	url: "https://example.com",
	config: null,
	scheduledStart: new Date("2026-09-01T12:00:00Z"),
} as Block;

const unchanged = {
	title: "Website",
	url: "https://example.com",
	icon: null,
	embedType: null,
	embedUrl: null,
	config: "{}",
	scheduledStart: new Date("2026-09-01T12:00:00Z"),
	scheduledEnd: null,
} satisfies Partial<Block>;

describe("hasBlockEditChanges", () => {
	it("ignores editor normalization but detects a saved-field change", () => {
		expect(hasBlockEditChanges(block, unchanged)).toBe(false);

		expect(hasBlockEditChanges(block, { ...unchanged, title: "New website" })).toBe(true);
	});

	it("compares config by content, not formatting", () => {
		const text = { ...block, type: "text", config: '{"body":"Write something here."}' } as Block;
		// A structured edit that was reverted re-serializes pretty-printed.
		const pretty = JSON.stringify({ body: "Write something here." }, null, 2);
		expect(hasBlockEditChanges(text, { ...unchanged, config: pretty })).toBe(false);
		// Key order and a field that was set then cleared ("") are not edits.
		const reordered = { ...block, config: '{"a":1,"b":{"y":2,"x":1}}' } as Block;
		expect(
			hasBlockEditChanges(reordered, {
				...unchanged,
				config: '{"buttonEmoji":"","b":{"x":1,"y":2},"a":1}',
			}),
		).toBe(false);

		expect(
			hasBlockEditChanges(text, { ...unchanged, config: '{"body":"Write something else."}' }),
		).toBe(true);
		// Unparseable text still compares raw, so it reads as a change.
		expect(hasBlockEditChanges(text, { ...unchanged, config: "{" })).toBe(true);
	});

	it("compares schedules at the editor's minute precision", () => {
		const imported = { ...block, scheduledStart: new Date("2026-09-01T12:00:42Z") } as Block;
		expect(hasBlockEditChanges(imported, unchanged)).toBe(false);
		expect(
			hasBlockEditChanges(imported, {
				...unchanged,
				scheduledStart: new Date("2026-09-01T12:01:00Z"),
			}),
		).toBe(true);
	});
});

describe("changedBlockFields", () => {
	it("sends only what was edited, with the values from before", () => {
		const edited = blockColumns({ ...blockValues(block), title: "New", url: "" });
		expect(changedBlockFields(block, edited)).toEqual({
			changes: { title: "New", url: "" },
			base: { title: "Website", url: "https://example.com" },
		});
		const icon = blockColumns({ ...blockValues(block), icon: "lucide:star" });
		expect(changedBlockFields(block, icon).base).toEqual({ icon: null });
		expect(changedBlockFields(block, blockColumns(blockValues(block)))).toEqual({
			changes: {},
			base: {},
		});
	});

	/** As the page sends it, and as the server reads it. */
	const received = ({ changes, base }: BlockSaveRequest) =>
		updateBlockSchema.safeParse(JSON.parse(JSON.stringify({ id: block.id, ...changes, base })));

	it.each<[string, Partial<BlockValues>, Record<string, unknown>]>([
		["the start", { scheduledStart: "" }, { scheduledStart: null }],
		["the end", { scheduledEnd: "" }, { scheduledEnd: null }],
		[
			"both times",
			{ scheduledStart: "", scheduledEnd: "" },
			{ scheduledStart: null, scheduledEnd: null },
		],
		[
			"the end, with a new title,",
			{ scheduledEnd: "", title: "New" },
			{ scheduledEnd: null, title: "New" },
		],
	])("sends a request the server accepts when %s is cleared", (_, edits, expected) => {
		const saved = { ...block, scheduledEnd: new Date("2026-09-02T12:00:00Z") };
		const edited = blockColumns({ ...blockValues(saved), ...edits }, saved);
		const result = received(changedBlockFields(saved, edited));
		expect(result.success).toBe(true);
		expect(result.data).toMatchObject(expected);
	});

	it("sends what the server's schema takes, for every type and field", () => {
		const full: BlockValues = {
			title: "Old",
			url: "https://old.example",
			icon: "lucide:star",
			embedType: "youtube",
			embedUrl: "https://youtu.be/Ex4mpleVid0",
			config: '{"shadow":"sm"}',
			scheduledStart: "2026-09-01T10:00",
			scheduledEnd: "2026-09-02T10:00",
		};
		const changed: BlockValues = {
			title: "New",
			url: "https://new.example",
			icon: "brand:github",
			embedType: "custom",
			embedUrl: "https://youtu.be/Ex4mpleVid1",
			config: "{}",
			scheduledStart: "2026-09-01T11:00",
			scheduledEnd: "2026-09-02T11:00",
		};
		for (const type of blockTypeSchema.options) {
			const saved = { ...block, type, ...blockColumns(full) } as Block;
			for (const name of Object.keys(full) as (keyof BlockValues)[]) {
				for (const value of [changed[name], ""]) {
					const request = changedBlockFields(saved, blockColumns({ ...full, [name]: value }));
					const sent = JSON.parse(JSON.stringify(request));
					const what = `${type} ${name} "${value}"`;
					expect(Object.keys(sent.changes), what).toEqual([name]);
					expect(Object.keys(sent.base), what).toEqual([name]);
					expect(received(request).error?.issues, what).toBeUndefined();
				}
			}
		}
	});
});

describe("times", () => {
	const zone = process.env.TZ;
	beforeAll(() => {
		process.env.TZ = "America/Chicago";
	});
	afterAll(() => {
		if (zone === undefined) delete process.env.TZ;
		else process.env.TZ = zone;
	});
	const values = { ...blockValues({ ...block, scheduledStart: null }), config: "{}" };

	it("runs in the zone the cases below are about", () => {
		expect(new Date("2026-07-01T00:00").toISOString()).toBe("2026-07-01T05:00:00.000Z");
	});

	it("lets a stored time be that could not be typed now, and shows it", () => {
		const saved = { ...block, scheduledStart: new Date("0202-01-05T15:00:30Z") };
		const stored = blockValues(saved);
		expect(stored.scheduledStart).toMatch(/^0202-01-05T\d\d:\d\d$/);
		expect(blockErrors("link", stored, saved)).toEqual({});
		expect(changedBlockFields(saved, blockColumns(stored, saved)).changes).toEqual({});
	});

	it.each(["2026-03-08T02:30", "10000-01-01T11:00"])(
		"keeps %s as typed when the block under it moves, and never as another time",
		(typed) => {
			const from = { ...block, scheduledEnd: new Date("2026-06-01T12:00:00Z") };
			const edited = { ...blockValues(from), scheduledEnd: typed };
			expect(Number.isNaN(blockColumns(edited, from).scheduledEnd?.getTime())).toBe(true);
			const stored = { ...from, title: "Stored", scheduledStart: new Date("2026-01-01T12:00:00Z") };
			expect(moveValues(edited, from, stored)).toEqual({
				...blockValues(stored),
				scheduledEnd: typed,
			});
		},
	);

	it("refuses a time the clocks skip", () => {
		const skipped = "The clocks skip this time that day. Choose another time.";
		expect(blockErrors("link", { ...values, scheduledStart: "2026-03-08T02:30" })).toEqual({
			"edit-start": skipped,
		});
		expect(blockErrors("link", { ...values, scheduledEnd: "2026-03-08T02:30" })).toEqual({
			"edit-end": skipped,
		});
	});

	it("keeps the second of two equal times", () => {
		const saved = { ...block, scheduledStart: new Date("2026-11-01T07:30:00Z") };
		expect(blockValues(saved).scheduledStart).toBe("2026-11-01T01:30");
		expect(hasBlockEditChanges(saved, blockColumns(blockValues(saved), saved))).toBe(false);
		const edited = blockColumns({ ...blockValues(saved), title: "New" }, saved);
		expect(changedBlockFields(saved, edited).changes).toEqual({ title: "New" });
	});

	it("refuses a year with five digits", () => {
		expect(blockErrors("link", { ...values, scheduledEnd: "12026-01-01T00:00" })).toEqual({
			"edit-end": "Enter a year with four digits.",
		});
	});

	it("refuses an unfinished time, and never takes it for none", () => {
		const saved = { ...block, scheduledEnd: new Date("2026-10-01T12:00:00Z") };
		const edited = { ...blockValues(saved), scheduledEnd: UNFINISHED_DATE };
		expect(blockErrors("link", edited, saved)).toEqual({
			"edit-end": "Enter the whole date and time, or clear it.",
		});
		const { changes } = changedBlockFields(saved, blockColumns(edited, saved));
		expect(changes.scheduledEnd).not.toBeNull();
		// Another control can't show the parts, so the stored time comes back.
		expect(withTypedTimes({ ...edited, scheduledEnd: "" }, edited, saved).scheduledEnd).toBe(
			blockValues(saved).scheduledEnd,
		);
	});

	it("refuses an unfinished birthday on a contact card", () => {
		const config = JSON.stringify({ fullName: "Alex Kim", birthday: UNFINISHED_DATE });
		expect(blockErrors("vcard", { ...values, title: "Card", config })).toEqual({
			"vc-birthday": "Enter the whole date, or clear it.",
		});
	});

	it("asks for a year of four digits in a contact card's birthday, not for fewer letters", () => {
		const card = (birthday: string) => ({
			...values,
			title: "Card",
			config: JSON.stringify({ fullName: "Alex Kim", birthday }),
		});
		for (const birthday of ["12345-05-12", "0090-05-12"]) {
			expect(blockErrors("vcard", card(birthday))).toEqual({
				"vc-birthday": "Enter a year with four digits.",
			});
		}
		// The stored one stays as it is.
		const { config } = card("0090-05-12");
		expect(blockErrors("vcard", card("0090-05-12"), { config })).toEqual({});
	});

	it("puts the saved birthday back when the control of an unfinished one is gone", () => {
		const card = (birthday?: string) => JSON.stringify({ fullName: "Alex Kim", birthday });
		const typed = { ...values, config: card(UNFINISHED_DATE) };
		const birthday = (saved: string) =>
			JSON.parse(withTypedTimes(typed, typed, { config: saved }).config).birthday;
		expect(birthday(card("1990-05-12"))).toBe("1990-05-12");
		// None was saved: the key goes, and the card is as it was.
		expect(birthday(card())).toBeUndefined();
		expect(withTypedTimes(typed, typed, { config: card() }).config).not.toContain("birthday");
		// A whole date that was typed stays.
		const whole = { ...values, config: card("2001-02-03") };
		expect(withTypedTimes(whole, whole, { config: card("1990-05-12") }).config).toBe(whole.config);
	});

	it("refuses the last evening of 9999, which is the year 10000 in UTC", () => {
		const late = "9999-12-31T23:30";
		expect(blockErrors("link", { ...values, scheduledEnd: late })).toEqual({
			"edit-end": "Choose an earlier time.",
		});
		expect(blockErrors("link", { ...values, scheduledEnd: "9999-12-31T17:59" })).toEqual({});
		const scheduledEnd = new Date(late).toISOString();
		expect(updateBlockSchema.safeParse({ id: "a", scheduledEnd }).success).toBe(false);
	});

	it("refuses an end equal to the start", () => {
		const time = "2026-09-01T10:00";
		expect(blockErrors("link", { ...values, scheduledStart: time, scheduledEnd: time })).toEqual({
			"edit-end": "Choose an end time after the start time.",
		});
	});
});

describe("applyBlockEdits", () => {
	it("lays only the edited fields and settings over the newest block", () => {
		const saved = { ...block, config: '{"description":"a","newTab":true,"noFollow":true}' };
		const edited = blockColumns({
			...blockValues(saved),
			title: "Mine",
			config: '{"description":"mine","newTab":true}',
		});
		const newest = {
			...saved,
			title: "Theirs",
			url: "https://theirs.example",
			config: '{"description":"theirs","newTab":false,"noFollow":true,"variant":"thumbnail"}',
		};
		const merged = applyBlockEdits(saved, edited, newest);
		expect(merged.title).toBe("Mine");
		expect(merged.url).toBe("https://theirs.example");
		expect(JSON.parse(merged.config ?? "")).toEqual({
			description: "mine",
			newTab: false,
			variant: "thumbnail",
		});
	});

	it("takes a new picture with its own measures, also one that did not change", () => {
		const put = (src: string, width: number, height?: number) => ({
			...block,
			type: "image",
			config: JSON.stringify({ src, width, height }),
		});
		const [saved, newest] = [put("/a", 1, 2), put("/c", 9, 8)];
		const config = (mine: Block) => JSON.parse(applyBlockEdits(saved, mine, newest).config ?? "");
		expect(config(put("/b", 3, 2))).toEqual({ src: "/b", width: 3, height: 2 });
		expect(config(put("/b", 1))).toEqual({ src: "/b", width: 1 });
	});

	it.each<[string, string[], string[], string[], string[]]>([
		[
			"a label here, an address in another row there",
			["A a", "B b"],
			["A2 a", "B b"],
			["A a", "B b2"],
			["A2 a", "B b2"],
		],
		["both parts of one row", ["A a"], ["A2 a"], ["A a2"], ["A2 a2"]],
		["a link added in each place", ["A a"], ["A a", "M m"], ["A a", "T t"], ["A a", "T t", "M m"]],
		["the same link added in both", ["A a"], ["A a", "N n"], ["A a", "N n"], ["A a", "N n"]],
		["a row removed there", ["A a", "B b"], ["A2 a", "B b"], ["B b"], ["A2 a", "B b"]],
		["a row removed here", ["A a", "B b"], ["A a"], ["A a", "B b2"], ["A a"]],
		["a row replaced there", ["A a", "B b"], ["A2 a", "B b"], ["X x", "B b"], ["A2 a", "B b"]],
		["rows that moved up here", ["W a", "W b"], ["W b", "W c"], ["X a", "W b"], ["W b", "W c"]],
		["blank labels that moved up", [" a", " b"], [" b2", " c"], ["Shop a", " b"], [" b2", " c"]],
		["one label twice, moved up", ["W a", "W b"], ["W b2", "W c"], ["X a", "W b"], ["W b2", "W c"]],
		["blank labels that moved up there", [" a", " b"], ["X a", " b"], [" b2", " c"], ["X a", " b"]],
		[
			"a row that moved up under the first one's label",
			["A a", "B b"],
			["A b", "B c"],
			["A2 a", "B b"],
			["A b", "B c"],
		],
		["blank labels in their places", [" a", " b"], ["X a", " b"], [" a", "Y b"], ["X a", "Y b"]],
		[
			"the label of another row given here, a link added there",
			["Work a", "Shop b"],
			["Shop a", "Shop b"],
			["Work a", "Shop b", "C c"],
			["Shop a", "Shop b", "C c"],
		],
		[
			"the label of another row given there, a link added here",
			["Work a", "Shop b"],
			["Work a", "Shop b", "C c"],
			["Shop a", "Shop b"],
			["Shop a", "Shop b", "C c"],
		],
		[
			"labels that changed places",
			["Work a", "Shop b"],
			["Shop a", "Work b"],
			["Work a", "Shop b", "C c"],
			["Shop a", "Work b", "C c"],
		],
		[
			"one address twice, which proves no row",
			["W a", "S a"],
			["S a", "S a"],
			["W a", "S a", "C c"],
			["S a", "S a"],
		],
	])("merges contact card links row by row: %s", (_, was, mine, theirs, expected) => {
		const card = (rows: string[]) => ({
			...block,
			type: "vcard",
			config: JSON.stringify({
				urls: rows.map((entry) => {
					const [label, host] = entry.split(" ");
					return { label, url: `https://${host}.example` };
				}),
			}),
		});
		const merged = applyBlockEdits(card(was), card(mine), card(theirs));
		expect(JSON.parse(merged.config ?? "")).toEqual(JSON.parse(card(expected).config));
	});

	it("keeps the layout of the text in Advanced when nothing changed there", () => {
		const text = '{ "description":"mine" }';
		expect(applyBlockEdits(block, { ...block, config: text }, block).config).toBe(text);
	});
});

describe("replacesLinks", () => {
	const card = (hosts: string[], label = "") =>
		({
			...block,
			type: "vcard",
			config: JSON.stringify({
				urls: hosts.map((host) => ({ label: label || host, url: `https://${host}.example` })),
			}),
		}) as Block;
	const many = (count: number) => Array.from({ length: count }, (_, i) => `l${i}`);

	it.each([
		["a link removed there", card(["a", "b"]), card(["a", "b"], "Mine"), card(["a"]), true],
		["a link removed here", card(["a", "b"]), card(["a"]), card(["a", "b", "c"]), true],
		// 19 links and one more on each side are 21.
		[
			"more than 20 together",
			card(many(19)),
			card([...many(19), "m"]),
			card([...many(19), "t"]),
			true,
		],
		["a link added in both places", card(["a"]), card(["a", "m"]), card(["a", "t"]), false],
		["links changed only here", card(["a", "b"]), card(["a"]), card(["a", "b"]), false],
		["links changed only there", card(["a", "b"]), card(["a", "b"]), card(["a"]), false],
		["the same change in both places", card(["a", "b"]), card(["a"]), card(["a"]), false],
	])("%s", (_name, saved, mine, theirs, expected) => {
		expect(replacesLinks(saved, mine, theirs)).toBe(expected);
	});
});

describe("conflictFields", () => {
	it("names the fields changed in both places", () => {
		const saved = { ...block, config: '{"description":"a","noFollow":false,"shadow":"sm"}' };
		const edited = {
			...saved,
			title: "Mine",
			url: "https://mine.example",
			config: '{"description":"mine","noFollow":true,"shadow":"md","emoji":"x"}',
		};
		const newest = {
			...saved,
			title: "Theirs",
			icon: "lucide:star",
			config: '{"description":"theirs","noFollow":false,"shadow":"lg","emoji":"y"}',
		};
		expect(conflictFields(saved, edited, newest)).toEqual(["Title", "Description", "Advanced"]);
		expect(conflictFields(saved, edited, saved)).toEqual([]);
	});
});

describe("editorBlockName", () => {
	it("is the title, or the full name of a contact card without one", () => {
		const card = { type: "vcard", title: " ", config: '{"fullName":"Alex Kim"}' };
		expect(editorBlockName({ ...card, title: " Card " })).toBe("Card");
		expect(editorBlockName(card)).toBe("Alex Kim");
		expect(editorBlockName({ ...card, config: "{" })).toBe("");
		expect(editorBlockName({ ...card, type: "link" })).toBe("");
	});
});

describe("patchConfig", () => {
	it.each([
		["location", "linkType", "custom", "none", "customLinkUrl", "nope", "https://a.example"],
		["connect", "displayMode", "modal", "inline", "customBgColor", "blue", "#112233"],
	])("takes a wrong value of a %s block out with its field and puts it back", (...row) => {
		const [type, choice, shown, hidden, key, wrong, good] = row;
		const parked = {};
		const away = patchConfig(type, { [choice]: shown, [key]: wrong }, { [choice]: hidden }, parked);
		expect(away).toEqual({ [choice]: hidden });
		expect(patchConfig(type, away, { [choice]: shown }, parked)).toEqual({
			[choice]: shown,
			[key]: wrong,
		});
		expect(
			patchConfig(type, { [choice]: shown, [key]: good }, { [choice]: hidden }, parked),
		).toEqual({ [choice]: hidden, [key]: good });
	});
});

describe("tidyBlockValues", () => {
	it("adds https:// to every address and writes colors in full", () => {
		const tidied = tidyBlockValues({
			...blockValues(block),
			url: " example.com ",
			embedUrl: "youtu.be/abc",
			config: JSON.stringify({
				photo: "example.com/me.jpg",
				customLinkUrl: "not an address",
				customBgColor: "0fa",
				customTextColor: "blue",
				urls: [{ label: "Shop", url: "shop.example" }, { label: "Blank" }],
			}),
		});
		expect(tidied.url).toBe("https://example.com");
		expect(tidied.embedUrl).toBe("https://youtu.be/abc");
		expect(JSON.parse(tidied.config)).toEqual({
			photo: "https://example.com/me.jpg",
			customLinkUrl: "not an address",
			customBgColor: "#00FFAA",
			customTextColor: "blue",
			urls: [{ label: "Shop", url: "https://shop.example" }, { label: "Blank" }],
		});
	});

	it("keeps list entries that are no link", () => {
		const config = JSON.stringify({ urls: ["oops", { label: "A", url: "a.example" }] });
		expect(JSON.parse(tidyBlockValues({ ...blockValues(block), config }).config).urls).toEqual([
			"oops",
			{ label: "A", url: "https://a.example" },
		]);
	});

	it("leaves the text of Advanced alone when nothing needs a change", () => {
		const values = { ...blockValues(block), config: '{ "newTab":true }' };
		expect(tidyBlockValues(values)).toEqual(values);
		expect(tidyBlockValues({ ...values, config: "{" }).config).toBe("{");
	});
});

describe("blockErrors", () => {
	const values = { ...blockValues(block), title: "", url: "", config: "{}" };

	it("finds nothing wrong with blank fields", () => {
		for (const type of ["link", "header", "image", "embed", "divider", "connect", "vcard"]) {
			expect(blockErrors(type, values)).toEqual({});
		}
		expect(blockErrors("text", { ...values, config: '{"body":""}' })).toEqual({});
	});

	it("names the block for an email address or a phone number", () => {
		const answer = (url: string) => blockErrors("link", { ...values, url })["edit-url"];
		for (const url of ["ada@example.com", "mailto:ada@example.com"]) {
			expect(answer(url)).toBe(
				"A link can't open an email address. Add a Contact form or a Contact card instead.",
			);
		}
		// Four parts like an IP address, but a part of one does not start with 0.
		for (const url of [
			"tel:+15551234567",
			"+1 (555) 123-4567",
			"503.555.0142",
			"01.23.45.67.89",
			"079.555.01.23",
			"079.123.45.67",
		]) {
			expect(answer(url)).toBe("A link can't call a number. Add a Contact card instead.");
		}
		// A mistyped IP address is no phone number.
		for (const url of [
			"exmaple",
			"12345",
			"192.168.100.100",
			"255.255.255.0",
			"256.10.0.1",
			"10.0.0.256",
			"999.999.999.999",
			"https://",
		]) {
			expect(answer(url)).toBe("Enter a web address, like https://example.com");
		}
		expect(answer("https://user@example.com")).toBe("Take out the part before the @ in this link.");
	});

	it("asks for the service of a new embed address", () => {
		const embedUrl = "https://youtube.com/watch?v=dQw4w9WgXcQ";
		const chosen = { "edit-embed-type": "Choose a service for this link." };
		expect(blockErrors("embed", { ...values, embedUrl })).toEqual(chosen);
		expect(blockErrors("embed", { ...values, embedUrl, embedType: "youtube" })).toEqual({});
		// Taken away from a stored block it is asked for again.
		const youtube = { embedType: "youtube", embedUrl } as Partial<Block>;
		expect(blockErrors("embed", { ...values, embedUrl }, youtube)).toEqual(chosen);
		// One that was stored without a service is on the page as it is, and stays.
		const stored = { embedType: null, embedUrl } as Partial<Block>;
		expect(blockErrors("embed", { ...values, title: "New", embedUrl }, stored)).toEqual({});
	});

	it("names each control in form order", () => {
		expect(
			Object.keys(
				blockErrors("link", {
					...values,
					title: "x".repeat(201),
					url: "nope",
					config: JSON.stringify({ customBgColor: "blue", description: "x".repeat(201) }),
					scheduledStart: "2026-01-02T10:00",
					scheduledEnd: "2026-01-01T10:00",
				}),
			),
		).toEqual(["edit-title", "edit-url", "edit-description", "edit-custom-bg", "edit-end"]);
		expect(
			Object.keys(
				blockErrors("vcard", {
					...values,
					title: "x".repeat(201),
					config: JSON.stringify({ urls: [{ label: "", url: "nope" }], email: "nope" }),
				}),
			),
		).toEqual(["vc-email", "vc-url-0-url", "edit-title"]);
	});

	it("puts a wrong setting without a field at Advanced", () => {
		expect(blockErrors("link", { ...values, config: "{" })).toEqual({
			"edit-config": "This isn't valid JSON. Fix it or clear it, then save.",
		});
		expect(blockErrors("link", { ...values, config: "[]" })["edit-config"]).toMatch(
			/^This needs to be a JSON object/,
		);
		expect(blockErrors("link", { ...values, config: '{"shadow":"huge"}' })["edit-config"]).toBe(
			"shadow: Check this value.",
		);
		// Its fields are not shown with "Form on the page".
		const inline = { displayMode: "inline", customBgColor: "blue" };
		expect(blockErrors("connect", { ...values, config: JSON.stringify(inline) })).toEqual({
			"edit-config": expect.stringMatching(/^customBgColor: /),
		});
		// A list entry that is no link has no row.
		const urls = ["oops", { label: "", url: "nope" }];
		expect(blockErrors("vcard", { ...values, config: JSON.stringify({ urls }) })).toEqual({
			"vc-url-1-url": "Enter a web address, like https://example.com",
			"edit-config": expect.stringMatching(/^urls\.0: /),
		});
	});

	it("holds the settings to the length the server takes", () => {
		const config = `{}${" ".repeat(49_998)}`;
		expect(blockErrors("link", { ...values, config })).toEqual({});
		expect(blockErrors("link", { ...values, config: `${config} ` })).toEqual({
			"edit-config": "Shorten this to 50,000 characters or fewer.",
		});
	});

	describe("an address with a sign-in name", () => {
		const login = "https://user:secret@example.com/x";
		const sentence = "Take out the part before the @ in this link.";
		const card = (url: string, label = "") => ({ urls: [{ label, url }] });
		const cases: [string, string, (url: string) => Partial<BlockValues>][] = [
			["link", "edit-url", (url) => ({ url })],
			["image", "edit-url", (url) => ({ url })],
			["embed", "edit-embed-url", (embedUrl) => ({ embedType: "custom", embedUrl })],
			[
				"location",
				"edit-custom-link",
				(url) => ({ config: JSON.stringify({ linkType: "custom", customLinkUrl: url }) }),
			],
			["vcard", "vc-url-0-url", (url) => ({ config: JSON.stringify(card(url)) })],
			["vcard", "vc-photo", (photo) => ({ config: JSON.stringify({ photo }) })],
			["image", "edit-src", (src) => ({ config: JSON.stringify({ src }) })],
			[
				"link",
				"edit-thumbnail",
				(thumbnail) => ({ config: JSON.stringify({ variant: "thumbnail", thumbnail }) }),
			],
		];

		it("is refused in Advanced when a thumbnail has no field, and an uploaded image is fine", () => {
			const put = (config: object) => ({ ...values, config: JSON.stringify(config) });
			expect(blockErrors("link", put({ thumbnail: login }))).toEqual({
				"edit-config": `thumbnail: ${sentence}`,
			});
			const path = "/api/images/block_image/1.png";
			expect(blockErrors("image", put({ src: path }))).toEqual({});
			expect(blockErrors("link", put({ variant: "featured", thumbnail: path }))).toEqual({});
		});

		it.each(cases)("is refused in a %s block when new, and let be when saved", (type, id, put) => {
			const saved = { type, ...put(login) } as Partial<Block>;
			expect(blockErrors(type, { ...values, ...put(login) })).toEqual({ [id]: sentence });
			expect(blockErrors(type, { ...values, ...put("https://@example.com") }, saved)).toEqual({
				[id]: sentence,
			});
			expect(blockErrors(type, { ...values, ...put("https://example.com/a b") }, saved)).toEqual({
				[id]: "Enter a web address, like https://example.com",
			});
			expect(blockErrors(type, { ...values, title: "New", ...put(login) }, saved)).toEqual({});
		});

		it("is let be only in the field that has it saved", () => {
			const all = {
				url: login,
				embedType: "custom",
				embedUrl: login,
				config: JSON.stringify({
					linkType: "custom",
					customLinkUrl: login,
					photo: login,
					src: login,
					variant: "thumbnail",
					thumbnail: login,
					...card(login),
				}),
			};
			for (const [type, id, put] of cases) {
				const own = put("https://example.com");
				const settings = { ...JSON.parse(all.config), ...JSON.parse(own.config ?? "{}") };
				const saved = { ...all, ...own, type, config: JSON.stringify(settings) } as Partial<Block>;
				const edits = put(login);
				const next = JSON.stringify({ ...settings, ...JSON.parse(edits.config ?? "{}") });
				const now = { ...values, ...saved, ...edits, config: next } as BlockValues;
				expect(blockErrors(type, now, saved), `${type} ${id}`).toEqual({ [id]: sentence });
			}
		});

		it("holds a saved embed address to the rule again with another service", () => {
			const saved = { embedType: "custom", embedUrl: login } as Partial<Block>;
			const edits = { ...values, embedType: "youtube", embedUrl: login };
			expect(blockErrors("embed", edits, saved)).toEqual({ "edit-embed-url": sentence });
		});

		it("lets the other parts of a contact card change", () => {
			const saved = { config: JSON.stringify(card(login)) } as Partial<Block>;
			const config = JSON.stringify({ ...card(login, "Shop"), fullName: "Alex Kim" });
			expect(blockErrors("vcard", { ...values, config }, saved)).toEqual({});
		});

		it("goes out of the settings with its field only when it is new", () => {
			const away = { linkType: "none" };
			const config = { linkType: "custom", customLinkUrl: login };
			const saved = { config: JSON.stringify(config) } as Partial<Block>;
			expect(patchConfig("location", config, away, {})).toEqual(away);
			expect(patchConfig("location", config, away, {}, saved)).toEqual({ ...config, ...away });
		});
	});

	it.each(["javascript:alert(1)", "data:text/html,x", "https://a b.example"])(
		"refuses %s in every address field",
		(address) => {
			const cases: [string, string, Partial<BlockValues>][] = [
				["link", "edit-url", { url: address }],
				["image", "edit-url", { url: address }],
				["embed", "edit-embed-url", { embedType: "custom", embedUrl: address }],
			];
			for (const [type, id, edits] of cases) {
				const wrong = { ...values, ...edits };
				expect(blockErrors(type, wrong)).toHaveProperty([id]);
				expect(updateBlockSchema.safeParse({ id: "a", type, ...edits }).success).toBe(false);
			}
			const settings: [string, string, Record<string, unknown>][] = [
				["vcard", "vc-photo", { photo: address }],
				["vcard", "vc-url-0-url", { urls: [{ label: "", url: address }] }],
				["location", "edit-custom-link", { linkType: "custom", customLinkUrl: address }],
				["image", "edit-src", { src: address }],
				["link", "edit-thumbnail", { variant: "thumbnail", thumbnail: address }],
			];
			for (const [type, id, patch] of settings) {
				const config = JSON.stringify(patch);
				expect(blockErrors(type, { ...values, config })).toHaveProperty([id]);
				expect(updateBlockSchema.safeParse({ id: "a", type, config }).success).toBe(false);
			}
		},
	);
});

describe("switchFormType", () => {
	it("replaces what is empty or still the old type's start", () => {
		expect(
			switchFormType(
				{ preset: "contact", buttonText: "Contact me", successMessage: "" },
				"connect",
			),
		).toEqual({
			preset: "connect",
			buttonText: "Connect with me",
			successMessage: "Thanks for connecting.",
			showWhereMet: true,
		});
		expect(switchFormType({ buttonText: "Contact Me" }, "rsvp")).toMatchObject({
			buttonText: "RSVP",
			successMessage: "Thanks. Your RSVP was sent.",
			showWhereMet: false,
		});
	});

	it("keeps what the owner chose", () => {
		expect(
			switchFormType(
				{ preset: "contact", buttonText: "Write to us", successMessage: "Bye", showWhereMet: true },
				"feedback",
			),
		).toEqual({ preset: "feedback" });
	});

	it.each(["constructor", "toString", "__proto__"])("repairs the unknown type %s", (preset) => {
		expect(switchFormType({ preset, buttonText: "Join" }, "feedback")).toEqual({
			preset: "feedback",
			successMessage: "Thanks for your feedback.",
			showWhereMet: false,
		});
	});

	it("compares each text only with its own old start", () => {
		const kept = { buttonText: "Thanks for reaching out!", successMessage: "Contact Me" };
		expect(switchFormType({ preset: "contact", ...kept }, "rsvp")).toEqual({
			preset: "rsvp",
			showWhereMet: false,
		});
		const old = { buttonText: "Contact Me", successMessage: "Thanks for reaching out!" };
		expect(switchFormType({ preset: "contact", ...old }, "rsvp")).toMatchObject({
			buttonText: "RSVP",
			successMessage: "Thanks. Your RSVP was sent.",
		});
	});
});
