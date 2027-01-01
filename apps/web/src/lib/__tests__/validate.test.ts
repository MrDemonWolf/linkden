import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
	configErrors,
	fieldError,
	linkAddressError,
	normalizeHex,
	normalizeUrl,
	schemaErrors,
} from "../validate";

describe("fallback messages", () => {
	it("says what is accepted", () => {
		expect(fieldError(z.url(), "example")).toBe("Enter a web address, like https://example.com");
		expect(fieldError(z.string().max(40), "a".repeat(41))).toBe(
			"Shorten this to 40 characters or fewer.",
		);
		expect(fieldError(z.string().max(2000), "a".repeat(2001))).toBe(
			"Shorten this to 2,000 characters or fewer.",
		);
		expect(fieldError(z.object({ a: z.string() }), {})).toBe("Fill this in.");
		expect(configErrors("link", { customBgColor: "blue" })).toEqual({
			customBgColor: "Enter a color code, like #0FACED, or pick a color with the square.",
		});
		expect(fieldError(z.string(), "fine")).toBeNull();
	});

	it("never shows Zod's own words, and keeps a schema's own sentence", () => {
		expect(fieldError(z.number().max(3), 9)).toBe("Check this value.");
		expect(fieldError(z.enum(["a"]), "b")).toBe("Check this value.");
		const never = z.string().refine(() => false, "Pick a date");
		expect(fieldError(never, "x")).toBe("Pick a date");
	});
});

describe("normalizeUrl", () => {
	it.each([
		["example.com", "https://example.com"],
		["  example.com/me  ", "https://example.com/me"],
		["www.example.co.uk:8080/a?b=c#d", "https://www.example.co.uk:8080/a?b=c#d"],
		["münchen.de", "https://münchen.de"],
	])("adds https:// to the bare host %j", (typed, expected) => {
		expect(normalizeUrl(typed)).toBe(expected);
	});

	it.each([
		["http://example.com", "http://example.com"],
		[" https://example.com ", "https://example.com"],
		["mailto:wolf@example.com", "mailto:wolf@example.com"],
		["tel:+123", "tel:+123"],
		["", ""],
		["   ", ""],
	])("only trims %j", (typed, expected) => {
		expect(normalizeUrl(typed)).toBe(expected);
	});

	it.each([
		"javascript:alert(1)",
		" JavaScript:alert(1)//example.com",
		"javascript:example.com",
		"data:text/html,example.com",
		"//evil.example.com",
		"wolf@example.com",
		"example.com and more",
		"not a url",
		"localhost",
		"example",
	])("never makes %j look like a web address", (typed) => {
		expect(normalizeUrl(typed)).toBe(typed.trim());
	});
});

describe("linkAddressError", () => {
	it.each([
		["https://example.com/me", undefined],
		["javascript:alert(1)", "Enter a web address, like https://example.com"],
		["https://my store.example", "Enter a web address, like https://example.com"],
		["https://me:secret@example.com", "Take out the part before the @ in this link."],
	])("answers for %j", (url, words) => {
		expect(linkAddressError(url)).toBe(words);
	});
});

describe("normalizeHex", () => {
	it.each(["#abc", "abc", "#aabbcc", "aabbcc", " #AABBCC "])("reads %j", (typed) => {
		expect(normalizeHex(typed)).toBe("#AABBCC");
	});
	it.each(["", " ", "#", "#ab", "#abcd", "#aabbccdd", "blue", "##abc", "rgb(1,2,3)"])(
		"gives null for %j",
		(typed) => {
			expect(normalizeHex(typed)).toBeNull();
		},
	);
});

describe("schemaErrors", () => {
	it("keeps the first issue for a nested field and preserves friendly messages", () => {
		const schema = z.object({
			urls: z.array(
				z.object({
					url: z
						.string()
						.min(5)
						.regex(/^https:/),
				}),
			),
			email: z.email(),
		});
		expect(schemaErrors(schema, { urls: [{ url: "x" }], email: "bad" })).toEqual({
			"urls.0.url": "Use at least 5 characters.",
			email: "Enter an email address, like name@example.com",
		});
	});

	it("returns no errors for valid data and names a root issue", () => {
		expect(schemaErrors(z.object({ name: z.string() }), { name: "Wolf", extra: true })).toEqual({});
		expect(schemaErrors(z.string().min(1), "")).toEqual({ "(root)": "Fill this in." });
	});

	it("validates block configs with their existing schema", () => {
		expect(configErrors("link", { variant: "classic" })).toEqual({});
		expect(configErrors("link", { variant: "not-a-variant" })).toHaveProperty("variant");
	});
});
