import { describe, expect, it } from "vitest";
import { generateVCardString, type VcardData, vcardDataSchema } from "../vcard";

describe("vcardDataSchema", () => {
	it("accepts a full record", () => {
		const r = vcardDataSchema.parse({
			fullName: "Ada Lovelace",
			email: "ada@example.com",
			workEmail: "ada@work.example.com",
			phone: "+1 555 0100",
			photo: "https://cdn.example.com/ada.png",
			urls: [{ label: "Site", url: "https://ada.dev" }],
		});
		expect(r.urls?.[0]?.url).toBe("https://ada.dev");
	});

	it("accepts an empty object and blank emails/urls", () => {
		expect(vcardDataSchema.safeParse({}).success).toBe(true);
		expect(vcardDataSchema.safeParse({ email: "", photo: "" }).success).toBe(true);
		expect(vcardDataSchema.safeParse({ urls: [{ label: "", url: "" }] }).success).toBe(true);
	});

	it("rejects a malformed email", () => {
		expect(vcardDataSchema.safeParse({ email: "not-an-email" }).success).toBe(false);
		expect(vcardDataSchema.safeParse({ workEmail: "ada@" }).success).toBe(false);
	});

	it("rejects non-http urls", () => {
		expect(vcardDataSchema.safeParse({ photo: "javascript:alert(1)" }).success).toBe(false);
		expect(vcardDataSchema.safeParse({ urls: [{ label: "x", url: "nope" }] }).success).toBe(false);
	});

	it("bounds every text field", () => {
		expect(vcardDataSchema.safeParse({ fullName: "x".repeat(101) }).success).toBe(false);
		expect(vcardDataSchema.safeParse({ phone: "1".repeat(41) }).success).toBe(false);
		expect(vcardDataSchema.safeParse({ address: "x".repeat(301) }).success).toBe(false);
		expect(
			vcardDataSchema.safeParse({ urls: Array(21).fill({ label: "a", url: "" }) }).success,
		).toBe(false);
	});
});

describe("generateVCardString display name", () => {
	it.each<[string, VcardData, string]>([
		["the full name", { fullName: "Ada Lovelace", org: "Acme" }, "FN:Ada Lovelace"],
		["a phone number alone", { phone: "+1 555 0100" }, "FN:+1 555 0100"],
		["an organization, escaped", { org: "Acme, Inc" }, "FN:Acme\\, Inc"],
		["the email when the name is blank", { fullName: "  ", email: "a@b.co" }, "FN:a@b.co"],
		["a placeholder for an empty card", {}, "FN:Contact"],
	])("always writes one FN line: %s", (_name, data, expected) => {
		const lines = generateVCardString(data).split("\r\n");
		expect(lines.filter((line) => line.startsWith("FN:"))).toEqual([expected]);
	});

	it("does not split an organization into family and given names", () => {
		expect(generateVCardString({ org: "Acme Tools" })).toContain("\r\nN:;;;;\r\n");
	});
});

describe("generateVCardString addresses", () => {
	it("leaves the sign-in part of a stored link and photo out of the file", () => {
		const card = generateVCardString({
			photo: "https://user:secret@cdn.example.com/ada.png",
			urls: [
				{ label: "Site", url: "https://user:secret@example.com/x" },
				{ label: "Blog", url: "https://ada.dev" },
			],
		});
		const lines = card.split("\r\n");
		expect(lines).toContain("PHOTO;VALUE=uri:https://cdn.example.com/ada.png");
		expect(lines).toContain("URL;TYPE=Site:https://example.com/x");
		expect(lines).toContain("URL;TYPE=Blog:https://ada.dev");
		expect(card).not.toContain("secret");
	});
});
