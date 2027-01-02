import { validateEmbedUrl as isValidEmbedUrl } from "@linkden/validators/blocks";
import { describe, expect, it } from "vitest";
import { BLOCK_TYPES, DEFAULT_BLOCK_CONFIG, validateEmbedUrl } from "../builder-constants";

describe("editor validateEmbedUrl", () => {
	it("follows the shared provider rule and names the provider", () => {
		const wrong = "https://vimeo.com/123";
		expect(isValidEmbedUrl("youtube", wrong)).toBe(false);
		expect(validateEmbedUrl("youtube", wrong)).toBe(
			"That isn't a YouTube link. Check it, or choose another service.",
		);
		expect(validateEmbedUrl("youtube", "https://www.youtube.com/watch?v=abc123")).toBeNull();
	});

	it("asks for https on a custom embed, as the server does", () => {
		expect(validateEmbedUrl("custom", "http://example.com/widget")).toBe(
			"Use an https:// address for a custom embed.",
		);
		expect(validateEmbedUrl("custom", "https://example.com/widget")).toBeNull();
	});

	it("leaves other custom values and empty fields to the URL check", () => {
		expect(validateEmbedUrl("custom", "not a url")).toBeNull();
		expect(validateEmbedUrl("youtube", "")).toBeNull();
		expect(validateEmbedUrl("", "https://vimeo.com/123")).toBeNull();
	});
});

describe("block types", () => {
	it("lists them in the order of the picker", () => {
		expect(BLOCK_TYPES.map((t) => t.label)).toEqual([
			"Link",
			"Image",
			"Embed",
			"Heading",
			"Text",
			"Divider",
			"Contact form",
			"Contact card",
			"Location",
		]);
	});

	it("starts a text block empty, so it can't go on the page with sample words", () => {
		expect(DEFAULT_BLOCK_CONFIG.text).toEqual({ body: "" });
	});
});
