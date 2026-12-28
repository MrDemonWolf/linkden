import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	initials,
	isoToLocal,
	letterInitials,
	localToIso,
	relativeTime,
	replaceTemplateVars,
} from "../format";

// Local-zone constructor, so nothing here depends on the machine's time zone.
const now = new Date(2026, 0, 5, 9, 3);
beforeEach(() => {
	vi.useFakeTimers({ now });
});
afterEach(() => {
	vi.useRealTimers();
});

describe("letterInitials", () => {
	it.each([
		["Ada Lovelace", "AL"],
		["Ada", "A"],
		["  ada  lovelace ", "AL"],
		["Ada King Lovelace", "AL"],
		["Élodie Ångström", "ÉÅ"],
		["E\u0301lodie", "\u00C9"],
		["(Ada) O'Neil", "AO"],
		["🐺 Wolf", "W"],
		["山田 太郎", "山太"],
		["田中太郎", "田"],
		["Анна Каренина", "АК"],
		["דוד לוי", "דל"],
		["محمد علي", "م"],
		// Two scripts do not join up, so both show.
		["محمد \u0710", "م\u0710"],
		["ß test", "ßT"],
		["ნინო ბერიძე", "ნბ"],
		["प्रिया", "प"],
		["नेहा शर्मा", "नेश"],
		["गीता शर्मा", "गीश"],
		["राम कुमार", "राकु"],
		["कमल हासन", "कहा"],
		["ગીતા શાહ", "ગીશા"],
		// A joining sign above U+FFFF (Brahmi).
		["\u{11013}\u{11046}\u{11013}", "\u{11013}"],
		["ខ្មែរ", "ខ"],
		["ក្រ", "ក"],
		["က္က", "က"],
		["\u0F40\u0F84", "\u0F40"],
		["ဦး အောင်", "ဦး"],
		["เอก ใจดี", "อจ"],
		["1️⃣ Two", "1T"],
		["🐺", ""],
		["👩‍💻 ✨", ""],
		["!!!", ""],
		["   ", ""],
		["", ""],
		[null, ""],
	])("gives the letters of %j as %j", (name, expected) => {
		expect(letterInitials(name)).toBe(expected);
	});
});

describe("initials", () => {
	it.each([
		["Ada Lovelace", "AL"],
		["🐺 Wolf", "W"],
		["🐺", "🐺"],
		["👩‍💻", "👩‍💻"],
		["👍🏽", "👍🏽"],
		["🇨🇦", "🇨🇦"],
		["🏳️‍🌈", "🏳️‍🌈"],
		["👨‍👩‍👧‍👦", "👨‍👩‍👧‍👦"],
		["👩‍💻 ✨", "👩‍💻"],
		["🇨🇦🇺🇸", "🇨🇦"],
		["", "?"],
		["   ", "?"],
		[null, "?"],
	])("falls back to the first whole symbol, then ?, for %j", (name, expected) => {
		expect(initials(name)).toBe(expected);
	});
});

describe("replaceTemplateVars", () => {
	it("fills every placeholder and keeps dollar signs in the name", () => {
		expect(replaceTemplateVars("{{copyright}} {{year}} {{name}}", "A$$AP")).toBe("© 2026 A$$AP");
		expect(replaceTemplateVars("{{name}}", "A$&B$$C")).toBe("A$&B$$C");
	});

	it("leaves a missing name empty", () => {
		expect(replaceTemplateVars("By {{name}}")).toBe("By ");
	});
});

describe("datetime-local conversion", () => {
	it("round-trips through the local zone", () => {
		expect(isoToLocal(now)).toBe("2026-01-05T09:03");
		expect(isoToLocal(now.toISOString())).toBe("2026-01-05T09:03");
		expect(localToIso("2026-01-05T09:03")).toBe(now.toISOString());
	});

	it("gives an empty value for missing or invalid dates", () => {
		for (const value of [null, "", "nope"]) expect(isoToLocal(value)).toBe("");
		for (const value of ["", "nope"]) expect(localToIso(value)).toBe("");
	});
});

describe("relativeTime", () => {
	const second = 1000;
	const minute = 60 * second;
	const hour = 60 * minute;
	const day = 24 * hour;
	const ago = (ms: number) => new Date(now.getTime() - ms);
	it.each([
		[59 * second, "Just now"],
		[59 * minute, "59m ago"],
		[60 * minute, "1h ago"],
		[24 * hour, "1d ago"],
		[7 * day, ago(7 * day).toLocaleDateString()],
	])("describes %d ms ago as %s", (ms, expected) => {
		expect(relativeTime(ago(ms))).toBe(expected);
		expect(relativeTime(ago(ms).toISOString())).toBe(expected);
	});
});
