/**
 * Defence in depth for the public renderers: stored block URLs are validated
 * on write (httpUrlSchema), but the page renders rows verbatim, so anything
 * that is not http(s) is dropped here rather than emitted as an href/src.
 */
import { UPLOADED_IMAGE_PATH } from "@linkden/validators/upload-path";

/**
 * Returns the parsed address, not the stored text: a browser resolves text like
 * `https:a.test/x` against the page, which is a different place from the one
 * checked here. A sign-in name or password in the address is left out: the page
 * must not print it.
 */
export function safeHttpUrl(value: unknown): string | null {
	if (typeof value !== "string" || !value) return null;
	try {
		const url = new URL(value);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		url.username = "";
		url.password = "";
		return url.href;
	} catch {
		return null;
	}
}

/**
 * An image `src`: an uploaded image's origin-relative path, else an http(s)
 * URL. A legacy absolute upload URL (stored before uploads were saved as
 * paths, on whatever origin the API had then) is reduced to its path so it
 * loads from this site's origin.
 */
export function safeImageSrc(value: unknown): string | null {
	if (typeof value !== "string" || !value) return null;
	if (UPLOADED_IMAGE_PATH.test(value)) return value;
	const url = safeHttpUrl(value);
	if (!url) return null;
	const { pathname, search, hash } = new URL(url);
	return UPLOADED_IMAGE_PATH.test(pathname) && !search && !hash ? pathname : url;
}
