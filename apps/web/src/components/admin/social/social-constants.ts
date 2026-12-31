import type { SocialCategory } from "@linkden/ui/social-brands";
import type { SocialSlug } from "@linkden/validators/social";

export const CATEGORY_LABELS: Record<SocialCategory, string> = {
	social: "Social media",
	messaging: "Messaging",
	developer: "Developer",
	business: "Business",
	content: "Content",
	music: "Music and audio",
	gaming: "Gaming",
};

/** Networks whose field asks for something other than a user name or a plain web address. */
export const ADDRESS_HELP: Partial<
	Record<SocialSlug, { label: string; what: string; example: string; hint: string }>
> = {
	bluesky: {
		label: "Handle or link",
		what: "your full handle",
		example: "ada.bsky.social",
		hint: "Use the whole handle, like ada.bsky.social.",
	},
	mastodon: {
		label: "Handle or web address",
		what: "your full handle",
		example: "@ada@mastodon.social",
		hint: "Use the whole handle, with your server.",
	},
	whatsapp: {
		label: "Phone number or link",
		what: "your phone number with the country code",
		example: "15551234567",
		hint: "Start with the country code, like +1 555 123 4567.",
	},
	discord: {
		label: "Invite code or link",
		what: "your invite code",
		example: "aBcD1234",
		hint: "Use the code from your invite link.",
	},
	stackoverflow: {
		label: "User number or link",
		what: "your user number and name",
		example: "12345/ada",
		hint: "Use the number and name from your profile address.",
	},
	applemusic: {
		label: "Artist number or link",
		what: "your artist number",
		example: "123456789",
		hint: "Use the number at the end of your artist address.",
	},
};
