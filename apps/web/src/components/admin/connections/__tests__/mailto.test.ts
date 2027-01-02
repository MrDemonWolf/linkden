import { describe, expect, it } from "vitest";
import { mailtoHref, replyHref } from "../mailto";

describe("mailtoHref", () => {
	it("keeps a plain address readable", () => {
		expect(mailtoHref("ada@example.com")).toBe("mailto:ada@example.com");
	});

	it("cannot smuggle headers into the reply", () => {
		const href = mailtoHref("victim@x.com?bcc=attacker@evil.com&subject=hi");
		expect(href).toBe("mailto:victim@x.com%3Fbcc%3Dattacker@evil.com%26subject%3Dhi");
		expect(href).not.toContain("?");
		expect(href).not.toContain("&");
	});

	it("keeps a second address inside the first", () => {
		expect(mailtoHref("ada@example.com,other@evil.com")).toBe(
			"mailto:ada@example.com%2Cother@evil.com",
		);
	});
});

describe("replyHref", () => {
	const reply = (subject: string | null) => replyHref({ email: "ada@example.com", subject });

	it("answers with the message's subject, or a plain one", () => {
		expect(reply("Prints")).toBe("mailto:ada@example.com?subject=Re%3A%20Prints");
		expect(reply(null)).toBe("mailto:ada@example.com?subject=Re%3A%20Your%20message");
		expect(reply("  ")).toBe(reply(null));
	});

	it("keeps &bcc= and line breaks inside the subject", () => {
		const href = reply("Hi&bcc=attacker@evil.com\r\nBcc: other@evil.com");
		const { search, searchParams } = new URL(href);
		expect([...searchParams.keys()]).toEqual(["subject"]);
		expect(searchParams.get("subject")).toBe("Re: Hi&bcc=attacker@evil.com Bcc: other@evil.com");
		expect(search).not.toMatch(/&|%0A|%0D/i);
	});

	it("does not fail on half a character pair", () => {
		expect(reply("a\uD83D")).toBe("mailto:ada@example.com?subject=Re%3A%20a%EF%BF%BD");
	});
});
