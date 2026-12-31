import { socialBrandMap, socialBrands } from "@linkden/ui/social-brands";
import { SOCIAL_SITES } from "@linkden/validators/social";
import { describe, expect, it } from "vitest";
import { ADDRESS_HELP } from "../social-constants";
import {
	addressError,
	buildSocialUrl,
	extractSocialHandle,
	handleFromUrl,
	isWholeAddress,
	tidyAddress,
	toAddress,
} from "../social-url";

const X = "https://x.com/{}";
const TIKTOK = "https://tiktok.com/@{}";
const INSTAGRAM = "https://instagram.com/{}";
const TUMBLR = "https://{}.tumblr.com";
// biome-ignore lint/suspicious/noTemplateCurlyInString: literal placeholder token, not interpolation
const CASH = "https://cash.app/${}";

const WITH_NAMES = socialBrands.filter((b) => b.urlTemplate !== "{}");
function brand(slug: string) {
	const found = socialBrandMap.get(slug);
	if (!found) throw new Error(`No network: ${slug}`);
	return found;
}

describe("buildSocialUrl", () => {
	it("puts a typed handle into the template", () => {
		expect(buildSocialUrl("ada", X)).toBe("https://x.com/ada");
		expect(buildSocialUrl("  ada  ", X)).toBe("https://x.com/ada");
		expect(buildSocialUrl("ada", TUMBLR)).toBe("https://ada.tumblr.com");
	});

	it("never nests a pasted profile URL inside the template", () => {
		expect(buildSocialUrl("https://x.com/ada", X)).toBe("https://x.com/ada");
		expect(buildSocialUrl("http://www.x.com/ada/", X)).toBe("https://x.com/ada");
		expect(buildSocialUrl("https://www.instagram.com/ada", INSTAGRAM)).toBe(
			"https://instagram.com/ada",
		);
		expect(buildSocialUrl("https://ada.tumblr.com/", TUMBLR)).toBe("https://ada.tumblr.com");
	});

	it("keeps a pasted URL from another host as-is", () => {
		expect(buildSocialUrl("https://twitter.com/ada", X)).toBe("https://twitter.com/ada");
	});

	it("drops a leading @ (and the template's own sigil) from a handle", () => {
		expect(buildSocialUrl("@ada", TIKTOK)).toBe("https://tiktok.com/@ada");
		expect(buildSocialUrl("@ada", X)).toBe("https://x.com/ada");
		expect(buildSocialUrl("$ada", CASH)).toBe("https://cash.app/$ada");
		expect(buildSocialUrl("@", TIKTOK)).toBe("");
	});

	it("returns empty for an empty box and passes full-URL templates through", () => {
		expect(buildSocialUrl("", X)).toBe("");
		expect(buildSocialUrl(" https://example.com ", "{}")).toBe("https://example.com");
	});

	it("does not treat $ in a handle as a replacement pattern", () => {
		expect(buildSocialUrl("a$&b", X)).toBe("https://x.com/a$&b");
	});
});

describe("what is stored", () => {
	it.each(WITH_NAMES.map((b) => [b.slug, b] as const))(
		"takes every way to write a %s account, and refuses other addresses",
		(slug, b) => {
			const name = ADDRESS_HELP[slug]?.example ?? "ada";
			const good = b.urlTemplate.replace("{}", () => name);
			const { host } = new URL(good);
			const bare = good.replace("https://", "");
			const path = bare.slice(host.length);
			const site = new URL(b.urlTemplate.replace("{}", "x1x")).hostname.replace("x1x.", "");

			for (const input of [
				name,
				`@${name}`,
				` ${name} `,
				good,
				`${good}/`,
				`http://${bare}`,
				`https://www.${bare}`,
				bare,
				good.replace(host, host.toUpperCase()),
				`${good}?utm_source=x:y&si=1`,
				`${bare}/?utm_source=x`,
			]) {
				expect(toAddress(input, b.urlTemplate), input).toBe(good);
			}
			expect(addressError(good, b)).toBeUndefined();

			for (const input of [
				`https://${host}.example.org${path}`,
				`https://${host}@example.org${path}`,
				`https://user@${host}${path}`,
				`${host}@example.org${path}`,
				`user@${host}${path}`,
				`https://@${host}${path}?utm_source=x`,
				`https://${host}${path} b?utm_source=x`,
				`https://${site}.example.org/ada`,
				`https://${site}`,
				`https://${slug === "instagram" ? "github" : "instagram"}.com/ada`,
				`https://${host}/https://${host}/ada`,
				`javascript://${host}${path}`,
				"javascript:alert(1)",
				"data:text/html,x",
				"mailto:ada@example.com",
				"tel:+15551234567",
				"ada lovelace",
			]) {
				expect(addressError(toAddress(input, b.urlTemplate), b), input).toBeTruthy();
			}

			// The network's part of the address, without the name that follows it.
			const start = b.urlTemplate.startsWith("https://{}") ? "" : bare.slice(0, -name.length);
			for (const input of start
				? [
						start,
						`https://${start}`,
						`https://www.${start}`,
						`https://${start.replace(/\/$/, "")}`,
						`https://${start.toUpperCase()}/?a=1#b`,
						...(path === `/${name}` ? [] : [`https://uk.${start}`]),
					]
				: []) {
				expect(addressError(toAddress(input, b.urlTemplate), b), input).toContain(
					`This link opens ${b.name}, not your account. Enter `,
				);
			}
		},
	);

	it.each(socialBrands.filter((b) => b.urlTemplate === "{}").map((b) => [b.slug, b] as const))(
		"takes an own site for %s, and refuses another network or a look-alike",
		(slug, b) => {
			expect(addressError("https://example.com/you", b)).toBeUndefined();
			expect(addressError("https://instagram.com/ada", b)).toBe(
				`This link goes to Instagram. Enter your ${b.name} link.`,
			);
			for (const url of [
				"https://github.com.example.org/ada",
				"https://user@example.com/you",
				"javascript:alert(1)",
			]) {
				expect(addressError(toAddress(url, "{}"), b), `${slug} ${url}`).toBeTruthy();
			}
		},
	);

	it.each([
		["x", "https://twitter.com/ada"],
		["discord", "https://discord.com/invite/abc", "discord.com/invite/abc"],
		["discord", "https://discord.gg/ada", "ada"],
		["linkedin", "https://uk.linkedin.com/company/acme"],
		["facebook", "https://facebook.com/profile.php?id=1", "facebook.com/profile.php?id=1&fbclid=z"],
		["substack", "https://news.example.com"],
		["substack", "https://ada.substack.com", "Ada.substack.com?utm_source=x"],
		["bluesky", "https://bsky.app/profile/ada.dev", "@ada.dev"],
		["whatsapp", "https://wa.me/15551234567", "+1 (555) 123-4567"],
		["whatsapp", "https://wa.me/15551234567", "001 555 123 4567"],
		["whatsapp", "https://wa.me/15551234567?text=Hi", "wa.me/15551234567?text=Hi"],
		["whatsapp", "https://wa.me/15551234567", "https://wa.me/+15551234567"],
		["whatsapp", "https://wa.me/15551234567?text=Hi+1", "wa.me/+1-555-123-4567/?text=Hi+1"],
		[
			"whatsapp",
			"https://wa.me/15551234567?text=Meet/",
			"https://wa.me/15551234567/?text=Meet/&si=1",
		],
		["whatsapp", "https://wa.me/15551234567?text=a/?b/", "15551234567?text=a/?b/"],
		["whatsapp", "https://wa.me/message/ABC123"],
		["whatsapp", "https://wa.me/15551234567", "(1) 555 123 4567"],
		["whatsapp", "https://wa.me/4585551234", "+45 85 55 12 34"],
		["github", "https://github.com/ada?tab=a%20b#c/", "github.com/ada/?utm_source=x&tab=a%20b#c/"],
		["threads", "https://threads.net/@ada@mastodon.social", "@ada@mastodon.social"],
		["whatsapp", "https://wa.me/491711234567", "+49 (0) 171 1234567"],
		["whatsapp", "https://wa.me/442079460958", "+44 (0)20 7946 0958"],
		["whatsapp", "https://wa.me/442079460958", "(0044) (0)20 7946 0958"],
		["whatsapp", "https://wa.me/491711234567", "(+49) 171 1234567"],
		// Italy dials the 0 from abroad too.
		["whatsapp", "https://wa.me/390612345678", "+39 (0)6 1234 5678"],
		["signal", "https://signal.me/#p/+15551234567"],
		["telegram", "https://ada.t.me"],
		["medium", "https://ada.medium.com"],
		["applemusic", "https://music.apple.com/us/artist/ada/123456789"],
	])("%s: saves %s", (slug, address, input = address) => {
		const b = brand(slug);
		expect(toAddress(input, b.urlTemplate)).toBe(address);
		expect(addressError(address, b)).toBeUndefined();
	});

	it.each([
		[
			"whatsapp",
			"Enter your phone number with the country code, like 15551234567, or your WhatsApp link.",
		],
		[
			"stackoverflow",
			"Enter your user number and name, like 12345/ada, or your Stack Overflow link.",
		],
		["applemusic", "Enter your artist number, like 123456789, or your Apple Music link."],
	])("%s needs more than a name", (slug, message) => {
		const b = brand(slug);
		expect(addressError(toAddress("ada", b.urlTemplate), b)).toBe(message);
	});

	it.each([
		"(0) 171 1234567",
		"(0171) 1234567",
		"+49 (0171) 1234567",
		"https://wa.me/+49(0171)1234567",
		"+",
		"(0)",
		"(555) 123-4567",
		"(555)123-4567",
		"1234567",
	])("refuses the phone number %s, which reaches nobody from abroad", (input) => {
		const b = brand("whatsapp");
		expect(addressError(toAddress(input, b.urlTemplate), b)).toMatch(/^Enter your phone number/);
	});

	it.each(socialBrands.map((b) => [b.slug, b] as const))(
		"refuses the front page of %s, whatever follows it",
		(slug, b) => {
			for (const host of SOCIAL_SITES[slug].hosts) {
				for (const input of [
					`https://${host}/?a=1`,
					`https://www.${host}?a=1`,
					`${host}/?utm_source=x`,
					`https://${host}//`,
					...(slug === "signal" ? [] : [`https://${host}/#a`]),
				]) {
					expect(addressError(toAddress(input, b.urlTemplate), b), input).toContain(
						`This link opens ${b.name}, not your account. Enter `,
					);
				}
			}
		},
	);

	it("refuses the front page of a subdomain, and takes an account on one", () => {
		for (const [slug, front, account] of [
			["github", "https://gist.github.com/", "https://gist.github.com/ada"],
			["linkedin", "https://uk.linkedin.com", "https://uk.linkedin.com/in/ada"],
			["youtube", "https://m.youtube.com/?a=1", "https://m.youtube.com/@ada"],
		] as const) {
			const b = brand(slug);
			expect(addressError(front, b), front).toBe(
				`This link opens ${b.name}, not your account. Enter a username, like ada, or your ${b.name} link.`,
			);
			expect(addressError(account, b), account).toBeUndefined();
		}
	});

	it("says where a wrong link goes", () => {
		const github = brand("github");
		const how = "Enter a username, like ada, or your GitHub link.";
		expect(addressError("https://instagram.com/ada", github)).toBe(
			`This link goes to Instagram. ${how}`,
		);
		expect(addressError("https://github.com.example.org/ada", github)).toBe(
			`This link doesn't go to GitHub. ${how}`,
		);
		for (const input of [
			"https://user@github.com/ada",
			"https://@github.com/ada?utm_source=x",
			"github.com@example.org/ada",
			"github.com@example.org",
			"@github.com/ada",
			"user@github.com/ada",
		]) {
			const address = toAddress(input, github.urlTemplate);
			// Another site is the first thing to say.
			expect(addressError(address, github), input).toBe(
				input.includes("example.org")
					? `This link doesn't go to GitHub. ${how}`
					: "Take out the part before the @ in this link.",
			);
		}
	});

	it("completes the address of a network without user names", () => {
		expect(toAddress("mastodon.social/@ada", "{}")).toBe("https://mastodon.social/@ada");
		expect(tidyAddress(" mastodon.social/@ada", "{}")).toBe("https://mastodon.social/@ada");
		expect(tidyAddress("https://x.com/ada", X)).toBe("https://x.com/ada");
	});

	it("turns a whole Mastodon handle into its address, on Mastodon only", () => {
		const b = brand("mastodon");
		for (const [handle, address] of [
			["@ada@mastodon.social", "https://mastodon.social/@ada"],
			[" @a.b_c@social.example.org ", "https://social.example.org/@a.b_c"],
		] as const) {
			expect(toAddress(handle, "{}", "mastodon")).toBe(address);
			expect(tidyAddress(handle, "{}", "mastodon")).toBe(address);
			expect(addressError(address, b)).toBeUndefined();
		}
		expect(toAddress("@ada@mastodon.social", "{}", "signal")).toBe("@ada@mastodon.social");
		expect(addressError(toAddress("@ada@github.com", "{}", "mastodon"), b)).toBe(
			"This link goes to GitHub. Enter your Mastodon link.",
		);
	});

	it("asks for the whole Bluesky handle", () => {
		const b = brand("bluesky");
		for (const input of ["ada", "@ada", "https://bsky.app/profile/ada"]) {
			expect(addressError(toAddress(input, b.urlTemplate), b), input).toBe(
				"Enter your whole handle, like ada.bsky.social, or your Bluesky link.",
			);
		}
		for (const input of [
			"@ada.bsky.social",
			"ada.dev",
			"https://bsky.app/profile/did:plc:abc123",
			"https://ada.bsky.social",
		]) {
			expect(addressError(toAddress(input, b.urlTemplate), b), input).toBeUndefined();
		}
	});

	it("refuses what can't be an address, in the words of that field", () => {
		const username = (name: string) => `Enter a username, like ada, or your ${name} link.`;
		for (const input of ["", "@", "ada lovelace", "mailto:ada@example.com", "https:/x.com/ada"]) {
			expect(addressError(toAddress(input, X), brand("x"))).toBe(username("X"));
		}
		// Would otherwise point at the host "a".
		expect(addressError(toAddress("a/b", TUMBLR), brand("tumblr"))).toBe(username("Tumblr"));
		for (const input of ["", "ada", "mailto:ada@example.com", "https://a b.com"]) {
			expect(addressError(toAddress(input, "{}"), brand("signal"))).toBe(
				"Enter a web address, like https://example.com/you",
			);
		}
		for (const input of ["", "ada", "@ada", "@ada@localhost", "ada@gmail.com", "https://a b.com"]) {
			expect(addressError(toAddress(input, "{}", "mastodon"), brand("mastodon")), input).toBe(
				"Enter your whole handle, like @ada@mastodon.social, or your Mastodon link.",
			);
		}
		expect(addressError(toAddress("a".repeat(2100), X), brand("x"))).toBe(
			"Shorten this to 2,048 characters or fewer.",
		);
	});
});

describe("isWholeAddress", () => {
	it("tells an address from a name", () => {
		for (const input of ["github.com", "github.com/ada", "https://example.org"]) {
			expect(isWholeAddress(input, "https://github.com/{}"), input).toBe(true);
		}
		for (const input of ["", "ada", "ada.dev", "ada@mastodon.social"]) {
			expect(isWholeAddress(input, "https://github.com/{}"), input).toBe(false);
		}
	});

	it("takes every step of typing, on every network", () => {
		const typed = ["ada@mastodon.social", "https://hachyderm.io/@ada", "hachyderm.io/@ada?a=1#b"];
		const steps = typed.flatMap((text) => [...text].map((_, i) => text.slice(0, i + 1)));
		for (const { slug, urlTemplate } of socialBrands) {
			for (const step of steps) {
				const isWhole = isWholeAddress(step, urlTemplate);
				// A network without user names takes nothing but an address.
				if (urlTemplate === "{}") expect(isWhole, `${slug} ${step}`).toBe(true);
			}
		}
	});
});

describe("extractSocialHandle", () => {
	it("shows the handle for the canonical and the variant spellings", () => {
		expect(extractSocialHandle("https://x.com/ada", X)).toBe("ada");
		expect(extractSocialHandle("https://www.instagram.com/ada", INSTAGRAM)).toBe("ada");
		expect(extractSocialHandle("http://Instagram.com/ada/", INSTAGRAM)).toBe("ada");
		expect(extractSocialHandle("https://www.tiktok.com/@ada", TIKTOK)).toBe("ada");
		expect(extractSocialHandle("https://ada.tumblr.com/", TUMBLR)).toBe("ada");
	});

	it("drops a last slash, and never nests an address that is still being typed", () => {
		expect(buildSocialUrl("12345/", X)).toBe("https://x.com/12345");
		expect(extractSocialHandle(buildSocialUrl("https:/", X), X)).toBe("https:/");
	});

	it("shows a foreign or double-prefixed URL whole instead of hiding it", () => {
		expect(extractSocialHandle("https://twitter.com/ada", X)).toBe("https://twitter.com/ada");
		expect(extractSocialHandle("https://x.com/https://x.com/ada", X)).toBe(
			"https://x.com/https://x.com/ada",
		);
		expect(handleFromUrl("https://x.com/", X)).toBeNull();
	});
});
