import {
	type BlockType,
	blockTypeSchema,
	EMBED_PROVIDER_MAP,
	EMBED_PROVIDERS,
	validateEmbedUrl as isValidEmbedUrl,
} from "@linkden/validators/blocks";
import type { LucideIcon } from "lucide-react";
import {
	AlignLeft,
	Code,
	Contact,
	Image,
	Link as LinkIcon,
	MapPin,
	Minus,
	Type,
	Users,
} from "lucide-react";

export type { BlockType };

/** In the order of the block picker: main content, structure, contact. */
export const BLOCK_TYPES: ReadonlyArray<{
	type: BlockType;
	label: string;
	icon: LucideIcon;
	description: string;
}> = [
	{ type: "link", label: "Link", icon: LinkIcon, description: "A button that opens a web page" },
	{ type: "image", label: "Image", icon: Image, description: "A picture, with a caption or link" },
	{
		type: "embed",
		label: "Embed",
		icon: Code,
		description: "A video, playlist or page from another site",
	},
	{ type: "header", label: "Heading", icon: Type, description: "A title for a group of blocks" },
	{ type: "text", label: "Text", icon: AlignLeft, description: "A short paragraph" },
	{ type: "divider", label: "Divider", icon: Minus, description: "A line, dots or empty space" },
	{
		type: "connect",
		label: "Contact form",
		icon: Users,
		description: "Visitors send you a message",
	},
	{
		type: "vcard",
		label: "Contact card",
		icon: Contact,
		description: "Visitors save your details to their phone",
	},
	{
		type: "location",
		label: "Location",
		icon: MapPin,
		description: "An address, with a map link if you want one",
	},
];

/** "Contact form" for `connect`. A retired type shows its stored name. */
export function blockTypeLabel(type: string): string {
	return BLOCK_TYPES.find((t) => t.type === type)?.label ?? type.replaceAll("_", " ");
}

// Config a freshly added block starts with (sent on create). An image or text
// block is valid while empty: the page skips it until it has a picture or words.
export const DEFAULT_BLOCK_CONFIG: Record<BlockType, object> = {
	link: {},
	header: {},
	embed: {},
	connect: {
		preset: "contact",
		buttonText: "Contact me",
		buttonEmoji: "",
		successMessage: "Thanks. Your message was sent.",
	},
	vcard: { buttonText: "Save contact", buttonEmoji: "" },
	location: { address: "", linkType: "none" },
	image: { src: "", alt: "", aspect: "16:9" },
	text: { body: "" },
	divider: { style: "line", size: "md" },
};

// Runtime sanity: BLOCK_TYPES must list every BlockType from the validator enum.
if (process.env.NODE_ENV !== "production") {
	const declared = new Set(BLOCK_TYPES.map((b) => b.type));
	for (const t of blockTypeSchema.options) {
		if (!declared.has(t)) throw new Error(`BLOCK_TYPES missing entry for "${t}"`);
	}
}

export interface Block {
	id: string;
	type: string;
	title: string | null;
	url: string | null;
	icon: string | null;
	embedType: string | null;
	embedUrl: string | null;
	socialIcons: string | null;
	isEnabled: boolean;
	position: number;
	status: "published" | "draft";
	scheduledStart: Date | null;
	scheduledEnd: Date | null;
	config: string | null;
	createdAt: Date;
	updatedAt: Date;
}

export function generateId() {
	return crypto.randomUUID();
}

// Editor metadata for the embed address field, derived from the shared provider
// registry so patterns and labels never drift from the public renderer.
export const EMBED_URL_PATTERNS: Record<
	string,
	{ pattern: RegExp; placeholder: string; label: string }
> = {
	...Object.fromEntries(
		EMBED_PROVIDERS.map((p) => [
			p.id,
			{ pattern: p.match, placeholder: p.placeholder, label: p.label },
		]),
	),
	custom: {
		pattern: /^https?:\/\//i,
		placeholder: "https://example.com/embed",
		label: "Custom",
	},
};

/**
 * Editor message for the shared provider check (`validateEmbedUrl` in
 * @linkden/validators), so the editor and the block schema can't drift into
 * two rules. A custom value that is no web address is left to the URL check,
 * which has the clearer message.
 */
export function validateEmbedUrl(type: string, url: string): string | null {
	if (!url || !type || isValidEmbedUrl(type, url)) return null;
	if (type === "custom") {
		return URL.canParse(url) ? "Use an https:// address for a custom embed" : null;
	}
	const provider = EMBED_PROVIDER_MAP[type];
	return provider
		? `That isn't a ${provider.label} link. Check it, or pick another service.`
		: null;
}

export function blockTypeIcon(type: string) {
	const found = BLOCK_TYPES.find((t) => t.type === type);
	return found ? found.icon : LinkIcon;
}

/** One tint for every block type: the icon already says which type it is. */
export const TYPE_CHIP = "bg-accent text-accent-foreground";
