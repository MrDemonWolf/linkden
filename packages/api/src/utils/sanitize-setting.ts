import { hexColorSchema } from "@linkden/validators/blocks";
import { imageUrlSchema } from "@linkden/validators/primitives";
import {
	getSettingMeta,
	MAX_SETTING_VALUE_LENGTH,
	SECRET_MASK,
	type SettingMeta,
} from "@linkden/validators/settings-registry";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { splitSender } from "./email";
import { stripHtml } from "./sanitize";

// Empty values are allowed; anything else follows the same rule as block
// images: an http(s) URL or an uploaded image's path.
function isValidUrl(url: string): boolean {
	return !url || imageUrlSchema.safeParse(url).success;
}

/** `address` or `Name <address>`, the two forms the settings form allows. */
function isValidSender(value: string): boolean {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: a header value must not hold any
	if (/[\x00-\x1f\x7f]/.test(value)) return false;
	return z.email().safeParse(splitSender(value).email).success;
}

function sanitizeCss(css: string): string {
	// Strip known CSS injection vectors.
	// Note: regex-based CSS sanitization has inherent limitations.
	// Consider a proper CSS parser (e.g. csstree) for stricter validation in the future.
	// Escapes go first so they can't hide a keyword from the rules after them.
	// Repeats until stable, like stripHtml, so removing one part can't build another.
	let out = css;
	let prev: string;
	do {
		prev = out;
		out = out
			// An escaped ASCII character could hide a keyword, so it goes, but the space
			// that ends it stays to keep words apart. Any other is stored as itself.
			.replace(/\\([0-9a-f]{1,6})(\r\n|[ \t\r\n\f])?/gi, (_, hex: string, end = "") => {
				const code = Number.parseInt(hex, 16);
				const isText = code >= 0x80 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
				return isText ? String.fromCodePoint(code) : end;
			})
			.replace(/\\([g-z])/gi, "$1") // `\m` means `m`; `\:` in class names stays
			.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
			// Only the tags that end or start code. `<` is also CSS: `@media (width < 600px)`.
			.replace(/<\/?(?:style|script)\b[^>]*>/gi, "")
			.replace(/expression\s*\(/gi, "")
			.replace(/url\s*\(\s*['"]?\s*javascript:/gi, "url(")
			.replace(/@import\b/gi, "/* import blocked */")
			.replace(/url\s*\(\s*['"]?\s*data:/gi, "url(/* data: blocked */")
			.replace(/behavior\s*:/gi, "")
			.replace(/-moz-binding\s*:/gi, "");
	} while (out !== prev);
	return out;
}

const bad = (message: string) => new TRPCError({ code: "BAD_REQUEST", message });

/** Shared registry gate for settings, wallet, vCard and backup writes. */
export function sanitizeSetting(key: string, value: string): string {
	const meta = getSettingMeta(key);
	if (!meta) throw bad(`Unknown setting: ${key}`);
	// text/apiKey clamp to maxLength; every other bounded kind rejects overflow.
	const clamps = meta.kind === "text" || meta.kind === "apiKey";
	if (meta.maxLength && !clamps && value.length > meta.maxLength) {
		throw bad(`${key} exceeds ${meta.maxLength} characters`);
	}
	switch (meta.kind) {
		case "text": {
			const text = stripHtml(value).slice(0, meta.maxLength ?? MAX_SETTING_VALUE_LENGTH);
			// Only spaces is empty, so the page's fallback shows instead of a blank.
			return text.trim() ? text : "";
		}
		case "url":
			if (value && (value.length > 2048 || !isValidUrl(value))) throw bad(`Invalid URL for ${key}`);
			return value;
		case "color":
			if (value && !hexColorSchema.safeParse(value).success)
				throw bad(`Invalid color for ${key}: must be #RRGGBB`);
			return value;
		case "css":
			return sanitizeCss(value);
		case "timezone":
			if (value === "") return value; // empty = UTC (analytics buckets unset as UTC)
			// Validate by construction, not list membership: on workerd/V8,
			// Intl.supportedValuesOf only lists ICU canonical ids and leaves out
			// UTC, Asia/Kolkata, Europe/Kyiv, … which the formatter accepts.
			try {
				new Intl.DateTimeFormat("en-US", { timeZone: value });
			} catch {
				throw bad(`Invalid timezone: ${value}`);
			}
			return value;
		case "emailFrom":
			if (value && !isValidSender(value)) throw bad("Invalid email address for email_from");
			return value;
		case "apiKey":
			// No real key contains the mask character: a mask glued to a pasted
			// key (from any client, or a backup) must never be stored.
			if (value.includes(SECRET_MASK[0] as string)) throw bad(`Invalid value for ${key}`);
			// Trimmed, so a key of only spaces is no key.
			return (
				value
					// biome-ignore lint/suspicious/noControlCharactersInRegex: intentionally strips control characters
					.replace(/[\x00-\x1f\x7f]/g, "")
					.trim()
					.slice(0, meta.maxLength ?? 512)
			);
		case "boolean":
			if (value !== "true" && value !== "false") throw bad(`${key} must be "true" or "false"`);
			return value;
		case "enum":
			if (value && !meta.values.includes(value)) throw bad(`Invalid value for ${key}: ${value}`);
			return value;
		case "opaque":
			if (meta.validate && !meta.validate(value)) throw bad(`Invalid value for ${key}`);
			return value;
		default: {
			const unhandled: never = meta;
			throw bad(`Unknown setting: ${key} (${(unhandled as SettingMeta).kind})`);
		}
	}
}
