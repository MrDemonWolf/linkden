import { describe, expect, it, vi } from "vitest";
import { imageUrlSchema, webAddressProblem, withoutLogin } from "../primitives";

describe("imageUrlSchema", () => {
	it("limits an upload path to 2,048 characters like an external address", () => {
		const accepts = (value: string) => imageUrlSchema.safeParse(value).success;
		const path = (length: number) => `/api/images/avatar/${"a".repeat(length - 23)}.png`;
		expect(path(2_048)).toHaveLength(2_048);
		expect(accepts(path(2_048))).toBe(true);
		expect(accepts(path(2_049))).toBe(false);

		const address = `https://a.test/${"a".repeat(2_033)}`;
		expect(address).toHaveLength(2_048);
		expect(accepts(address)).toBe(true);
		expect(accepts(`${address}a`)).toBe(false);
	});
});

const GOOD_ADDRESSES = [
	"https://example.com",
	"https://[::1]/",
	"https://medium.com/@ada",
	"https://example.com?q=a@b.c",
	"https://web.archive.org/web/2020/https://example.com/",
];

describe("webAddressProblem", () => {
	it.each([
		"https://user:secret@example.com",
		"https://user@example.com/x",
		"https://@example.com",
	])("finds the login in %s", (url) => {
		expect(webAddressProblem(url)).toBe("login");
	});

	it.each([
		"https://example.com/a b",
		"https://example.com/a\tb",
		"https:/example.com",
		"https://https://example.com",
		"https://example.com\\x",
		"example.com",
		"ftp://example.com",
		"",
	])("refuses the shape of %j", (url) => {
		expect(webAddressProblem(url)).toBe("shape");
	});

	it.each(GOOD_ADDRESSES)("accepts %s", (url) => {
		expect(webAddressProblem(url)).toBeNull();
	});

	it("refuses a host with a percent sign, which Chrome's parser lets through", () => {
		const url = "https://my%20store.example";
		// Node refuses this address by itself, so Chrome's answer is played here.
		vi.stubGlobal(
			"URL",
			class {
				hostname = "my%20store.example";
			},
		);
		try {
			expect(webAddressProblem(url)).toBe("shape");
		} finally {
			vi.unstubAllGlobals();
		}
		expect(webAddressProblem(url)).toBe("shape");
		// A percent sign that stands for a letter of the host is read as that letter.
		expect(webAddressProblem("https://ex%61mple.com")).toBeNull();
	});
});

describe("withoutLogin", () => {
	it.each(GOOD_ADDRESSES)("leaves %s as it is", (url) => {
		expect(withoutLogin(url)).toBe(url);
	});

	it.each([
		["https://user:secret@example.com/x", "https://example.com/x"],
		["https:/user:secret@example.com/x", "https://example.com/x"],
		["https://https://user:secret@example.com/x", "https://https//example.com/x"],
		["https://example.com/a b", "https://example.com/a%20b"],
		["not an address", "not an address"],
	])("turns %s into %s", (url, expected) => {
		expect(withoutLogin(url)).toBe(expected);
	});
});
