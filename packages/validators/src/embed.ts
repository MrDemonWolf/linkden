// ─── Embed providers ────────────────────────────────────────────────────────
// One registry for every supported embed provider: the URL it accepts, its
// editor placeholder/label, and how to rewrite a user URL into a safe embed
// src. Shared by the public renderer, the admin editor, and server validation
// so the three can never drift. Zod-free on purpose: the public page's embed
// block imports it, and must not pull zod into the page bundle.

export interface EmbedProvider {
	id: string;
	label: string;
	placeholder: string;
	/** Loose editor hint only. Whether a URL is accepted is `validateEmbedUrl`. */
	match: RegExp;
	/** Rewrite a parsed http(s) URL to an embeddable src (null if it has no player). */
	toEmbedSrc: (url: URL) => string | null;
}

/** The host itself or a subdomain of it, never a substring of the URL. */
const isHost = (url: URL, host: string) =>
	url.hostname === host || url.hostname.endsWith(`.${host}`);

const pathSegments = (url: URL) => url.pathname.split("/").filter(Boolean);

function youtubeId(url: URL): string | null | undefined {
	const [first, second] = pathSegments(url);
	if (isHost(url, "youtu.be")) return first;
	if (!isHost(url, "youtube.com") && !isHost(url, "youtube-nocookie.com")) return null;
	if (first === "watch") return url.searchParams.get("v");
	return first && ["embed", "shorts", "live"].includes(first) ? second : null;
}

export const EMBED_PROVIDERS: EmbedProvider[] = [
	{
		id: "youtube",
		label: "YouTube",
		placeholder: "https://youtube.com/watch?v=dQw4w9WgXcQ",
		match: /(?:youtube\.com\/(?:watch|embed)|youtu\.be\/)/i,
		toEmbedSrc(url) {
			// Only the leading id: pasted links often carry junk after it (`ID?si=x`, `ID&t=3`).
			const id = youtubeId(url)?.match(/^[A-Za-z0-9_-]+/)?.[0];
			// /embed/videoseries and /embed/live_stream name a player, not a video:
			// without the query they carry there is nothing to play.
			if (!id || id === "videoseries" || id === "live_stream") return null;
			return `https://www.youtube-nocookie.com/embed/${id}`;
		},
	},
	{
		id: "spotify",
		label: "Spotify",
		placeholder: "https://open.spotify.com/track/...",
		match: /open\.spotify\.com\//i,
		toEmbedSrc(url) {
			if (url.hostname !== "open.spotify.com") return null;
			// Share links may start with a language (/intl-de/) and/or /embed/;
			// anything after the id is ignored.
			const m = url.pathname.match(
				/^(?:\/intl-[a-z-]+)?(?:\/embed)?\/(track|album|playlist|episode|show|artist)\/([a-zA-Z0-9]+)/,
			);
			return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
		},
	},
	{
		id: "soundcloud",
		label: "SoundCloud",
		placeholder: "https://soundcloud.com/artist/track",
		match: /soundcloud\.com\//i,
		toEmbedSrc(url) {
			if (!isHost(url, "soundcloud.com") || pathSegments(url).length === 0) return null;
			return `https://w.soundcloud.com/player/?url=${encodeURIComponent(url.href)}&auto_play=false&visual=true`;
		},
	},
];

/** Without a prototype, so a stored type like "constructor" finds nothing. */
export const EMBED_PROVIDER_MAP: Record<string, EmbedProvider> = Object.assign(
	Object.create(null),
	Object.fromEntries(EMBED_PROVIDERS.map((p) => [p.id, p])),
);

/** True when the URL has a player to show, so a URL that saves is one that renders. */
export function validateEmbedUrl(embedType: string, url: string): boolean {
	return getEmbedSrc(embedType, url) !== null;
}

/**
 * Convert a stored embed URL into a safe iframe src. Known providers are
 * checked by host and rewritten to their official embed endpoints;
 * custom/unknown types must be https:, blocking javascript:/data:/http:.
 * They get the parsed address: a browser would resolve stored text like
 * `https:a.test/x` against the page.
 */
export function getEmbedSrc(embedType: string | null, embedUrl: string | null): string | null {
	if (!embedUrl) return null;
	let url: URL;
	try {
		url = new URL(embedUrl);
	} catch {
		return null;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return null;
	if (url.username || url.password) return null;
	const provider = embedType ? EMBED_PROVIDER_MAP[embedType] : undefined;
	if (provider) return provider.toEmbedSrc(url);
	return url.protocol === "https:" ? url.href : null;
}
