/// <reference lib="dom" />
import { describe, expect, it } from "vitest";
import { renderActionEmail, renderContactNotification } from "../render";

const MIN_TEXT_CONTRAST = 4.5;

function channels(cssColor: string): [number, number, number] {
	const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(cssColor);
	if (!match) throw new Error(`Expected an opaque rgb() colour, got "${cssColor}"`);
	return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function luminance(cssColor: string): number {
	const [r, g, b] = channels(cssColor).map((channel) => {
		const c = channel / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [x, y] = [luminance(a), luminance(b)];
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

type Palette = "light" | "dark";

/** The rules a mail app applies on top of the inline styles in dark mode. */
function darkRules(doc: Document): CSSStyleRule[] {
	const style = document.createElement("style");
	style.textContent = doc.querySelector("style")?.textContent ?? "";
	document.head.appendChild(style);
	const rules = Array.from(style.sheet?.cssRules ?? [])
		.filter((rule) => (rule as CSSMediaRule).media?.mediaText === "(prefers-color-scheme: dark)")
		.flatMap((rule) => Array.from((rule as CSSMediaRule).cssRules) as CSSStyleRule[]);
	style.remove();
	if (rules.length === 0) throw new Error("The email has no dark palette");
	return rules;
}

/** Nearest value on the element or an ancestor, as an email client resolves it. */
function resolve(
	element: Element,
	property: "color" | "background-color",
	rules: CSSStyleRule[],
): string {
	for (let node: Element | null = element; node; node = node.parentElement) {
		const current = node;
		const override = rules.find(
			(rule) => current.matches(rule.selectorText) && rule.style.getPropertyValue(property),
		);
		if (override) {
			// Without it the inline light value would win.
			expect(override.style.getPropertyPriority(property)).toBe("important");
			return override.style.getPropertyValue(property);
		}
		const value = (node as HTMLElement).style.getPropertyValue(property);
		if (value) return value;
	}
	throw new Error(`No inline ${property} for <${element.tagName.toLowerCase()}>`);
}

const contactAlert = () =>
	renderContactNotification({
		name: "Ada Lovelace",
		email: "ada@example.com",
		message: "Hello there",
		whereMet: "Conference",
		blockTitle: "Say hello",
		siteUrl: "https://links.example.com",
	});

const signInEmail = async () =>
	(
		await renderActionEmail({
			heading: "Sign in to LinkDen",
			body: "This link works for 10 minutes.",
			actionLabel: "Sign in",
			url: "https://links.example.com/verify",
			note: "Didn't ask for this?",
		})
	).html;

/** The one email that puts its note above the button, and so has no small print. */
const warningEmail = async () =>
	(
		await renderActionEmail({
			heading: "Is this change yours?",
			body: "Someone asked to change the sign-in email.",
			actionLabel: "Send the second link",
			url: "https://links.example.com/verify",
			note: "Wasn't you?",
			noteFirst: true,
		})
	).html;

/** Every visible run of text in the rendered email with the two colours it is drawn in. */
function textPairs(html: string, palette: Palette) {
	const doc = new DOMParser().parseFromString(html, "text/html");
	const rules = palette === "dark" ? darkRules(doc) : [];
	const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
	const pairs: { text: string; color: string; background: string }[] = [];
	while (walker.nextNode()) {
		const element = walker.currentNode.parentElement;
		const text = walker.currentNode.textContent?.trim();
		// The inbox preview line is in the markup but hidden in the message itself.
		if (!text || !element || element.closest('[style*="display:none"]')) continue;
		pairs.push({
			text,
			color: resolve(element, "color", rules),
			background: resolve(element, "background-color", rules),
		});
	}
	return pairs;
}

const CONTACT_TEXTS = [
	"LinkDen",
	"Ada Lovelace sent you a message",
	"Email",
	"ada@example.com",
	"Conference",
	"Say hello",
	"Hello there",
	"Reply to Ada",
	"links.example.com",
	"Sent from the contact form on",
];
const ACTION_TEXTS = [
	"LinkDen",
	"Sign in to LinkDen",
	"This link works for 10 minutes.",
	"Sign in",
	"Button not working? Copy this address into your browser:",
	"https://links.example.com/verify",
	"Didn't ask for this?",
];

describe("email contrast", () => {
	it("measures contrast correctly", () => {
		expect(contrast("rgb(0, 0, 0)", "rgb(255, 255, 255)")).toBeCloseTo(21, 5);
		// The old footer pair, which this suite exists to keep out.
		expect(contrast("rgb(161, 161, 170)", "rgb(250, 250, 250)")).toBeCloseTo(2.46, 2);
	});

	it.each<[string, Palette, () => Promise<string>, string[]]>([
		["contact alert", "light", contactAlert, CONTACT_TEXTS],
		["contact alert", "dark", contactAlert, CONTACT_TEXTS],
		["sign-in email", "light", signInEmail, ACTION_TEXTS],
		["sign-in email", "dark", signInEmail, ACTION_TEXTS],
		["warning email", "light", warningEmail, ["Wasn't you?", "Send the second link"]],
		["warning email", "dark", warningEmail, ["Wasn't you?", "Send the second link"]],
	])("draws every piece of the %s at 4.5:1 or better in %s", async (_, palette, html, expected) => {
		const pairs = textPairs(await html(), palette);
		const texts = pairs.map((pair) => pair.text);
		// Guards against the walk silently skipping a region.
		expect(texts).toEqual(expect.arrayContaining(expected));
		// The dark palette must actually be the one measured.
		expect(new Set(pairs.map((pair) => pair.background))).toContain(
			palette === "dark" ? "rgb(22, 26, 35)" : "rgb(255, 255, 255)",
		);

		const failures = pairs
			.map((pair) => ({ ...pair, ratio: contrast(pair.color, pair.background) }))
			.filter((pair) => pair.ratio < MIN_TEXT_CONTRAST);
		expect(failures).toEqual([]);
	});

	it.each<[Palette, string]>([
		["light", "rgb(225, 237, 249)"],
		["dark", "rgb(33, 38, 49)"],
	])("draws the message on the inset colour, not the page's, in %s", async (palette, inset) => {
		const pairs = textPairs(await contactAlert(), palette);
		expect(pairs.find((pair) => pair.text === "Hello there")?.background).toBe(inset);
	});
});
