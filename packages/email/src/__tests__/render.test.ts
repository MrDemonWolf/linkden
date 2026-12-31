/// <reference lib="dom" />
import { describe, expect, it } from "vitest";
import { renderContactEmail, renderContactNotification } from "../render";

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

/** The hidden line an inbox shows after the subject, without the padding React Email adds. */
const inboxLine = (html: string) =>
	parse(html).querySelector('[style*="display:none"]')?.firstChild?.textContent;

describe("renderContactNotification", () => {
	it("renders the submission into HTML", async () => {
		const html = await renderContactNotification({
			name: "Ada Lovelace",
			email: "ada@example.com",
			message: "Hello there",
			whereMet: "Conference",
		});
		expect(html).toContain("Ada Lovelace");
		expect(html).toContain("ada@example.com");
		expect(html).toContain("Hello there");
		expect(html.toLowerCase()).toContain("<!doctype html");
	});

	it("labels the where-we-met answer as such, not as a subject", async () => {
		const html = await renderContactNotification({
			name: "Ada Lovelace",
			email: "ada@example.com",
			message: "Hello there",
			whereMet: "Conference",
			blockTitle: "Let's connect",
		});
		expect(html).toContain("Where you met");
		expect(html).toContain("Conference");
		expect(html).toContain(">Form<");
		expect(html).toContain("Let&#x27;s connect");
		expect(html).not.toContain("Subject");
	});

	it("omits the optional rows when they are not supplied", async () => {
		const html = await renderContactNotification({
			name: "Ada",
			email: "ada@example.com",
			message: "Hi",
			whereMet: null,
			blockTitle: null,
		});
		expect(html).not.toContain("Where you met");
		expect(html).not.toContain(">Form<");
	});

	it("links the footer to the page the form is on, never the unregistered linkden.io", async () => {
		const html = await renderContactNotification({
			name: "Ada",
			email: "ada@example.com",
			message: "Hi",
			siteUrl: "https://links.example.com",
		});
		expect(html).toContain('href="https://links.example.com/"');
		expect(html).toContain(">links.example.com</a>");
		expect(html).not.toContain("linkden.io");
	});

	it.each([undefined, null, "", "not a url", "javascript:alert(1)"])(
		"says 'your page' when the site address is %j",
		async (siteUrl) => {
			const { html, text } = await renderContactEmail({
				name: "Ada",
				email: "ada@example.com",
				message: "Hi",
				siteUrl,
			});
			expect(text).toContain("Sent from the contact form on your page. Change");
			expect(html).not.toContain("javascript:");
		},
	);
});

describe("renderContactEmail", () => {
	const submission = {
		name: "Ada Lovelace",
		email: "ada@example.com",
		message: "Hello there.\nCan we talk?",
		whereMet: "Conference",
		blockTitle: "Say hello",
		siteUrl: "https://links.example.com",
	};

	it("names the sender in the subject and the heading", async () => {
		const { subject, html } = await renderContactEmail(submission);
		expect(subject).toBe("Ada Lovelace sent you a message");
		expect(html).toMatch(/<h1[^>]*>Ada Lovelace sent you a message<\/h1>/);
	});

	it("puts the message before the sender's details in the plain-text part", async () => {
		const { text } = await renderContactEmail(submission);
		expect(text).toBe(
			`Ada Lovelace sent you a message

Hello there.
Can we talk?

Reply to: ada@example.com
Where you met: Conference
Form: Say hello

Sent from the contact form on links.example.com. Change where messages go under Settings, Email.`,
		);
	});

	it("shows the first 80 characters of the message in the inbox, on one line", async () => {
		const short = await renderContactEmail(submission);
		expect(inboxLine(short.html)).toBe("Hello there. Can we talk?");
		const long = await renderContactEmail({ ...submission, message: `${"a".repeat(80)}end` });
		expect(inboxLine(long.html)).toBe(`${"a".repeat(80)}…`);
	});

	it("never cuts an emoji in half in the inbox line", async () => {
		const { html } = await renderContactEmail({ ...submission, message: "🐺".repeat(90) });
		expect(inboxLine(html)).toMatch(/^(?:🐺)+…$/u);
	});

	it.each([
		["Ada Lovelace", "Reply to Ada"],
		[`${"W".repeat(20)} Hausen`, `Reply to ${"W".repeat(20)}`],
		[`${"W".repeat(21)} Hausen`, "Reply by email"],
		["Dr. Jane Smith", "Reply by email"],
		["J. Smith", "Reply by email"],
	])("keeps the Reply button short for %s", async (name, label) => {
		const { html } = await renderContactEmail({ ...submission, name });
		expect(parse(html).querySelector(".ld-action")?.textContent).toBe(label);
	});

	it("makes the visitor's address 44px tall to press", async () => {
		const { html } = await renderContactEmail(submission);
		const address = Array.from(parse(html).querySelectorAll("a")).find(
			(link) => link.textContent === submission.email,
		);
		expect(address?.style.display).toBe("inline-block");
		expect(address?.style.lineHeight).toBe("24px");
		expect(address?.style.padding).toBe("10px 0px");
	});

	it("replies to the sender alone, whatever the stored address holds", async () => {
		const { html } = await renderContactEmail(submission);
		expect(html).toContain("Reply to Ada<");
		expect(html).toContain('href="mailto:ada@example.com"');
		const crafted = await renderContactEmail({ ...submission, email: "a@b.co?bcc=x@evil.co" });
		expect(crafted.html).toContain('href="mailto:a@b.co%3Fbcc%3Dx@evil.co"');
	});

	it("escapes HTML and removes line breaks from a name", async () => {
		const { subject, html, text } = await renderContactEmail({
			...submission,
			name: '<img src=x onerror="alert(1)">\r\nBcc: x@evil.co\u202E',
			message: "<script>alert(1)</script>",
		});
		expect(subject).toBe('<img src=x onerror="alert(1)"> Bcc: x@evil.co sent you a message');
		expect(text.split("\n")[0]).toBe(subject);
		expect(html).not.toMatch(/<img|<script/);
		expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
	});

	it("says so when the visitor left only their details", async () => {
		const { subject, html, text } = await renderContactEmail({ ...submission, message: " \n " });
		expect(subject).toBe("Ada Lovelace shared their contact details");
		expect(parse(html).querySelector("h1")?.textContent).toBe(subject);
		expect(html).toContain(">No message was included.<");
		expect(inboxLine(html)).toBe("Reply to ada@example.com");
		expect(text).toContain("\n\nNo message was included.\n\nReply to: ada@example.com");
	});

	it("still reads as a sentence when the name is blank", async () => {
		const { subject, html } = await renderContactEmail({ ...submission, name: " \n " });
		expect(subject).toBe("Someone sent you a message");
		expect(html).toContain("Reply by email<");
	});
});
