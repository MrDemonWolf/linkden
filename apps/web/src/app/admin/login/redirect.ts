import { isPublicAdminRoute } from "@/lib/admin-routes";

const FALLBACK = "/admin";
const SETUP = "/admin/setup";
const INBOX = "/admin/inbox";
const MESSAGE_ID = /^[A-Za-z0-9-]{1,100}$/;

/**
 * Where to land after sign-in. `?from=` holds the page that was asked for; accept
 * it only when it is a plain in-app admin path (no scheme, no protocol-relative
 * `//host`, no backslash tricks, no query or fragment), so the login page can
 * never become an open redirect. One query is allowed: the Inbox message an email
 * links to, in exactly the shape `signInFrom` writes.
 */
export function safeAdminRedirect(from: string | null | undefined): string {
	if (!from) return FALLBACK;
	const message = from.startsWith(`${INBOX}?message=`)
		? from.slice(`${INBOX}?message=`.length)
		: null;
	if (message !== null) return MESSAGE_ID.test(message) ? from : FALLBACK;
	if (!/^\/admin(?:\/[A-Za-z0-9_-]+)*\/?$/.test(from)) return FALLBACK;
	const path = from.endsWith("/") ? from.slice(0, -1) : from;
	// Setup sends a signed-in owner on by itself. The other public admin pages
	// (login, reset-password) would bounce a freshly signed-in admin back out.
	if (path !== SETUP && isPublicAdminRoute(path)) return FALLBACK;
	return path;
}

/** The `from` value for a page: its path, plus the Inbox message it was opened with. */
export function signInFrom(pathname: string, search: URLSearchParams): string {
	const message = pathname === INBOX ? search.get("message") : null;
	return message && MESSAGE_ID.test(message) ? `${INBOX}?message=${message}` : pathname;
}

/** Reads `?from=` from the current URL (client only). */
export function postLoginTarget(): string {
	if (typeof window === "undefined") return FALLBACK;
	return safeAdminRedirect(new URLSearchParams(window.location.search).get("from"));
}

/**
 * A full load, so nothing from before the sign-in is kept, and in place of the
 * sign-in page, so Back does not lead to it.
 */
export function openEditor(target: string): void {
	window.location.replace(target);
}
