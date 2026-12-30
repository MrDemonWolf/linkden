import { describe, expect, it, vi } from "vitest";

vi.mock("@/utils/trpc", () => ({ trpc: {} }));

import { acceptHint } from "../accept-messages";

const DIRECT = { mode: "direct", canPublish: false } as const;
const STATIC = { mode: "static", canPublish: true } as const;
const STUCK = { mode: "static", canPublish: false } as const;
const UNKNOWN = { mode: undefined, canPublish: false };
const OFF = "Visitors can't write to you. Messages you already have stay here.";
const OFF_PAGE =
	"Your page doesn't show the contact form while this is off. Messages you already have stay here.";
const LIMIT = "Messages are on, but your page reached its daily limit.";
const WHEN = "Visitors can write to you when a contact form is on your page.";

describe("the line under Accept messages", () => {
	it.each([
		[true, "live", DIRECT, "Visitors can write to you. Takes effect right away."],
		[true, "live", STATIC, `${WHEN} Your page shows the change after you publish.`],
		[true, "live", STUCK, `${WHEN} Publishing isn't ready. Open the publishing status to see why.`],
		[true, "live", UNKNOWN, WHEN],
		[true, undefined, DIRECT, `${WHEN} Takes effect right away.`],
		[true, "none", DIRECT, "Add a contact form so people can write to you."],
		[
			true,
			"hidden",
			STATIC,
			"Your contact form is hidden. Show it on your page so people can write to you.",
		],
		[false, "live", DIRECT, `${OFF_PAGE} Takes effect right away.`],
		[false, "live", STATIC, `${OFF} Your page shows the change after you publish.`],
		[false, "none", DIRECT, `${OFF} Takes effect right away.`],
		[false, "none", STATIC, `${OFF} Your page shows the change after you publish.`],
		[false, "hidden", UNKNOWN, OFF],
	] as const)("on: %s, form: %s, %o", (isOn, form, effect, text) => {
		expect(acceptHint(isOn, form, effect)).toBe(text);
	});

	it.each([
		[true, "live", DIRECT, LIMIT],
		[true, undefined, DIRECT, LIMIT],
		[true, "live", STATIC, `${LIMIT} Your page shows the change after you publish.`],
		[
			true,
			"hidden",
			DIRECT,
			"Your contact form is hidden. Show it on your page so people can write to you.",
		],
		[true, "none", DIRECT, "Add a contact form so people can write to you."],
		[false, "live", DIRECT, `${OFF_PAGE} Takes effect right away.`],
	] as const)("at the daily limit, on: %s, form: %s, %o", (isOn, form, effect, text) => {
		expect(acceptHint(isOn, form, effect, true)).toBe(text);
	});

	it.each([
		[true, "live", false, "Messages are on, but a spam protection key is missing."],
		[true, "live", true, "Messages are on, but a spam protection key is missing."],
		[true, "none", false, "Add a contact form so people can write to you."],
		[false, "live", false, `${OFF_PAGE} Takes effect right away.`],
	] as const)(
		"without a spam protection key, on: %s, form: %s, at the limit: %s",
		(isOn, form, isLimitReached, text) => {
			expect(acceptHint(isOn, form, DIRECT, isLimitReached, true)).toBe(text);
		},
	);
});
