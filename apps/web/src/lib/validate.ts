import { type BlockType, blockConfigSchemaFor, httpUrlSchema } from "@linkden/validators/blocks";
import { WEB_ADDRESS_TEXT, webAddressProblem } from "@linkden/validators/primitives";
import type { z } from "zod";

/** A fallback. A field with a label passes its own words, such as "Enter a title." */
const EMPTY = "Fill this in.";
const CHECK = "Check this value.";

/**
 * Rewrite zod's default issue text into something a non-developer can act on.
 * Custom messages set on a schema pass through untouched.
 */
export function friendlyMessage(message: string): string {
	if (message === "Invalid URL") return "Enter a web address, like https://example.com";
	if (message === "Invalid email address") {
		return "Enter an email address, like name@example.com";
	}
	if (message === "Expected a 6-digit hex color") {
		return "Enter a color code, like #0FACED, or pick a color with the square.";
	}
	const tooLong = message.match(/^Too big: expected string to have <=(\d+) characters/);
	if (tooLong)
		return `Shorten this to ${Number(tooLong[1]).toLocaleString("en-US")} characters or fewer.`;
	const tooShort = message.match(/^Too small: expected string to have >=(\d+) characters/);
	if (tooShort) return tooShort[1] === "1" ? EMPTY : `Use at least ${tooShort[1]} characters.`;
	if (/received undefined$/.test(message)) return EMPTY;
	// Zod's own words for everything else.
	if (/^(?:Invalid|Too big|Too small|Unrecognized)\b/.test(message)) return CHECK;
	return message;
}

/**
 * Run a zod schema against one field's value and return the first issue
 * message, or null when valid. Thin enough that no form library is needed —
 * callers pass it to `FormField` as `error`.
 */
export function fieldError(schema: z.ZodType, value: unknown): string | null {
	const result = schema.safeParse(value);
	if (result.success) return null;
	const first = result.error.issues[0];
	return first ? friendlyMessage(first.message) : CHECK;
}

/** First friendly error for each full dotted field path, including nested rows. */
export function schemaErrors(schema: z.ZodType, value: unknown): Record<string, string> {
	const result = schema.safeParse(value);
	if (result.success) return {};
	const errors: Record<string, string> = {};
	for (const issue of result.error.issues) {
		const key = issue.path.map(String).join(".") || "(root)";
		if (!(key in errors)) errors[key] = friendlyMessage(issue.message);
	}
	return errors;
}

/** Validate a parsed block config with the same schema its router uses. */
export function configErrors(type: BlockType, config: object): Record<string, string> {
	return schemaErrors(blockConfigSchemaFor(type), config);
}

/** Dotted host with a real ending, then an optional port, path, query or hash. Nothing else. */
const BARE_HOST =
	/^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+(?:xn--[a-z\d-]+|\p{L}{2,})(?::\d{1,5})?(?:[/?#]\S*)?$/iu;

/**
 * Trims, and adds `https://` to a bare host such as `example.com/me`. Anything
 * with a scheme, a space or another shape stays as typed, so validation still
 * refuses it.
 */
export function normalizeUrl(value: string): string {
	const url = value.trim();
	return BARE_HOST.test(url) ? `https://${url}` : url;
}

/** Why an address typed now can't be a link's; undefined when it can. Takes what `normalizeUrl` gives. */
export function linkAddressError(url: string): string | undefined {
	const problem = webAddressProblem(url);
	return fieldError(httpUrlSchema, url) ?? (problem ? WEB_ADDRESS_TEXT[problem] : undefined);
}

/** `#AABBCC` from `#abc`, `abc`, `#aabbcc` or `aabbcc`; null for blank or anything else. */
export function normalizeHex(value: string): string | null {
	const digits = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim())?.[1];
	if (!digits) return null;
	const full = digits.length === 3 ? digits.replace(/./g, "$&$&") : digits;
	return `#${full.toUpperCase()}`;
}
