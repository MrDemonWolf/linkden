import { type SocialBrand, socialBrandMap } from "@linkden/ui/social-brands";
import { httpUrlSchema } from "@linkden/validators/primitives";
import { SOCIAL_SITES, socialAddressProblem } from "@linkden/validators/social";
import { getPrefix, getSuffix, isFullUrlTemplate } from "@/lib/social-url-utils";
import { fieldError, normalizeUrl } from "@/lib/validate";
import { ADDRESS_HELP } from "./social-constants";

// Networks with a user name in the address store `prefix + handle + suffix` from
// the brand's `urlTemplate` (e.g. "https://x.com/{}"). People type or paste a
// name, an "@name" or a whole address, so both directions have to recognise the
// same profile written a few different ways. The Add dialog and the rows share
// these helpers. A template of "{}" is a network that needs the full address.
// Which addresses a network accepts is one rule, `socialAddressProblem` in
// @linkden/validators/social, which the server uses too. It has to see what the person
// typed, so nothing here rewrites an address before it: only the parts a share button
// added and slashes at the end of the path go. What else stands after a "?" or "#" stays.
// Only `addressError` also refuses a name that can't stand in front of tumblr.com,
// substack.com or bandcamp.com, such as an accented one.

const SCHEME = /^https?:\/\//i;
const SCHEME_WWW = /^https?:\/\/(?:www\.)?/i;
/** "mailto:", "javascript:" and the like: never a user name. */
const ANY_SCHEME = /^[a-z][a-z\d+.-]*:/i;
/** What sharing buttons add to an address. Anything else after the "?" can matter. */
const TRACKING =
	/^(?:utm_.*|fbclid|gclid|dclid|msclkid|mc_[ce]id|igshid|igsh|si|trk|mibextid|ref_src|ref_url)$/i;

/** Without the slashes that end the path. One behind a "?" or "#" belongs to the text there. */
const withoutLastSlash = (value: string) => value.replace(/^([^?#]*?)\/+(?=[?#]|$)/, "$1");

/** A handle is non-empty and never a URL in its own right. */
function isHandle(value: string): boolean {
	return value !== "" && !value.includes("://");
}

/**
 * The handle inside `url` for `template`, or null when `url` is not a profile
 * URL of that network. Accepts http/https, a leading `www.`, any host casing
 * and a trailing slash.
 */
export function handleFromUrl(url: string, template: string): string | null {
	if (!url || isFullUrlTemplate(template) || !SCHEME.test(url)) return null;
	const prefix = getPrefix(template).replace(SCHEME_WWW, "");
	const suffix = getSuffix(template);
	// A template that is only a scheme would match every URL.
	if (!prefix && !suffix) return null;
	const bareUrl = url.replace(SCHEME_WWW, "");
	if (!bareUrl.toLowerCase().startsWith(prefix.toLowerCase())) return null;
	let handle = withoutLastSlash(bareUrl.slice(prefix.length));
	if (suffix) {
		if (!handle.toLowerCase().endsWith(suffix.toLowerCase())) return null;
		handle = handle.slice(0, handle.length - suffix.length);
	}
	return isHandle(handle) ? handle : null;
}

/**
 * What the username box shows for a stored URL: the handle when the URL belongs
 * to this network, otherwise the whole URL, so a foreign or malformed value is
 * visible instead of hiding behind the prefix.
 */
export function extractSocialHandle(url: string, template: string): string {
	if (!url || isFullUrlTemplate(template)) return url;
	return handleFromUrl(url, template) ?? url;
}

/**
 * A phone number as people write it, "+1 (555) 123-4567", in the digits WhatsApp takes.
 * Anything else stays as it is, for `addressError` to judge.
 */
function phoneDigits(text: string): string {
	if (!/^[\s(]*\+?[\d\s().-]+$/.test(text) || !/\d/.test(text)) return text;
	// "(555) 123-4567" is a US number as it is dialed at home: an area code, no country code.
	if (/^\(\s*[2-9]\d\d\s*\)\D*(?:\d\D*){7}$/.test(text)) return text;
	const digits = (part: string) => part.replace(/\D/g, "").replace(/^00(?=\d)/, "");
	const [, before = "", after = ""] = /^(\D*\d[^(]*)(\(\s*0[\s\S]*)$/.exec(text) ?? [];
	const country = digits(before);
	// A 0 in brackets after the country code is dialed only inside the country. Italy keeps it.
	if (!country || country === "39") return digits(text);
	const rest = after.replace(/^\(\s*0\s*\)/, "");
	// In "+49 (0171)" the 0 can be part of the number, so that is not guessed.
	return rest.startsWith("(") ? text : country + rest.replace(/\D/g, "");
}

/** A name in front of the host reads the same in capitals, so it is stored in small letters. */
function fill(template: string, handle: string): string {
	const prefix = getPrefix(template);
	const suffix = getSuffix(template);
	if (prefix === "https://wa.me/") return prefix + handle.replace(/^[^?#]+/, phoneDigits);
	return `${prefix}${suffix ? handle.toLowerCase() : handle}${suffix}`;
}

/** The host in the template: "github.com", or "tumblr.com" where the name comes first. */
const hostOf = (template: string) =>
	getSuffix(template).replace(/^\./, "") || new URL(getPrefix(template)).hostname;

/** True for the network's own host and what stands in front of it. */
function isOwnHost(host: string, template: string): boolean {
	const own = hostOf(template);
	return host.toLowerCase() === own || host.toLowerCase().endsWith(`.${own}`);
}

/**
 * True for "github.com@example.org/ada" and "me@github.com/ada": an address with a sign-in
 * name, for the rule to refuse. "@ada", "ada@mastodon.social" and "@ada@mastodon.social"
 * are names, so without a path only the network's own host before the "@" counts.
 */
function hasLogin(value: string, template: string): boolean {
	const [, login = "", host = "", rest] = /^([^/?#]*)@([^/?#@]+)([/?#][\s\S]*)?$/.exec(value) ?? [];
	if (normalizeUrl(host) === host) return false;
	if (rest === undefined) return isOwnHost(login, template);
	return login === "" ? isOwnHost(host, template) : !login.startsWith("@");
}

/** The address itself when `value` is one, with "https://" added to "github.com/ada". */
function pastedAddress(value: string, template: string): string | null {
	if (SCHEME.test(value)) return value;
	if (hasLogin(value, template)) return `https://${value}`;
	const full = normalizeUrl(value);
	if (full === value) return null;
	// "ada.dev" can be a user name, so a host alone counts only when it is this network's.
	return /[/?#]/.test(value) || isOwnHost(value, template) ? full : null;
}

/**
 * True when what was typed is read as a whole address, not as a name on this network.
 * A template of "{}" has no host to compare with, and takes nothing but an address.
 */
export const isWholeAddress = (input: string, template: string) =>
	isFullUrlTemplate(template) || pastedAddress(input.trim(), template) !== null;

/** Cuts the pairs out of the text: `URL` would also encode a space and drop an empty login. */
function withoutTracking(address: string): string {
	const [, start = "", query, end = ""] = /^([^?#]*)\?([^#]*)([\s\S]*)$/.exec(address) ?? [];
	if (query === undefined) return address;
	const pairs = query.split("&");
	const kept = pairs.filter((pair) => !TRACKING.test(pair.split("=", 1)[0] ?? ""));
	if (kept.length === pairs.length) return address;
	return `${start}${kept.length > 0 ? `?${kept.join("&")}` : ""}${end}`;
}

/**
 * The URL to store for what was typed or pasted. A pasted profile URL of this
 * network is reduced to its handle and rebuilt canonically, without what a share
 * button added; any other address is kept as it is, for `addressError` to judge.
 * A leading "@" (and the template's own sigil, e.g. cash.app's "$") is dropped
 * from a bare handle so "@ada" never becomes ".../@@ada".
 */
export function buildSocialUrl(input: string, template: string): string {
	const value = input.trim();
	if (!value || isFullUrlTemplate(template)) return value;
	const prefix = getPrefix(template);

	const pasted = pastedAddress(value, template);
	if (pasted !== null) {
		const address = withoutTracking(pasted);
		const handle = handleFromUrl(address, template);
		return handle === null ? address : fill(template, handle);
	}
	if (ANY_SCHEME.test(value)) return value;

	let handle = withoutLastSlash(value.replace(/^@+/, ""));
	if (prefix.endsWith("$")) handle = handle.replace(/^\$+/, "");
	return handle ? fill(template, handle) : "";
}

/** "@ada@mastodon.social": the name, then the server it lives on. */
const MASTODON_HANDLE = /^@([\w.-]+)@([a-z\d-]+(?:\.[a-z\d-]+)+)$/i;

/** The address for a network without a template, where Mastodon also takes a handle. */
const wholeAddress = (text: string, slug?: SocialBrand["slug"]) =>
	normalizeUrl(slug === "mastodon" ? text.trim().replace(MASTODON_HANDLE, "https://$2/@$1") : text);

/** The address that will be stored for what was typed, for either kind of network. */
export function toAddress(input: string, template: string, slug?: SocialBrand["slug"]): string {
	return isFullUrlTemplate(template) ? wholeAddress(input, slug) : buildSocialUrl(input, template);
}

/** What leaving a field and Save do to its address. Only a full address has anything to tidy. */
export function tidyAddress(url: string, template: string, slug?: SocialBrand["slug"]): string {
	return isFullUrlTemplate(template) ? wholeAddress(url, slug) : url;
}

/** What stands between the host and the name: "/u" in "https://reddit.com/u/". */
const beforeName = (prefix: string) => new URL(prefix).pathname.replace(/\/+$/, "").toLowerCase();

/** True when a refused address stops before the account: "tiktok.com/?a=1", "reddit.com/u/". */
function stopsBeforeAccount(url: string, slug: SocialBrand["slug"], template: string): boolean {
	const { hostname, pathname } = new URL(url);
	const { hosts, nameInFront } = SOCIAL_SITES[slug];
	const host = hostname.replace(/^www\./, "");
	// "ada.dev.tumblr.com" has a name, only not one that works.
	if (!hosts.some((own) => host === own || (!nameInFront && host.endsWith(`.${own}`))))
		return false;
	const path = pathname.replace(/\/+$/, "").toLowerCase();
	const prefix = getPrefix(template);
	return path === "" || (!nameInFront && !!prefix && path === beforeName(prefix));
}

/** Why an address can't be stored, in the words shown at its field; undefined when it can. */
export function addressError(
	url: string,
	brand: Pick<SocialBrand, "slug" | "name" | "urlTemplate">,
): string | undefined {
	const { slug, name, urlTemplate } = brand;
	const isFullUrl = isFullUrlTemplate(urlTemplate);
	const help = ADDRESS_HELP[slug];
	const expected =
		isFullUrl && !help
			? "Enter a web address, like https://example.com/you"
			: `Enter ${help?.what ?? "a username"}, like ${help?.example ?? "ada"}, or your ${name} link.`;
	const shape = fieldError(httpUrlSchema, url);
	if (shape) return shape.startsWith("Shorten") ? shape : expected;
	// In "ada.tumblr.com" the name is a host: "a/b" would point at the host "a".
	const suffix = getSuffix(urlTemplate);
	const label = suffix && url.endsWith(suffix) ? handleFromUrl(url, urlTemplate) : null;
	if (label !== null && !/^[\w-]+$/.test(label)) return expected;

	const problem = socialAddressProblem(slug, url);
	if (!problem) return undefined;
	const how = isFullUrl ? `Enter your ${name} link.` : expected;
	if (problem.kind === "account") {
		return stopsBeforeAccount(url, slug, urlTemplate)
			? `This link opens ${name}, not your account. ${how}`
			: expected;
	}
	if (problem.kind === "login") return "Take out the part before the @ in this link.";
	const other = problem.other && socialBrandMap.get(problem.other)?.name;
	const goes = other ? `This link goes to ${other}.` : `This link doesn't go to ${name}.`;
	return `${goes} ${how}`;
}
