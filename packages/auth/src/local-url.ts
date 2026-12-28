// The package's one loopback rule, used by the dev-login gate and the auth-secret
// check. "Local" means plain http on a loopback host: what `bun dev` uses.
// Anything else (https, a tunnel hostname, a custom domain) counts as deployed.

export const LOOPBACK_AUTHORITY = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

/** Reject URL parser conveniences such as userinfo, encoded and numeric host aliases. */
export function localHttpURL(value: string | undefined | null): URL | null {
	if (!value || /[\s\p{Cc}\\]/u.test(value)) return null;
	const authority = /^http:\/\/([^/?#]+)/i.exec(value)?.[1];
	if (!authority || !LOOPBACK_AUTHORITY.test(authority)) return null;
	try {
		const url = new URL(value);
		return url.protocol === "http:" ? url : null;
	} catch {
		return null;
	}
}
