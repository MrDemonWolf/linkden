import { describe, expect, it } from "vitest";
import { stripHtml } from "../utils/sanitize";

describe("stripHtml", () => {
	it("strips basic tags", () => {
		expect(stripHtml("<b>hi</b>")).toBe("hi");
	});

	it("strips script tag wrapper, keeps inner text", () => {
		expect(stripHtml("<script>alert(1)</script>safe")).toBe("alert(1)safe");
	});

	it("strips tags with attributes and self-closing slash syntax", () => {
		expect(stripHtml('a<img src=x onerror="alert(1)">b<svg/onload=alert(1)>c<br/>d')).toBe("abcd");
	});

	it("cannot be bypassed by a tag split around another tag", () => {
		expect(stripHtml("<scr<b>ipt>alert(1)</script>")).toBe("alert(1)");
	});

	it("keeps an email address in angle brackets", () => {
		expect(stripHtml("Please reply to my work address <jane@corp.com> rather than this one")).toBe(
			"Please reply to my work address <jane@corp.com> rather than this one",
		);
	});

	it("keeps comparisons and hearts", () => {
		expect(stripHtml("if x < 5 and y > 3 then")).toBe("if x < 5 and y > 3 then");
		expect(stripHtml("love you <3")).toBe("love you <3");
	});

	it("does not decode entities a visitor typed", () => {
		expect(stripHtml("&lt;3 and &lt;b&gt;")).toBe("&lt;3 and &lt;b&gt;");
	});

	it("strips a tag that has < in an attribute", () => {
		expect(stripHtml('<img alt="<" src=x onerror=alert(1)>ok')).toBe("ok");
	});

	it("stays fast on nested and unclosed tags", () => {
		// As long as a contact message may be; took many seconds with a scan per unclosed tag.
		const text = "<a".repeat(500) + ">".repeat(500) + "<a ".repeat(1166);
		const start = performance.now();
		expect(stripHtml(text)).toBe("<a ".repeat(1166));
		expect(performance.now() - start).toBeLessThan(1000);
	});

	it("turns control characters into spaces and keeps tabs and line breaks", () => {
		expect(stripHtml("a\u0001b\u0000c\u000bd\te\nf\rg\u007fh")).toBe("a b c d\te\nf\rg h");
		expect(stripHtml("<scr\u0001ipt>x")).not.toMatch(/\p{Cc}/u);
	});

	it("leaves plain text untouched", () => {
		expect(stripHtml("hello world")).toBe("hello world");
	});
});
