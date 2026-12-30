/** What brought someone here from a link in an email. */
export type Landing =
	| "email-next"
	| "email-done"
	| "email-failed"
	| "link-failed"
	/** A sign-in link, but the account also asks for a code. */
	| "needs-password";

/** Null when the address says nothing about an email link. An error value is never shown. */
export function readLanding(search: URLSearchParams): Landing | null {
	const change = search.get("email-change");
	const hasError = search.has("error");
	if (change !== null) {
		if (hasError) return "email-failed";
		if (change === "next") return "email-next";
		return change === "done" ? "email-done" : null;
	}
	if (!hasError) return null;
	return search.get("error") === "failed_to_create_session" ? "needs-password" : "link-failed";
}

/** Takes what `readLanding` read out of the address, so a reload does not say it again. */
export function clearLanding(): void {
	const url = new URL(window.location.href);
	url.searchParams.delete("email-change");
	url.searchParams.delete("error");
	window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

/** Leaves the reset form behind, so a reload does not open it again. */
export function clearForgot(): void {
	const url = new URL(window.location.href);
	if (!url.searchParams.has("forgot")) return;
	url.searchParams.delete("forgot");
	window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

export const LANDING_TEXT: Record<
	Exclude<Landing, "needs-password">,
	{ title: string; text: string }
> = {
	"email-next": {
		title: "One more step",
		text: "Check your new address for one more link. Your email changes when you open it.",
	},
	"email-done": {
		title: "Your email is changed",
		text: "Use your new address the next time you sign in.",
	},
	"email-failed": {
		title: "This link doesn't work anymore",
		text: "It may be old or already used. Check the email under Settings, Account. If it hasn't changed, ask for the change again.",
	},
	"link-failed": {
		title: "This link doesn't work anymore",
		text: "Sign-in links work once and last 10 minutes.",
	},
};
