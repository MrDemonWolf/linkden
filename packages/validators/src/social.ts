import { z } from "zod";
import { httpUrlSchema } from "./blocks";

// ─── Social networks ─────────────────────────────────────────────────────────
// The slug list is the single source of truth for which networks exist; the
// brand catalogue in packages/ui/src/social-brands.ts is typed against it, so
// adding a network means adding the slug here and the brand entry there.

export const SOCIAL_SLUGS = [
	// Social
	"facebook",
	"x",
	"instagram",
	"linkedin",
	"tiktok",
	"snapchat",
	"pinterest",
	"tumblr",
	"reddit",
	"threads",
	"mastodon",
	"bluesky",
	// Messaging
	"discord",
	"telegram",
	"whatsapp",
	"signal",
	"slack",
	// Content
	"youtube",
	"twitch",
	"medium",
	"substack",
	"wordpress",
	"blogger",
	// Developer
	"github",
	"gitlab",
	"devto",
	"hashnode",
	"codepen",
	"stackoverflow",
	"npm",
	// Business
	"patreon",
	"kofi",
	"buymeacoffee",
	"cashapp",
	"venmo",
	"paypal",
	"gumroad",
	"shopify",
	"etsy",
	// Music
	"spotify",
	"soundcloud",
	"bandcamp",
	"applemusic",
	"deezer",
	"tidal",
	// Gaming
	"steam",
	"playstation",
	"xbox",
	"epicgames",
	"roblox",
	// Design / productivity
	"dribbble",
	"behance",
	"figma",
	"notion",
] as const;

export type SocialSlug = (typeof SOCIAL_SLUGS)[number];

export const socialSlugSchema = z.enum(SOCIAL_SLUGS);

interface SocialSite {
	/** The network's own sites. A subdomain of one counts too. */
	hosts: readonly string[];
	/** People also reach it on a domain of their own, so only another network's site is wrong. */
	ownDomain?: true;
	/** The account's name is the one part in front of the site, so it can't hold a dot. */
	nameInFront?: true;
	/**
	 * A name can stand in front of the site (ada.t.me), so a subdomain's front page can be
	 * an account. Networks with `ownDomain` are read that way without this.
	 */
	subdomains?: true;
	/** What must follow `at` where a plain name is not an account. */
	path?: { at: string; rule: RegExp };
}
const any = (...hosts: string[]): SocialSite => ({ hosts, ownDomain: true });
const on = (...hosts: string[]): SocialSite => ({ hosts });
/** A short link counts only when it can lead nowhere but to that network (so not lnkd.in). */
export const SOCIAL_SITES: Record<SocialSlug, SocialSite> = {
	facebook: { ...on("facebook.com", "fb.com", "fb.me"), subdomains: true },
	x: on("x.com", "twitter.com"),
	instagram: on("instagram.com", "instagr.am", "ig.me"),
	linkedin: on("linkedin.com"),
	tiktok: on("tiktok.com"),
	snapchat: on("snapchat.com"),
	pinterest: on(
		"pinterest.com",
		"pin.it",
		"pinterest.at",
		"pinterest.ca",
		"pinterest.ch",
		"pinterest.cl",
		"pinterest.co.kr",
		"pinterest.co.uk",
		"pinterest.com.au",
		"pinterest.com.mx",
		"pinterest.de",
		"pinterest.dk",
		"pinterest.es",
		"pinterest.fr",
		"pinterest.ie",
		"pinterest.it",
		"pinterest.jp",
		"pinterest.nz",
		"pinterest.ph",
		"pinterest.pt",
		"pinterest.se",
	),
	tumblr: { ...any("tumblr.com"), nameInFront: true },
	reddit: { ...on("reddit.com", "redd.it"), subdomains: true },
	threads: on("threads.net", "threads.com"),
	mastodon: any("mastodon.social"),
	bluesky: {
		...on("bsky.app", "bsky.social"),
		subdomains: true,
		// A handle is a whole domain name. "ada" alone is nobody's.
		path: {
			at: "bsky.app/profile/",
			rule: /^(?:[a-z\d-]+(?:\.[a-z\d-]+)+|did:[a-z]+:[\w.:-]+)(?:\/.*)?$/i,
		},
	},
	discord: {
		hosts: ["discord.gg", "discord.com", "discordapp.com"],
		path: { at: "discord.gg/", rule: /^[\w-]+\/?$/ },
	},
	telegram: { ...on("t.me", "telegram.me"), subdomains: true },
	whatsapp: {
		hosts: ["wa.me", "whatsapp.com"],
		// A number that starts with 1 (US, Canada, the Caribbean) always has ten digits after it.
		path: {
			at: "wa.me/",
			rule: /^(?:1[2-9]\d{9}|[2-9]\d{6,14}|(?:message|qr|c|channel)\/[^/]+)\/?$/,
		},
	},
	signal: any("signal.me", "signal.group"),
	slack: any("slack.com"),
	youtube: on("youtube.com", "youtu.be"),
	twitch: on("twitch.tv"),
	medium: any("medium.com"),
	substack: { ...any("substack.com"), nameInFront: true },
	wordpress: any("wordpress.com"),
	blogger: any("blogger.com", "blogspot.com"),
	github: on("github.com"),
	gitlab: any("gitlab.com"),
	devto: on("dev.to"),
	hashnode: any("hashnode.com", "hashnode.dev"),
	codepen: on("codepen.io"),
	stackoverflow: {
		hosts: ["stackoverflow.com"],
		path: { at: "stackoverflow.com/users/", rule: /^\d+(?:\/.*)?$/ },
	},
	npm: any("npmjs.com"),
	patreon: on("patreon.com"),
	kofi: on("ko-fi.com"),
	buymeacoffee: on("buymeacoffee.com"),
	cashapp: on("cash.app"),
	venmo: on("venmo.com"),
	paypal: on("paypal.me", "paypal.com"),
	gumroad: any("gumroad.com"),
	shopify: any("myshopify.com", "shopify.com"),
	etsy: any("etsy.com"),
	spotify: on("open.spotify.com", "spotify.com", "spotify.link", "spoti.fi"),
	soundcloud: on("soundcloud.com"),
	bandcamp: { ...any("bandcamp.com"), nameInFront: true },
	applemusic: {
		hosts: ["music.apple.com", "itunes.apple.com", "apple.co"],
		path: { at: "music.apple.com/artist/", rule: /^(?:[^/]+\/)?(?:id)?\d+\/?$/ },
	},
	deezer: any("deezer.com"),
	tidal: any("tidal.com"),
	steam: on("steamcommunity.com", "steampowered.com", "s.team"),
	playstation: any("playstation.com"),
	xbox: any("xbox.com"),
	epicgames: any("epicgames.com"),
	roblox: any("roblox.com"),
	dribbble: on("dribbble.com"),
	behance: on("behance.net", "be.net"),
	figma: on("figma.com"),
	notion: any("notion.so", "notion.site", "notion.com"),
};
/** The path in front of the account's name. On its own it is nobody's account. */
const BEFORE_NAME: Partial<Record<SocialSlug, string>> = {
	linkedin: "/in",
	tiktok: "/@",
	snapchat: "/add",
	reddit: "/u",
	threads: "/@",
	bluesky: "/profile",
	youtube: "/@",
	medium: "/@",
	hashnode: "/@",
	stackoverflow: "/users",
	cashapp: "/$",
	spotify: "/user",
	applemusic: "/artist",
	steam: "/id",
	figma: "/@",
};
const SITES = Object.entries(SOCIAL_SITES) as [SocialSlug, SocialSite][];
const isOn = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

export type SocialAddressProblem =
	{ kind: "site"; other?: SocialSlug } | { kind: "login" } | { kind: "account" };

/**
 * Why an address can't stand behind a network's icon; null when it can. Call it with an
 * address `httpUrlSchema` accepts. `account` also covers what isn't written as one address:
 * a space, "https:/a.com", a second "https://" in the path, or the network's front page.
 * It is not part of the schema below: a restore keeps addresses saved before the rule.
 */
export function socialAddressProblem(slug: SocialSlug, url: string): SocialAddressProblem | null {
	const { hostname, pathname, hash, username, password } = new URL(url);
	const { hosts, ownDomain, nameInFront, subdomains, path } = SOCIAL_SITES[slug];
	const isWhole = /^https?:\/\/(?![^?#]*:\/\/)/i.test(url) && !/[\s\p{Cc}\\]/u.test(url);
	if (!isWhole || !hostname.includes(".")) return { kind: "account" };
	if (!hosts.some((site) => isOn(hostname, site))) {
		const other = SITES.find(([, { hosts: theirs }]) =>
			theirs.some((site) => isOn(hostname, site)),
		);
		if (other) return { kind: "site", other: other[0] };
		// `github.com.example.org` only looks like GitHub.
		const isLookAlike = SITES.some(([, { hosts: theirs }]) =>
			theirs.some((site) => `.${hostname}.`.includes(`.${site}.`)),
		);
		if (!ownDomain || isLookAlike) return { kind: "site" };
	}
	// Publishing refuses an empty login ("https://@github.com/ada") too.
	if (username || password || /^https?:\/\/[^/?#]*@/i.test(url)) return { kind: "login" };
	const host = hostname.replace(/^www\./, "");
	// A front page is nobody's account, on gist.github.com too. Signal keeps the account after the "#".
	const isNobodys = hosts.includes(host) || !(ownDomain || subdomains);
	if (isNobodys && /^\/+$/.test(pathname) && (!hash || slug !== "signal"))
		return { kind: "account" };
	if (pathname.replace(/\/+$/, "").toLowerCase() === BEFORE_NAME[slug]) return { kind: "account" };
	// "ada.dev.tumblr.com" leads nowhere. On a domain of their own the dots are fine.
	if (nameInFront && hosts.some((site) => isOn(host.split(".").slice(2).join("."), site)))
		return { kind: "account" };
	const rest = `${host}${pathname}`;
	if (path && rest.startsWith(path.at) && !path.rule.test(rest.slice(path.at.length)))
		return { kind: "account" };
	return null;
}

/** One row of social.updateBulk — an empty url clears the network. */
export const socialNetworkUpdateSchema = z.object({
	slug: socialSlugSchema,
	url: httpUrlSchema.or(z.literal("")),
	isActive: z.boolean(),
});

const socialChangesSchema = z.array(socialNetworkUpdateSchema).max(SOCIAL_SLUGS.length);
const socialUpdateSchema = z.object({
	changes: socialChangesSchema,
	/** The networks in page order. Ones with no saved row are ignored. */
	order: z
		.array(socialSlugSchema)
		.max(SOCIAL_SLUGS.length)
		.refine((slugs) => new Set(slugs).size === slugs.length, "Each network can be listed once")
		.optional(),
});

/**
 * Input of social.updateBulk: the changed rows, or `{ changes, order? }`. Both
 * parse to the second form (not a union, which would hide a row's own error).
 */
export const updateSocialSchema = z.preprocess(
	(value) => (Array.isArray(value) ? { changes: value } : value),
	socialUpdateSchema,
) as unknown as z.ZodType<
	z.output<typeof socialUpdateSchema>,
	z.input<typeof socialChangesSchema> | z.input<typeof socialUpdateSchema>
>;

export type SocialNetworkUpdate = z.infer<typeof socialNetworkUpdateSchema>;
