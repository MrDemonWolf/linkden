import { z } from "zod";
import "./zod-config";
import { UPLOADED_IMAGE_PATH } from "./upload-path";

export { UPLOADED_IMAGE_PATH };

// ─── Shared primitives ──────────────────────────────────────────────────────
// Kept in their own module so blocks.ts and vcard.ts can both import them
// without a circular dependency (blocks derives the vcard block config from
// vcardDataSchema, and vcard needs the URL primitive).

const MAX_URL_LENGTH = 2048;

export const httpUrlSchema = z.url({ protocol: /^https?$/ }).max(MAX_URL_LENGTH);

/** An image field: an uploaded image's path, or an external http(s) URL. */
export const imageUrlSchema = z.union([
	httpUrlSchema,
	z.string().max(MAX_URL_LENGTH).regex(UPLOADED_IMAGE_PATH),
]);

/** Empty string means "cleared" — the admin sends "" when a field is blanked. */
export const blankable = <T extends z.ZodType>(schema: T) => schema.optional().or(z.literal(""));

export type WebAddressProblem = "login" | "shape";

export const WEB_ADDRESS_TEXT: Record<WebAddressProblem, string> = {
	login: "Take out the part before the @ in this link.",
	shape: "Enter a web address, like https://example.com",
};

/** Why an address can't be a block's link; null when it can. For text typed now, never for a stored row. */
export function webAddressProblem(url: string): WebAddressProblem | null {
	const site = /^https?:\/\/([^/?#\\]*)/i.exec(url)?.[1];
	let host: string;
	try {
		host = new URL(url).hostname;
	} catch {
		return "shape";
	}
	// A host of "https" is one address glued to another: https://https://example.com
	// Chrome keeps a "%20" in a host that every other parser refuses.
	if (!site || /[\s\p{Cc}\\]/u.test(url) || /^https?$/i.test(host) || host.includes("%")) {
		return "shape";
	}
	return site.includes("@") ? "login" : null;
}

/** The address visitors may see. The same text when nothing is wrong with it. */
export function withoutLogin(url: string): string {
	if (webAddressProblem(url) === null) return url;
	try {
		const clean = new URL(url);
		clean.username = "";
		clean.password = "";
		// In https://https://user:secret@example.com the login is part of the path.
		return clean.href.replace(/^((?:https?:?\/+){2,})[^/?#]*@/i, "$1");
	} catch {
		return url;
	}
}
