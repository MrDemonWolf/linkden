import { describe, expect, it } from "vitest";
import { type BlockReadinessInput, missingPart } from "../block-readiness";
import { blockTypeSchema } from "../blocks";

const block = (type: string, fields: Partial<BlockReadinessInput> = {}): BlockReadinessInput => ({
	type,
	title: null,
	url: null,
	embedType: null,
	embedUrl: null,
	config: null,
	...fields,
});
const config = (value: unknown) => ({ config: JSON.stringify(value) });

describe("missingPart", () => {
	it.each([
		["link", { url: "https://example.com" }],
		["embed", { embedType: "youtube", embedUrl: "https://youtu.be/dQw4w9WgXcQ" }],
		["embed", { embedType: "custom", embedUrl: "https://example.com/widget" }],
		["embed", { embedType: "youtube", embedUrl: "https://user:secret@youtu.be/dQw4w9WgXcQ" }],
		["image", config({ src: "/api/images/block_image/1.png" })],
		["image", config({ src: "https://example.com/a.png" })],
		["text", config({ body: "Hello" })],
		["header", { title: "Talks" }],
		["location", config({ address: "1 Main St" })],
		["location", { title: "The studio" }],
		["vcard", config({ email: "ada@example.com" })],
	])("finds a finished %s block ready", (type, fields) => {
		expect(missingPart(block(type, fields))).toBeNull();
	});

	it.each([
		["link", "address", {}],
		["link", "address", { title: "Portfolio", url: "" }],
		["link", "address", { url: "javascript:alert(1)" }],
		["embed", "media", {}],
		["embed", "media", { embedType: "youtube", embedUrl: "https://youtube.com/@ada" }],
		["embed", "media", { embedType: "custom", embedUrl: "http://example.com" }],
		["image", "image", {}],
		["image", "image", config({ src: "", alt: "A cat" })],
		["text", "text", {}],
		["text", "text", config({ body: " \n" })],
		["header", "title", { title: "  " }],
		["location", "place", config({ address: " ", linkType: "google" })],
		["vcard", "contact", config({ nickname: "Ada" })],
	] as const)("says what an unfinished %s block needs: %s", (type, part, fields) => {
		expect(missingPart(block(type, fields))).toBe(part);
	});

	// These two render without any owner input, so they have no unfinished state.
	it.each(["connect", "divider"])("never holds back a %s block", (type) => {
		expect(missingPart(block(type))).toBeNull();
		expect(missingPart(block(type, { title: "", ...config({}) }))).toBeNull();
	});

	it("has a rule for every block type that can be blank", () => {
		const blank = blockTypeSchema.options.filter((type) => missingPart(block(type)) === null);
		expect(blank.sort()).toEqual(["connect", "divider"]);
	});

	it("treats unreadable config as empty and ignores retired types", () => {
		for (const bad of ["{", "null", "[]", '"text"'])
			expect(missingPart(block("text", { config: bad }))).toBe("text");
		expect(missingPart(block("social_icons"))).toBeNull();
	});
});
