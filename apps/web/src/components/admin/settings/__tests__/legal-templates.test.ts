import { stripHtml } from "@linkden/api/utils/sanitize";
import { DEFAULT_RETENTION } from "@linkden/validators/retention";
import { SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { describe, expect, it } from "vitest";
import { EMAIL_SERVICE_IDS, EMAIL_SERVICES } from "@/app/admin/settings/email/email-services";
import {
	countBlanks,
	hasOtherBrackets,
	PRIVACY_POLICY_TEMPLATE,
	TERMS_TEMPLATE,
	unfinishedText,
} from "../legal-templates";

const TEXTS = [PRIVACY_POLICY_TEMPLATE, TERMS_TEMPLATE];
const finish = (text: string) =>
	text.replace(/\[Check: [^\]]*\] /g, "").replace(/\[Add [^\]]*\]/g, "word");

describe("the legal templates", () => {
	it("has the right parts", () => {
		expect(TEXTS.map(countBlanks)).toEqual([16, 7]);
	});

	it("offers every email service in one blank, and names none outside it", () => {
		const line = PRIVACY_POLICY_TEMPLATE.split("\n").find((text) =>
			text.includes("emailed to the"),
		);
		const blank = line?.match(/through (\[Add [^\]]*\])\./)?.[1] ?? "";
		for (const id of EMAIL_SERVICE_IDS) {
			const { name, policyUrl, policyFacts } = EMAIL_SERVICES[id];
			expect(blank).toContain(`${name}, ${policyFacts} (${policyUrl})`);
		}
		expect(finish(PRIVACY_POLICY_TEMPLATE)).not.toMatch(/Resend|Brevo/);
	});

	it.each(TEXTS)("a finished text reads cleanly", (text) => {
		const finished = finish(text);
		expect(finished).not.toMatch(/^(Check|Add)\b/m);
		expect(finished).not.toMatch(/[[\]]/);
		expect(countBlanks(finished)).toBe(0);
		expect(hasOtherBrackets(finished)).toBe(false);
	});

	it.each(TEXTS)("every Check note starts its line and says when to keep it", (text) => {
		const notes = text.match(/\[Check:[^\]]*\]/g) ?? [];
		expect(notes.length).toBeGreaterThan(0);
		expect(text.match(/^\[Check:[^\]]*\]/gm)).toEqual(notes);
		for (const note of notes) expect(note).toMatch(/[Kk]eep (this line|it) (only if|unless)/);
	});

	it("a heading over a single optional line is named in its note", () => {
		for (const heading of ["Words and pictures", "What the owner promises", "Which law applies"]) {
			const lines = TERMS_TEMPLATE.split("\n\n")
				.find((part) => part.startsWith(`${heading}\n`))
				?.split("\n");
			expect(lines).toHaveLength(2);
			expect(lines?.[1]).toContain("its heading");
		}
	});

	it("counts broken notes", () => {
		for (const text of [
			"[Add your name",
			"Add your name] in",
			"Add your\nname] in",
			"[Check: a\nb] x",
			"Check: keep this line only\nif it is true] x",
		]) {
			expect(countBlanks(text), text).toBe(1);
		}
	});

	it("leaves other brackets alone", () => {
		for (const text of [
			"see [1] and [email]",
			"Check the list [1]",
			"Check the\nlist [1]",
			"[Jane Doe]",
			"Add a photo.\n\nSee note 1]",
		]) {
			expect(countBlanks(text), text).toBe(0);
			expect(hasOtherBrackets(text), text).toBe(true);
		}
	});

	it("uses the real retention numbers", () => {
		const part = (heading: string) =>
			PRIVACY_POLICY_TEMPLATE.split("\n\n").find((text) => text.startsWith(heading));
		expect(part("Visits")).toContain(`more than ${DEFAULT_RETENTION.analyticsDays} days old`);
		expect(part("If you send a message")).toContain(
			`more than ${DEFAULT_RETENTION.contactsDays} days old`,
		);
	});

	it.each(TEXTS)("never says template to a visitor", (text) => {
		expect(text).not.toMatch(/template|legal advice|\u2014|</i);
	});

	it.each(TEXTS)("fits the limit and survives the server's clean-up unchanged", (text) => {
		expect(text.length).toBeLessThan(SETTING_REGISTRY.branding_pp_text?.maxLength ?? 0);
		expect(stripHtml(text)).toBe(text);
	});
});

describe("unfinishedText", () => {
	const privacy = (text: string) => ({ kind: "privacy" as const, text });
	const terms = (text: string) => ({ kind: "terms" as const, text });

	it("asks about the terms alone", () => {
		expect(unfinishedText([terms("[Add a]")], "static")).toBe(
			"Your terms have 1 part left to finish. If you save now, people see the brackets on the sign-in page.",
		);
		expect(unfinishedText([terms("[Add a] [Add b]")], undefined)).toBe(
			"Your terms have 2 parts left to finish. If you save now, people see the brackets on the sign-in page.",
		);
	});

	it("says where the privacy policy shows in each mode", () => {
		const one = "Your privacy policy has 1 part left to finish. If you save now, ";
		expect(unfinishedText([privacy("[Add a]")], "direct")).toBe(
			`${one}people see the brackets on your page and on the sign-in page.`,
		);
		expect(unfinishedText([privacy("[Add a]")], "static")).toBe(
			`${one}people see the brackets on the sign-in page at once, and on your page after you publish.`,
		);
		expect(unfinishedText([privacy("[Add a]")], undefined)).toBe(
			`${one}people who open the text see the brackets.`,
		);
	});

	it("names both documents, and brackets that are no parts", () => {
		expect(unfinishedText([privacy("[Your name]"), terms("[Add a] [Add b]")], "direct")).toBe(
			"Your privacy policy still has square brackets. Your terms have 2 parts left to finish. If you save now, people see the brackets on your page and on the sign-in page.",
		);
		expect(unfinishedText([terms("[1]")], "direct")).toBe(
			"Your terms still have square brackets. If you save now, people see the brackets on the sign-in page.",
		);
	});
});
