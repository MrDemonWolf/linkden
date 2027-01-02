import { describe, expect, it } from "vitest";
import { EMBED_PROVIDER_MAP, getEmbedSrc, validateEmbedUrl } from "../blocks";

describe("validateEmbedUrl", () => {
	it("accepts matching provider URLs", () => {
		expect(validateEmbedUrl("youtube", "https://youtube.com/watch?v=abc")).toBe(true);
		expect(validateEmbedUrl("spotify", "https://open.spotify.com/track/x")).toBe(true);
		expect(validateEmbedUrl("soundcloud", "https://soundcloud.com/a/b")).toBe(true);
	});
	it("rejects mismatched provider URLs", () => {
		expect(validateEmbedUrl("youtube", "https://vimeo.com/1")).toBe(false);
	});
	it("custom accepts https only", () => {
		expect(validateEmbedUrl("custom", "https://example.com")).toBe(true);
		expect(validateEmbedUrl("custom", "http://example.com")).toBe(false);
		expect(validateEmbedUrl("custom", "ftp://example.com")).toBe(false);
	});
});

describe("getEmbedSrc", () => {
	it("rewrites YouTube to nocookie embed", () => {
		expect(getEmbedSrc("youtube", "https://youtube.com/watch?v=dQw4w9WgXcQ")).toBe(
			"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
		);
		expect(getEmbedSrc("youtube", "https://youtu.be/dQw4w9WgXcQ")).toBe(
			"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
		);
	});
	it("rewrites Spotify to embed path", () => {
		expect(getEmbedSrc("spotify", "https://open.spotify.com/track/abc123")).toBe(
			"https://open.spotify.com/embed/track/abc123",
		);
	});
	it("wraps SoundCloud in the player URL", () => {
		expect(getEmbedSrc("soundcloud", "https://soundcloud.com/a/b")).toContain(
			"w.soundcloud.com/player",
		);
	});
	it("blocks non-https custom embeds (XSS/scheme injection)", () => {
		expect(getEmbedSrc("custom", "javascript:alert(1)")).toBeNull();
		expect(getEmbedSrc("custom", "http://example.com")).toBeNull();
		expect(getEmbedSrc("custom", "https://example.com/e")).toBe("https://example.com/e");
	});
	it("returns null for missing url", () => {
		expect(getEmbedSrc("youtube", null)).toBeNull();
	});
});

describe("a stored type that is no service", () => {
	it.each(["constructor", "__proto__", "toString", "vimeo"])("%s counts as custom", (type) => {
		expect(EMBED_PROVIDER_MAP[type]).toBeUndefined();
		expect(getEmbedSrc(type, "https://a.test/e")).toBe("https://a.test/e");
		expect(getEmbedSrc(type, "http://a.test/e")).toBeNull();
	});
});

describe("a URL is accepted exactly when it has a player", () => {
	const youtube = "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ";
	const spotify = "https://open.spotify.com/embed";
	it.each([
		["youtube", "https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ", youtube],
		["youtube", "https://m.youtube.com/watch?v=dQw4w9WgXcQ", youtube],
		["youtube", "http://youtube.com/watch?v=dQw4w9WgXcQ", youtube],
		["youtube", "https://www.youtube.com/embed/dQw4w9WgXcQ", youtube],
		["youtube", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", youtube],
		["youtube", "https://youtube.com/shorts/dQw4w9WgXcQ", youtube],
		["youtube", "https://youtube.com/live/dQw4w9WgXcQ?si=x", youtube],
		["youtube", "https://youtu.be/dQw4w9WgXcQ?t=3", youtube],
		// Pasted with trailing junk: the leading id still plays.
		["youtube", "https://youtube.com/watch?v=dQw4w9WgXcQ?si=abc", youtube],
		["youtube", "https://youtube.com/watch?v=dQw4w9WgXcQ/", youtube],
		["youtube", "https://youtu.be/dQw4w9WgXcQ&t=3", youtube],
		["youtube", "https://www.youtu.be/dQw4w9WgXcQ", youtube],
		["youtube", "https://notyoutu.be/dQw4w9WgXcQ", null],
		["youtube", "https://youtube.com/embed/videoseries&list=PL1", null],
		["youtube", "https://youtube.com/watch", null],
		["youtube", "https://youtube.com/@ada", null],
		["youtube", "https://www.youtube.com/embed/videoseries?list=PL1", null],
		["youtube", "https://evil.example/youtube.com/watch?v=dQw4w9WgXcQ", null],
		["youtube", "https://notyoutube.com/watch?v=dQw4w9WgXcQ", null],
		["youtube", "https://youtube.com@evil.example/watch?v=dQw4w9WgXcQ", null],
		["youtube", "https://user:pw@youtube.com/watch?v=dQw4w9WgXcQ", null],
		["youtube", "not a url", null],
		["spotify", "https://open.spotify.com/intl-de/track/abc123?si=x", `${spotify}/track/abc123`],
		["spotify", "https://open.spotify.com/show/abc123", `${spotify}/show/abc123`],
		["spotify", "https://open.spotify.com/embed/artist/abc123", `${spotify}/artist/abc123`],
		["spotify", "https://open.spotify.com/track/abc123/foo", `${spotify}/track/abc123`],
		["spotify", "https://open.spotify.com/track/abc123&si=x", `${spotify}/track/abc123`],
		["spotify", "https://open.spotify.com/", null],
		["spotify", "https://evil.example/open.spotify.com/track/abc123", null],
		[
			"soundcloud",
			"https://m.soundcloud.com/a/b",
			"https://w.soundcloud.com/player/?url=https%3A%2F%2Fm.soundcloud.com%2Fa%2Fb&auto_play=false&visual=true",
		],
		["soundcloud", "https://soundcloud.com/", null],
		["soundcloud", "https://evil.example/?soundcloud.com/a/b", null],
		["custom", "https://example.com/e", "https://example.com/e"],
		// Older rows: a browser would resolve these against the page, so the parsed address is used.
		["custom", "https:player.example.com/embed/1", "https://player.example.com/embed/1"],
		["custom", "https:/player.example.com/e", "https://player.example.com/e"],
		["custom", " https://example.com/e ", "https://example.com/e"],
		["custom", "http://example.com/e", null],
		["custom", "javascript:alert(1)", null],
	])("%s: %s", (type, url, src) => {
		expect(getEmbedSrc(type, url)).toBe(src);
		expect(validateEmbedUrl(type, url)).toBe(src !== null);
	});
});
