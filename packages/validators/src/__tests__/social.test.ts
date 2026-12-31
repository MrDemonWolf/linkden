import { describe, expect, it } from "vitest";
import { socialBrands } from "../../../ui/src/social-brands";
import {
	SOCIAL_SITES,
	SOCIAL_SLUGS,
	type SocialSlug,
	socialAddressProblem,
	socialNetworkUpdateSchema,
	updateSocialSchema,
} from "../social";

describe("social validators", () => {
	it("slug list matches the ui brand catalogue exactly", () => {
		expect([...SOCIAL_SLUGS].sort()).toEqual(socialBrands.map((b) => b.slug).sort());
	});

	it("accepts a known slug with an http(s) url", () => {
		const r = socialNetworkUpdateSchema.parse({
			slug: "github",
			url: "https://github.com/ada",
			isActive: true,
		});
		expect(r.slug).toBe("github");
	});

	it("accepts an empty url (clears the network)", () => {
		expect(
			socialNetworkUpdateSchema.safeParse({ slug: "github", url: "", isActive: false }).success,
		).toBe(true);
	});

	it("rejects an unknown slug", () => {
		expect(
			socialNetworkUpdateSchema.safeParse({ slug: "myspace", url: "https://x.y", isActive: true })
				.success,
		).toBe(false);
	});

	it("rejects non-http urls", () => {
		for (const url of ["javascript:alert(1)", "ftp://x.y/z", "not a url"]) {
			expect(
				socialNetworkUpdateSchema.safeParse({ slug: "github", url, isActive: true }).success,
				url,
			).toBe(false);
		}
	});

	it("reads the plain list and the object with an order as the same shape", () => {
		const row = { slug: "github" as const, url: "https://github.com/a", isActive: true };
		expect(updateSocialSchema.parse([row])).toEqual({ changes: [row] });
		expect(updateSocialSchema.parse({ changes: [row], order: ["x", "github"] })).toEqual({
			changes: [row],
			order: ["x", "github"],
		});
	});

	it("refuses a repeated or unknown slug in the order", () => {
		const repeated = updateSocialSchema.safeParse({ changes: [], order: ["x", "x"] });
		expect(repeated.error?.issues[0]?.message).toBe("Each network can be listed once");
		expect(updateSocialSchema.safeParse({ changes: [], order: ["myspace"] }).success).toBe(false);
	});

	it("caps the bulk payload at the number of known networks", () => {
		const row = { slug: "github", url: "https://github.com/a", isActive: true };
		expect(updateSocialSchema.safeParse(Array(SOCIAL_SLUGS.length + 1).fill(row)).success).toBe(
			false,
		);
	});
});

describe("socialAddressProblem", () => {
	const accounts: Partial<Record<SocialSlug, string>> = {
		bluesky: "ada.bsky.social",
		whatsapp: "15551234567",
		discord: "aBcD1234",
		stackoverflow: "12345/ada",
		applemusic: "123456789",
	};

	it.each(SOCIAL_SLUGS)("%s: takes its own accounts, not its front page or other sites", (slug) => {
		const template = socialBrands.find((brand) => brand.slug === slug)!.urlTemplate;
		const account =
			template === "{}"
				? "https://example.com/you"
				: template.replace("{}", accounts[slug] ?? "ada");
		expect(socialAddressProblem(slug, account)).toBeNull();
		const start = template.split("{}")[0]!;
		for (const bare of start.length > "https://".length ? [start, start.replace(/\/$/, "")] : [])
			expect(socialAddressProblem(slug, bare), bare).toEqual({ kind: "account" });
		for (const host of SOCIAL_SITES[slug].hosts) {
			for (const front of [
				`https://${host}`,
				`https://www.${host}/`,
				`https://${host}/?a=1`,
				`https://${host}//`,
			])
				expect(socialAddressProblem(slug, front), front).toEqual({ kind: "account" });
			expect(socialAddressProblem(slug, `https://${host}.example.org/ada`), host).toEqual({
				kind: "site",
			});
			expect(socialAddressProblem(slug, `https://ada@${host}/x`), host).toEqual({ kind: "login" });
		}
		const other = slug === "instagram" ? "github" : "instagram";
		expect(socialAddressProblem(slug, `https://${other}.com/ada`)).toEqual({ kind: "site", other });
	});

	it("lists no site under two networks", () => {
		const hosts = Object.values(SOCIAL_SITES).flatMap((site) => site.hosts);
		expect(new Set(hosts).size).toBe(hosts.length);
	});

	it.each([
		["a space", "https://github.com/ada lovelace", "account"],
		["a backslash", "https://github.com\\ada", "account"],
		["a login", "https://ada:pw@github.com/ada", "login"],
		["an empty login", "https://@github.com/ada", "login"],
		["a second address inside", "https://github.com/https://github.com/ada", "account"],
		["one slash", "https:/github.com/ada", "account"],
	])("refuses an address publishing would refuse or that is not whole: %s", (_, url, kind) => {
		expect(socialAddressProblem("github", url)).toEqual({ kind });
	});

	it("does not take lnkd.in for LinkedIn", () => {
		expect(socialAddressProblem("linkedin", "https://lnkd.in/abc")).toEqual({ kind: "site" });
	});

	it.each<[SocialSlug, string, "site" | "account" | null]>([
		["x", "https://twitter.com/ada", null],
		["facebook", "https://facebook.com/profile.php?id=1", null],
		["linkedin", "https://uk.linkedin.com/company/a", null],
		["behance", "https://be.net/ada", null],
		["gitlab", "https://gitlab.gnome.org/ada", null],
		["signal", "https://signal.me/#p/+15551234567", null],
		["youtube", "https://youtube.com/#a", "account"],
		// A subdomain's front page is nobody's account, unless a name can stand there.
		["github", "https://gist.github.com/", "account"],
		["linkedin", "https://uk.linkedin.com", "account"],
		["youtube", "https://m.youtube.com/?a=1", "account"],
		["github", "https://gist.github.com/ada", null],
		["linkedin", "https://uk.linkedin.com/in/ada", null],
		["telegram", "https://ada.t.me/", null],
		["bluesky", "https://ada.bsky.social", null],
		["bluesky", "https://bsky.app/profile/ada", "account"],
		["bluesky", "https://bsky.app/profile/ada.bsky.social", null],
		["bluesky", "https://bsky.app/profile/ada.dev/post/3k", null],
		["bluesky", "https://bsky.app/profile/did:plc:abc123", null],
		["reddit", "https://pics.reddit.com/", null],
		["facebook", "https://ada.facebook.com/", null],
		["medium", "https://ada.medium.com/", null],
		["slack", "https://acme.slack.com/", null],
		["tumblr", "https://ada.dev.tumblr.com", "account"],
		["substack", "https://ada.dev.substack.com/p/hi", "account"],
		["bandcamp", "https://ada.dev.bandcamp.com", "account"],
		["tumblr", "https://www.ada.tumblr.com/?a=1", null],
		["tumblr", "https://www.tumblr.com/ada", null],
		["substack", "https://news.ada.co.uk", null],
		["mastodon", "https://localhost/@ada", "account"],
		["github", "https://github.com./ada", "site"],
		["discord", "https://discord.com/invite/abc", null],
		["discord", "https://discord.gg/ada%231234", "account"],
		["whatsapp", "https://wa.me/ada", "account"],
		["whatsapp", "https://wa.me/message/ABC123", null],
		["whatsapp", "https://wa.me/1234567", "account"],
		["whatsapp", "https://wa.me/155512345678", "account"],
		["whatsapp", "https://wa.me/12125551234", null],
		["whatsapp", "https://wa.me/6834001", null],
		["whatsapp", "https://wa.me/4585551234", null],
		["whatsapp", "https://wa.me/15551234567?text=hi", null],
		["stackoverflow", "https://stackoverflow.com/users/ada", "account"],
		["stackoverflow", "https://stackoverflow.com/users/12345", null],
		["applemusic", "https://music.apple.com/artist/ada", "account"],
		["applemusic", "https://music.apple.com/us/artist/ada/123", null],
	])("%s: %s", (slug, url, kind) => {
		expect(socialAddressProblem(slug, url)?.kind ?? null).toBe(kind);
	});
});
