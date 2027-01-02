import { getContrastRatio } from "@linkden/ui/color-contrast";
import { CONTACT_FIELD_LIMITS, whereMetOptions } from "@linkden/validators/blocks";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
	CONTACT_LIMITS,
	type ContactFormValues,
	contactSubmitErrorMessage,
	isValidEmail,
	pickContrasting,
	shouldAskWhereMet,
	validateContactForm,
	WHERE_MET_OPTIONS,
} from "../contact-form";

const VALID: ContactFormValues = {
	firstName: "Ada",
	lastName: "Lovelace",
	email: "ada@example.com",
	whereMet: "",
	message: "",
	consent: true,
};
const OPTS = { askWhereMet: false, captchaRequired: false, captchaToken: null };

describe("contact form parity with the API", () => {
	it("uses the same field limits as public.submitContact's schema", () => {
		for (const [field, max] of Object.entries(CONTACT_LIMITS)) {
			expect(CONTACT_FIELD_LIMITS[field as keyof typeof CONTACT_FIELD_LIMITS], field).toBe(max);
		}
	});

	it("offers exactly the where-met options the validators define", () => {
		expect([...WHERE_MET_OPTIONS]).toEqual([...whereMetOptions]);
	});

	// `public.submitContact` validates with z.string().email(); the form must
	// never accept an address the server then rejects (or the reverse).
	it.each([
		"ada@example.com",
		"first.last+tag@sub.example.co",
		"o'brien@example.ie",
		"me@site.c",
		"a@b.c",
		"no-at-sign.example.com",
		"two@@example.com",
		"trailing.@example.com",
		"spaces in@example.com",
		"x@-example.com",
	])("agrees with zod on %s", (email) => {
		expect(isValidEmail(email)).toBe(z.string().email().safeParse(email).success);
	});

	it("caps fields at the server's maxima", () => {
		const long = (n: number) => "x".repeat(n + 1);
		const errs = validateContactForm(
			{
				...VALID,
				firstName: long(CONTACT_LIMITS.firstName),
				lastName: long(CONTACT_LIMITS.lastName),
				whereMet: long(CONTACT_LIMITS.whereMet),
				message: long(CONTACT_LIMITS.message),
			},
			{ ...OPTS, askWhereMet: true },
		);
		expect(Object.keys(errs).sort()).toEqual(["firstName", "lastName", "message", "whereMet"]);
		expect(errs.message).toBe("Shorten this to 5,000 characters or fewer.");
	});
});

describe("validateContactForm", () => {
	it("accepts a complete submission", () => {
		expect(validateContactForm(VALID, OPTS)).toEqual({});
	});

	it("requires names, a valid email and consent", () => {
		const errs = validateContactForm(
			{ ...VALID, firstName: " ", lastName: "", email: "nope", consent: false },
			OPTS,
		);
		expect(errs).toEqual({
			firstName: "Enter your first name.",
			lastName: "Enter your last name.",
			email: "Enter an email address, like name@example.com",
			consent: "Check the box so your message can be sent.",
		});
		const tooLong = `${"a".repeat(CONTACT_LIMITS.email)}@example.com`;
		expect(validateContactForm({ ...VALID, email: tooLong }, OPTS).email).toBe(
			"Shorten this to 254 characters or fewer.",
		);
		expect(validateContactForm({ ...VALID, email: " " }, OPTS).email).toBe("Enter your email.");
		// Spaces at the ends are not sent, so they don't count.
		const message = "a".repeat(CONTACT_LIMITS.message);
		expect(
			validateContactForm({ ...VALID, message: `${message}\n` }, OPTS).message,
		).toBeUndefined();
		expect(validateContactForm({ ...VALID, message: `${message}a` }, OPTS).message).toBe(
			"Shorten this to 5,000 characters or fewer.",
		);
	});

	it("only requires where-met when the block asks for it", () => {
		expect(validateContactForm(VALID, OPTS).whereMet).toBeUndefined();
		expect(validateContactForm(VALID, { ...OPTS, askWhereMet: true }).whereMet).toBeDefined();
	});

	it("blocks submit until the CAPTCHA is solved when one is required", () => {
		const opts = { ...OPTS, captchaRequired: true };
		expect(validateContactForm(VALID, opts).captcha).toBeDefined();
		expect(validateContactForm(VALID, { ...opts, captchaToken: "tok" }).captcha).toBeUndefined();
	});
});

describe("shouldAskWhereMet", () => {
	it("is off by default (data minimisation)", () => {
		expect(shouldAskWhereMet({})).toBe(false);
		expect(shouldAskWhereMet({ preset: "contact" })).toBe(false);
	});

	it("follows the connect preset unless the toggle says otherwise", () => {
		expect(shouldAskWhereMet({ preset: "connect" })).toBe(true);
		expect(shouldAskWhereMet({ preset: "connect", showWhereMet: false })).toBe(false);
		expect(shouldAskWhereMet({ preset: "feedback", showWhereMet: true })).toBe(true);
	});
});

describe("contactSubmitErrorMessage", () => {
	const err = (code: string, message = "") => ({ message, data: { code } });

	it("maps known server failures to actionable copy", () => {
		expect(contactSubmitErrorMessage(err("TOO_MANY_REQUESTS"))).toMatch(/too many/i);
		// The exact text contact-quota.ts throws.
		expect(
			contactSubmitErrorMessage(
				err(
					"TOO_MANY_REQUESTS",
					"The daily contact limit has been reached. Please try again tomorrow.",
				),
			),
		).toBe("This page has reached its daily message limit. Try again later today or tomorrow.");
		expect(contactSubmitErrorMessage(err("BAD_REQUEST", "CAPTCHA verification failed"))).toMatch(
			/spam check/i,
		);
		expect(contactSubmitErrorMessage(err("BAD_REQUEST", "Invalid input"))).toMatch(/fields/i);
		expect(contactSubmitErrorMessage(err("FORBIDDEN"))).toMatch(/isn't accepting/i);
	});

	const UNKNOWN =
		"Couldn't tell whether your message was sent. Check your connection. If you send it again, it may arrive twice.";
	const status = (httpStatus: number) => ({ data: { code: "INTERNAL_SERVER_ERROR", httpStatus } });

	it.each([
		["an error answer", status(500), "Your message wasn't sent. Try again."],
		["a gateway that gave up (502)", status(502), UNKNOWN],
		["a server that is down (503)", status(503), UNKNOWN],
		["a gateway that waited too long (504)", status(504), UNKNOWN],
		["no answer", new TypeError("Failed to fetch"), UNKNOWN],
		["a send that stopped waiting", new DOMException("Aborted", "AbortError"), UNKNOWN],
		["nothing at all", null, UNKNOWN],
	])("says whether the message was sent only when that is known: %s", (_, error, sentence) => {
		expect(contactSubmitErrorMessage(error)).toBe(sentence);
	});

	it("can't tell either when the browser went offline before the answer came", () => {
		const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		expect(contactSubmitErrorMessage(new TypeError("Failed to fetch"))).toBe(UNKNOWN);
		online.mockRestore();
	});

	it("never echoes the raw server message", () => {
		expect(contactSubmitErrorMessage(err("BAD_REQUEST", "<b>secret</b>"))).not.toContain("secret");
	});
});

describe("pickContrasting", () => {
	it("returns the first candidate that reaches the ratio", () => {
		// #E2E8F0 on white is ~1.2:1 (fails); #64748B passes 3:1.
		expect(pickContrasting("#FFFFFF", ["#E2E8F0", "#64748B", "#000000"], 3)).toBe("#64748B");
	});

	it("falls back to the last candidate", () => {
		const picked = pickContrasting("#FFFFFF", ["#FEFEFE", "#FDFDFD"], 3);
		expect(picked).toBe("#FDFDFD");
		expect(getContrastRatio(picked, "#FFFFFF")).toBeLessThan(3);
	});
});
