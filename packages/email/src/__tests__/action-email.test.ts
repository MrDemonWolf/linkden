/// <reference lib="dom" />
import { describe, expect, it } from "vitest";
import { renderActionEmail } from "../render";

const email = {
	heading: "Set a new password",
	body: "This link works for 1 hour.",
	actionLabel: "Set it now",
	url: "https://links.example.com/reset?token=abc&callbackURL=%2Fadmin",
	note: "Didn't ask for this? Ignore it.",
};

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("renderActionEmail", () => {
	it("shows the heading, body, button and note, with the address under the button", async () => {
		const doc = parse((await renderActionEmail(email)).html);

		expect(doc.documentElement.lang).toBe("en");
		expect(doc.title).toBe(email.heading);
		expect(Array.from(doc.querySelectorAll("h1"), (h1) => h1.textContent)).toEqual([email.heading]);
		expect(doc.body.textContent).toContain(email.body);
		expect(doc.body.textContent).toContain(email.note);
		expect(doc.body.textContent).toContain(
			`Button not working? Copy this address into your browser:${email.url}`,
		);

		// The address is there to copy, so the button stays the only link.
		const links = Array.from(doc.querySelectorAll("a"));
		expect(links.map((a) => a.textContent)).toEqual([email.actionLabel]);
		expect(links.map((a) => a.getAttribute("href"))).toEqual([email.url]);
	});

	it.each([
		["below the button", undefined],
		["above the button when the reader needs it first", true],
	])("puts the note %s, once, in both parts", async (_, noteFirst) => {
		const { html, text } = await renderActionEmail({ ...email, noteFirst });
		for (const words of [parse(html).body.textContent ?? "", text]) {
			expect(words.split(email.note)).toHaveLength(2);
			expect(words.indexOf(email.note) < words.indexOf(email.actionLabel)).toBe(!!noteFirst);
		}
	});

	it("keeps the focus ring apart from the dark palette, which some mail apps would drop", async () => {
		const doc = parse((await renderActionEmail(email)).html);
		const [dark, extra, ...rest] = Array.from(doc.querySelectorAll("style"), (s) => s.textContent);
		expect(rest).toEqual([]);
		expect(dark).toMatch(/^@media \(prefers-color-scheme: dark\) \{/);
		expect(dark).not.toMatch(/:focus|\.ld-url/);
		expect(extra).toMatch(
			/\.ld-action:focus-visible[^{]*\{ outline: 2px solid #[0-9A-F]{6}; outline-offset: 2px; \}/,
		);
		expect(extra).toContain(".ld-url a { color: inherit !important; }");
	});

	it("sends the same words as plain text, with the address unescaped", async () => {
		expect((await renderActionEmail(email)).text).toBe(
			`Set a new password

This link works for 1 hour.

Set it now:
https://links.example.com/reset?token=abc&callbackURL=%2Fadmin

Didn't ask for this? Ignore it.

Sent by the LinkDen site at links.example.com.`,
		);
	});

	it.each([undefined, true])(
		"names the site in both parts, also when the note comes first (%s)",
		async (noteFirst) => {
			const { html, text } = await renderActionEmail({ ...email, noteFirst });
			for (const words of [parse(html).body.textContent ?? "", text]) {
				expect(words.endsWith("Sent by the LinkDen site at links.example.com.")).toBe(true);
			}
		},
	);

	it("escapes HTML in every inserted value", async () => {
		const attack = '"><img src=x onerror=alert(1)>';
		const { html } = await renderActionEmail({
			heading: attack,
			body: attack,
			actionLabel: attack,
			url: `https://links.example.com/${attack}`,
			note: attack,
		});
		expect(parse(html).querySelector("img")).toBeNull();
		expect(html).not.toContain("<img");
	});
});
