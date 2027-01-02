import { describe, expect, it } from "vitest";
import { safeHttpUrl, safeImageSrc } from "../safe-url";

describe("safeHttpUrl", () => {
	it("keeps http(s) and drops everything else", () => {
		expect(safeHttpUrl("https://a.test/x")).toBe("https://a.test/x");
		expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
		expect(safeHttpUrl("/api/images/avatar/x.png")).toBeNull();
		expect(safeHttpUrl("http://a.test/")).toBe("http://a.test/");
	});

	it.each([
		"data:text/html,x",
		"vbscript:x",
		"blob:https://a.test/x",
		"//evil.test/x",
		" javascript:alert(1)",
		"java\tscript:alert(1)",
		"java\nscript:alert(1)",
		"java\rscript:alert(1)",
		"\u0000javascript:alert(1)",
		"java%0ascript:alert(1)",
		"https%3A//a.test/",
		"\\\\evil.test/x",
		"/\\evil.test/x",
		"",
		42,
	])("rejects %j", (value) => {
		expect(safeHttpUrl(value)).toBeNull();
	});

	it.each([
		["https:other.test/a", "https://other.test/a"],
		["https:/other.test/a", "https://other.test/a"],
		["https:\\other.test/a", "https://other.test/a"],
		["ht\ntps:other.test/a", "https://other.test/a"],
		[" https://other.test/a ", "https://other.test/a"],
		["https://other.test\\@good.test/", "https://other.test/@good.test/"],
		["https://a.test/x\ny", "https://a.test/xy"],
		["https://user:secret@a.test/x", "https://a.test/x"],
		["https://@a.test/x", "https://a.test/x"],
	])("returns the address it checked, whatever page it is on: %j", (stored, expected) => {
		expect(safeHttpUrl(stored)).toBe(expected);
		expect(new URL(expected, "https://site.test/dir/").href).toBe(expected);
	});
});

describe("safeImageSrc", () => {
	it("keeps uploaded image paths and external http(s) images", () => {
		expect(safeImageSrc("/api/images/block_image/abc-123.webp")).toBe(
			"/api/images/block_image/abc-123.webp",
		);
		expect(safeImageSrc("https://cdn.test/pic.png")).toBe("https://cdn.test/pic.png");
	});

	it("reduces a legacy absolute upload URL to its path", () => {
		expect(safeImageSrc("https://linkden-api.me.workers.dev/api/images/avatar/abc.png")).toBe(
			"/api/images/avatar/abc.png",
		);
	});

	it("returns the parsed address of an external image", () => {
		expect(safeImageSrc("https:/cdn.test/pic.png")).toBe("https://cdn.test/pic.png");
		expect(safeImageSrc("https://old.test/api/images/avatar/../avatar/x.png")).toBe(
			"/api/images/avatar/x.png",
		);
	});

	it("leaves out a sign-in name and password", () => {
		expect(safeImageSrc("https://user:secret@a.test/x")).toBe("https://a.test/x");
	});

	it("drops unsafe or non-image relative values", () => {
		expect(safeImageSrc("javascript:alert(1)")).toBeNull();
		expect(safeImageSrc("/etc/passwd")).toBeNull();
		expect(safeImageSrc(42)).toBeNull();
	});
});
