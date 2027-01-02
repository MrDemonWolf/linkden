import { describe, expect, it } from "vitest";
import { sanitizeSetting } from "../../utils/sanitize-setting";

describe("sanitizeSetting: timezone", () => {
	it("accepts IANA aliases the workerd supportedValuesOf list leaves out", () => {
		for (const tz of [
			"UTC",
			"Asia/Kolkata",
			"Europe/Kyiv",
			"America/Argentina/Buenos_Aires",
			"America/New_York",
		]) {
			expect(sanitizeSetting("timezone", tz)).toBe(tz);
		}
		expect(sanitizeSetting("timezone", "")).toBe("");
	});

	it("rejects zones the formatter can't construct", () => {
		expect(() => sanitizeSetting("timezone", "Not/AZone")).toThrow(/Invalid timezone/);
	});
});

describe("sanitizeSetting: opaque keys are structurally validated", () => {
	it("consent_categories must be the three boolean flags", () => {
		const ok = '{"analytics":true,"marketing":false,"functional":false}';
		expect(sanitizeSetting("consent_categories", ok)).toBe(ok);
		for (const bad of ["null", "", "{}"]) {
			expect(() => sanitizeSetting("consent_categories", bad), bad).toThrow(/Invalid value/);
		}
	});

	it("wallet_relevant_date must be ISO or blank", () => {
		expect(sanitizeSetting("wallet_relevant_date", "2026-10-07T18:00:00.000Z")).toBe(
			"2026-10-07T18:00:00.000Z",
		);
		expect(() => sanitizeSetting("wallet_relevant_date", "next friday")).toThrow();
	});

	it("wallet_locations rejects out-of-range coordinates", () => {
		expect(() =>
			sanitizeSetting("wallet_locations", '[{"latitude":1e999,"longitude":0}]'),
		).toThrow();
	});

	it("theme must have a shape the page can use", () => {
		for (const ok of ["", '{"preset":"ocean-blue","customColors":{"primary":"#112233"}}']) {
			expect(sanitizeSetting("theme", ok), ok).toBe(ok);
		}
		for (const bad of [
			'{"anything":1}',
			"null",
			"[]",
			"not json",
			'{"customColors":{"primary":"red"}}',
		]) {
			expect(() => sanitizeSetting("theme", bad), bad).toThrow(/Invalid value/);
		}
	});
});

describe("sanitizeSetting: unknown keys", () => {
	it("rejects Object.prototype names instead of treating them as registered", () => {
		for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
			expect(() => sanitizeSetting(key, "x"), key).toThrow(/Unknown setting/);
		}
	});
});

describe("sanitizeSetting: apiKey", () => {
	it("refuses a value carrying the secret mask (a mask glued to a pasted key)", () => {
		expect(() => sanitizeSetting("email_api_key", "re_live_abc••••••")).toThrow(/Invalid value/);
		expect(() => sanitizeSetting("email_api_key", "••••••")).toThrow(/Invalid value/);
		expect(sanitizeSetting("email_api_key", "re_live_abc")).toBe("re_live_abc");
	});
});

describe("sanitizeSetting: email services", () => {
	it("accepts the three services and the old names, nothing else", () => {
		for (const name of ["resend", "brevo", "cloudflare", "sendgrid", "mailgun", "smtp", "none", ""])
			expect(sanitizeSetting("email_provider", name), name).toBe(name);
		expect(() => sanitizeSetting("email_provider", "postmark")).toThrow(/Invalid value/);
	});

	it("takes only a whole Cloudflare account ID, because it goes into an address", () => {
		const id = "0123456789abcdef0123456789ABCDEF";
		for (const value of ["", id])
			expect(sanitizeSetting("cloudflare_account_id", value)).toBe(value);
		for (const value of [
			id.slice(1),
			`${id}0`,
			`${id.slice(1)}/`,
			`${id.slice(2)}..`,
			`${id.slice(1)}g`,
			`${id.slice(1)}\n`,
			`${id}\n`,
		])
			expect(() => sanitizeSetting("cloudflare_account_id", value), value).toThrow();
	});
});

describe("sanitizeSetting: site_language", () => {
	it("accepts BCP-47 tags and blank, rejects anything else", () => {
		for (const tag of ["", "en", "pt-BR", "zh-Hant-TW", "es-419"]) {
			expect(sanitizeSetting("site_language", tag), tag).toBe(tag);
		}
		for (const bad of ["english", "e", "en_US", "<script>", "en-"]) {
			expect(() => sanitizeSetting("site_language", bad), bad).toThrow(/Invalid value/);
		}
	});
});
