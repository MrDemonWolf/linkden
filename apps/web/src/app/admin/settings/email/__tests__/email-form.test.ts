import { CONTACT_DELIVERY_MODES, SECRET_MASK } from "@linkden/validators/settings-registry";
import { describe, expect, it } from "vitest";
import {
	chooseService,
	DELIVERY_ITEMS,
	emailErrors,
	hiddenFields,
	parse,
	serialize,
	validate,
} from "../email-form";

describe("Settings → Email form", () => {
	it("offers every registry delivery mode, Inbox-only first", () => {
		expect(DELIVERY_ITEMS.map((i) => i.value).sort()).toEqual([...CONTACT_DELIVERY_MODES].sort());
		expect(DELIVERY_ITEMS[0]?.value).toBe("database");
	});

	it("reads an unset or unknown contact_delivery as database-only and writes it back", () => {
		expect(parse({}).contactDelivery).toBe("database");
		expect(parse({ contact_delivery: "carrier-pigeon" }).contactDelivery).toBe("database");
		const form = parse({ contact_delivery: "both" });
		expect(serialize(form)).toContainEqual({ key: "contact_delivery", value: "both" });
	});

	it("blocks an email delivery mode until a key and sender are set", () => {
		expect(validate(parse({ contact_delivery: "email" })).contactDelivery).toBeTruthy();
		expect(
			validate(parse({ contact_delivery: "both", email_api_key: "re_••••" })).contactDelivery,
		).toBeTruthy();
		expect(
			validate(
				parse({
					contact_delivery: "email",
					email_api_key: "re_••••",
					email_from: "LinkDen <hi@example.com>",
				}),
			),
		).toEqual({});
		expect(validate(parse({ contact_delivery: "database" }))).toEqual({});
	});

	it("blocks an email delivery mode until the chosen service is complete", () => {
		const resendOnly = { email_api_key: SECRET_MASK, email_from: "me@example.com" };
		const message = "Finish setting up email above, or choose Inbox only.";
		const error = (more: Record<string, string>) =>
			validate(parse({ contact_delivery: "email", ...resendOnly, ...more })).contactDelivery;
		expect(error({})).toBeUndefined();
		expect(error({ email_provider: "brevo" })).toBe(message);
		expect(error({ email_provider: "brevo", brevo_api_key: SECRET_MASK })).toBeUndefined();
		expect(error({ email_provider: "cloudflare" })).toBeUndefined();
		expect(error({ email_provider: "cloudflare", email_from: "" })).toBe(message);
		expect(error({ email_provider: "sendgrid" })).toBe(message);
	});

	it("checks the key of the chosen service only", () => {
		const from = { email_from: "me@example.com" };
		const errors = (provider: string, key: string, value: string) =>
			emailErrors(parse({ ...from, email_provider: provider, [key]: value }));
		const BREVO = "Paste the whole API key from Brevo. It has xkeysib- at the start.";
		expect(errors("brevo", "brevo_api_key", "xsmtpsib-1")).toEqual({ brevoApiKey: BREVO });
		expect(errors("brevo", "brevo_api_key", "xkeysib-1")).toEqual({});
		expect(errors("brevo", "brevo_api_key", "x".repeat(513)).brevoApiKey).toMatch(/^Shorten/);
		expect(errors("brevo", "email_api_key", "nonsense")).toEqual({});
	});

	it("asks for nothing but a from address for Cloudflare", () => {
		const errors = (more: Record<string, string>) => {
			const saved = parse({ email_provider: "resend", ...more });
			return emailErrors(chooseService(saved, saved, {}, "cloudflare").state);
		};
		expect(errors({ email_from: "me@example.com" })).toEqual({});
		expect(errors({ email_api_key: SECRET_MASK })).toEqual({
			emailFrom: "Enter a from address. Email can't be sent without one.",
		});
		// Clearing the address is how email through Cloudflare is turned off.
		expect(emailErrors(parse({ email_provider: "cloudflare" }))).toEqual({});
	});

	// SEC-3: nobody knows whose key this is.
	it.each(["sendgrid", "smtp", "cloudflare", "brevo"])(
		"keeps the key beside a saved %s setup saved, and never offers it to Resend",
		(provider) => {
			const saved = parse({
				email_provider: provider,
				email_api_key: SECRET_MASK,
				brevo_api_key: SECRET_MASK,
				email_from: "me@example.com",
			});
			const brevo = chooseService(saved, saved, {}, "brevo");
			expect(brevo.state.emailApiKey).toBe(SECRET_MASK);
			for (const resend of [
				chooseService(saved, saved, {}, "resend"),
				chooseService(brevo.state, saved, brevo.drafts, "resend"),
			]) {
				expect(resend.state.emailApiKey).toBe("");
				expect(emailErrors(resend.state).emailApiKey).toBe(
					"Paste your Resend API key. LinkDen can't send email without it.",
				);
				const again = chooseService(resend.state, saved, resend.drafts, "brevo");
				expect(again.state.emailApiKey).toBe(SECRET_MASK);
			}
		},
	);

	it("offers a saved Resend key again while Resend is the saved service", () => {
		const saved = parse({ email_api_key: SECRET_MASK, email_from: "me@example.com" });
		const brevo = chooseService(saved, saved, {}, "brevo");
		const { state } = chooseService(brevo.state, saved, brevo.drafts, "resend");
		expect(state.emailApiKey).toBe(SECRET_MASK);
		expect(emailErrors(state)).toEqual({});
		// Another tab can save Brevo while this one still shows the mask.
		expect(emailErrors({ ...state, savedProvider: "brevo" }).emailApiKey).toBe(
			"Paste your Resend API key. LinkDen can't send email without it.",
		);
	});

	it("never shows an empty field over a saved key, when a save arrived after its tile was left", () => {
		const before = parse({ email_api_key: SECRET_MASK, email_from: "me@example.com" });
		const saved = parse({
			email_provider: "brevo",
			brevo_api_key: SECRET_MASK,
			email_from: "me@example.com",
		});
		const { state } = chooseService(before, saved, {}, "brevo");
		expect(state.brevoApiKey).toBe(SECRET_MASK);
	});

	it("names every field of a service that is not chosen", () => {
		expect(hiddenFields(parse({}))).toEqual(["brevoApiKey"]);
		expect(hiddenFields(parse({ email_provider: "cloudflare" }))).toEqual([
			"emailApiKey",
			"brevoApiKey",
		]);
		expect(hiddenFields(parse({ email_provider: "smtp" }))).toHaveLength(2);
	});
});
