/** Half of a character pair makes `encodeURIComponent` throw. */
const encode = (value: string): string =>
	encodeURIComponent(value.replace(/\p{Surrogate}/gu, "\uFFFD"));

/**
 * `mailto:` address for one stored email address, with a subject if there is one.
 * Everything but "@" is percent-encoded, so text like "?bcc=x@evil.com" (e.g. from
 * a crafted backup) stays part of the address or the subject and adds no header.
 */
export function mailtoHref(email: string, subject?: string): string {
	const to = `mailto:${encode(email).replace(/%40/g, "@")}`;
	return subject === undefined ? to : `${to}?subject=${encode(subject)}`;
}

/** The answer to a message: "Re:" and its subject, on one line. */
export function replyHref(message: { email: string; subject: string | null }): string {
	const subject = message.subject?.replace(/\s+/g, " ").trim();
	return mailtoHref(message.email, `Re: ${subject || "Your message"}`);
}
