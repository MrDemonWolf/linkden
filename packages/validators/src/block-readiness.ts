import { getEmbedSrc } from "./embed";
import { httpUrlSchema, imageUrlSchema, withoutLogin } from "./primitives";
import { hasVcardContent, safeParseVcardData } from "./vcard";

export type MissingPart = "address" | "media" | "image" | "text" | "title" | "place" | "contact";

export interface BlockReadinessInput {
	type: string;
	title: string | null;
	url: string | null;
	embedType: string | null;
	embedUrl: string | null;
	config: string | null;
}

/** Stored config as the renderers read it: unvalidated, and empty when it isn't a JSON object. */
function readConfig(json: string | null): Record<string, unknown> {
	if (!json) return {};
	try {
		const value: unknown = JSON.parse(json);
		return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

const hasText = (value: unknown) => typeof value === "string" && value.trim() !== "";

/**
 * What a block still needs before visitors can use it, or null when it is ready.
 * The builder shows it, and blocks.publishAll skips a draft that isn't ready.
 * Contact forms, dividers and retired types never need anything.
 */
export function missingPart(block: BlockReadinessInput): MissingPart | null {
	const config = readConfig(block.config);
	switch (block.type) {
		case "link":
			return httpUrlSchema.safeParse(block.url).success ? null : "address";
		case "embed":
			// As visitors get it: a sign-in name saved before the address rule is left out.
			return getEmbedSrc(block.embedType, block.embedUrl && withoutLogin(block.embedUrl))
				? null
				: "media";
		case "image":
			return imageUrlSchema.safeParse(config.src).success ? null : "image";
		case "text":
			return hasText(config.body) ? null : "text";
		case "header":
			return hasText(block.title) ? null : "title";
		case "location":
			return hasText(config.address) || hasText(block.title) ? null : "place";
		case "vcard":
			return hasVcardContent(safeParseVcardData(block.config)) ? null : "contact";
		default:
			return null;
	}
}
