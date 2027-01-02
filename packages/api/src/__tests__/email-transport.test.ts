import { describe, expect, it } from "vitest";
import { resolveEmailTransport, splitSender } from "../utils/email";

describe("resolveEmailTransport", () => {
	const configured = { email_api_key: "re_live", email_from: "site@example.com" };

	it("uses Resend when selected or when no provider is stored", () => {
		expect(resolveEmailTransport({ ...configured, email_provider: "resend" })).toEqual({
			provider: "resend",
			apiKey: "re_live",
			from: "site@example.com",
		});
		expect(resolveEmailTransport(configured)?.provider).toBe("resend");
	});

	it("refuses unimplemented providers so their keys never reach Resend", () => {
		for (const provider of ["sendgrid", "mailgun", "smtp", "none", "toString"]) {
			expect(
				resolveEmailTransport({ ...configured, email_provider: provider }),
				provider,
			).toBeNull();
		}
	});

	it("needs both an API key and a from address", () => {
		expect(resolveEmailTransport({ email_api_key: "re_live" })).toBeNull();
		expect(resolveEmailTransport({ email_from: "site@example.com" })).toBeNull();
	});

	const from = "site@example.com";
	const allKeys = {
		email_api_key: "re_live",
		brevo_api_key: "xkeysib-live",
		email_from: from,
	};

	it("gives each service its own key and no other", () => {
		const resend = { provider: "resend", apiKey: "re_live", from };
		expect(resolveEmailTransport(allKeys)).toStrictEqual(resend);
		expect(resolveEmailTransport({ ...allKeys, email_provider: "" })).toStrictEqual(resend);
		expect(resolveEmailTransport({ ...allKeys, email_provider: "resend" })).toStrictEqual(resend);
		expect(resolveEmailTransport({ ...allKeys, email_provider: "brevo" })).toStrictEqual({
			provider: "brevo",
			apiKey: "xkeysib-live",
			from,
		});
		expect(resolveEmailTransport({ ...allKeys, email_provider: "cloudflare" })).toStrictEqual({
			provider: "cloudflare",
			from,
		});
	});

	it("never falls back to the key of another service", () => {
		expect(resolveEmailTransport({ ...configured, email_provider: "brevo" })).toBeNull();
		expect(resolveEmailTransport({ ...allKeys, email_api_key: "" })).toBeNull();
	});

	it("needs only a from address for Cloudflare", () => {
		const cloudflare = { email_provider: "cloudflare" };
		expect(resolveEmailTransport({ ...cloudflare, email_from: from })).toStrictEqual({
			provider: "cloudflare",
			from,
		});
		expect(resolveEmailTransport({ ...allKeys, ...cloudflare, email_from: "" })).toBeNull();
	});
});

describe("splitSender", () => {
	it.each([
		["a@b.co", { email: "a@b.co" }],
		["  a@b.co ", { email: "a@b.co" }],
		["<a@b.co>", { email: "a@b.co" }],
		["Rowan <a@b.co>", { email: "a@b.co", name: "Rowan" }],
		[" Rowan  < a@b.co > ", { email: "a@b.co", name: "Rowan" }],
		['"Rowan, Inc." <a@b.co>', { email: "a@b.co", name: "Rowan, Inc." }],
		['"Ro \\"W\\" Wolf" <a@b.co>', { email: "a@b.co", name: 'Ro "W" Wolf' }],
		["Rowan <den> <a@b.co>", { email: "a@b.co", name: "Rowan <den>" }],
	])("splits %s", (value, parts) => {
		expect(splitSender(value)).toStrictEqual(parts);
	});
});
