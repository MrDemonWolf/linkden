import { getContrastRatio } from "@linkden/ui/color-contrast";
import { type CaptchaProvider, isCaptchaProvider } from "@linkden/validators/captcha-origins";

// Client-side rules for the public Connect form. Deliberately zod-free so the
// public page bundle stays light; the limits mirror `public.submitContact`'s
// input schema (packages/api/src/routers/public.ts) and the where-met options
// mirror `whereMetOptions` in @linkden/validators/blocks — a parity test pins
// both (`__tests__/contact-form.test.ts`).

/** The answers to choose from. whereMetLabel is how a visitor reads them, and what the form sends. */
export const WHERE_MET_OPTIONS = [
	"Conference",
	"Online",
	"Work",
	"Mutual Friend",
	"Social Media",
	"Other",
] as const;

/** "Mutual Friend" reads "Mutual friend". */
export const whereMetLabel = (option: string) => option.charAt(0) + option.slice(1).toLowerCase();

/** Max lengths enforced by `public.submitContact`. */
export const CONTACT_LIMITS = {
	firstName: 50,
	lastName: 50,
	email: 254,
	whereMet: 200,
	message: 5000,
} as const;

/** Shown in place of a spam check that can't work: the server would refuse every message. */
export const FORM_UNAVAILABLE = "This form isn't working right now. Try again later.";

/** Offline when Send is pressed: nothing leaves the device, so this is certain. */
export const NOT_SENT_OFFLINE = "Your message wasn't sent. Check your connection and try again.";

// Same pattern zod 4's `z.email()` uses server-side, so an address the form
// accepts is never rejected by the API (e.g. `me@site.c` fails both).
const EMAIL_PATTERN =
	/^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export function isValidEmail(value: string): boolean {
	return EMAIL_PATTERN.test(value.trim());
}

/**
 * Whether the form asks "Where did we meet?". Off unless the block opts in —
 * `showWhereMet: true`, or the "connect" preset (whose default turns it on)
 * with no explicit toggle. Data minimisation: an unused field is not collected.
 */
export function shouldAskWhereMet(config: Record<string, unknown>): boolean {
	if (typeof config.showWhereMet === "boolean") return config.showWhereMet;
	return config.preset === "connect";
}

/** True when the admin turned CAPTCHA on — the server then rejects token-less submits. */
export function isCaptchaRequired(provider: string | null | undefined): boolean {
	return !!provider && provider !== "none";
}

/** The provider to render, or null when CAPTCHA is off or not fully configured. */
export function resolveCaptchaProvider(
	provider: string | null | undefined,
	siteKey: string | null | undefined,
): CaptchaProvider | null {
	return siteKey && isCaptchaProvider(provider) ? provider : null;
}

export interface ContactFormValues {
	firstName: string;
	lastName: string;
	email: string;
	whereMet: string;
	message: string;
	consent: boolean;
}

export type ContactFormField = keyof ContactFormValues | "captcha";

/** Field → message for every invalid field (empty object when valid). */
export function validateContactForm(
	values: ContactFormValues,
	opts: { askWhereMet: boolean; captchaRequired: boolean; captchaToken: string | null },
): Partial<Record<ContactFormField, string>> {
	const errs: Partial<Record<ContactFormField, string>> = {};
	const tooLong = (max: number) =>
		`Shorten this to ${max.toLocaleString("en-US")} characters or fewer.`;

	const firstName = values.firstName.trim();
	if (!firstName) errs.firstName = "Enter your first name.";
	else if (firstName.length > CONTACT_LIMITS.firstName)
		errs.firstName = tooLong(CONTACT_LIMITS.firstName);

	const lastName = values.lastName.trim();
	if (!lastName) errs.lastName = "Enter your last name.";
	else if (lastName.length > CONTACT_LIMITS.lastName)
		errs.lastName = tooLong(CONTACT_LIMITS.lastName);

	const email = values.email.trim();
	if (!email) errs.email = "Enter your email.";
	else if (email.length > CONTACT_LIMITS.email) errs.email = tooLong(CONTACT_LIMITS.email);
	else if (!isValidEmail(email)) errs.email = "Enter an email address, like name@example.com";

	if (opts.askWhereMet) {
		const whereMet = values.whereMet.trim();
		if (!whereMet) errs.whereMet = "Choose where we met.";
		else if (whereMet.length > CONTACT_LIMITS.whereMet)
			errs.whereMet = tooLong(CONTACT_LIMITS.whereMet);
	}

	// Trimmed, as it is sent.
	if (values.message.trim().length > CONTACT_LIMITS.message)
		errs.message = tooLong(CONTACT_LIMITS.message);
	if (!values.consent) errs.consent = "Check the box so your message can be sent.";
	if (opts.captchaRequired && !opts.captchaToken) errs.captcha = "Complete the spam check.";
	return errs;
}

/**
 * Visitor-facing text for a failed `submitContact` (never the raw server
 * message). It says the message was not sent only when that is known: a lost
 * reply, or a gateway error, may hide a message that did arrive.
 */
export function contactSubmitErrorMessage(error: unknown): string {
	const e = error as {
		message?: string;
		data?: { code?: string; httpStatus?: number } | null;
	} | null;
	const code = e?.data?.code;
	const status = e?.data?.httpStatus;
	// CONTACT_DAILY_LIMIT resets at midnight UTC, so waiting a minute won't help.
	if (/daily contact limit/i.test(e?.message ?? ""))
		return "This page has reached its daily message limit. Try again later today or tomorrow.";
	if (code === "TOO_MANY_REQUESTS" || status === 429)
		return "Too many tries. Wait a minute, then send again.";
	if (code === "BAD_REQUEST" && /captcha/i.test(e?.message ?? ""))
		return "The spam check didn't work. Do it again, then send.";
	if (code === "BAD_REQUEST")
		return "Some details weren't accepted. Check the fields and try again.";
	if (code === "FORBIDDEN") return "This form isn't accepting messages right now.";
	if (status !== undefined && status >= 400 && ![502, 503, 504].includes(status))
		return "Your message wasn't sent. Try again.";
	return "Couldn't tell whether your message was sent. Check your connection. If you send it again, it may arrive twice.";
}

/** First candidate with at least `min`:1 contrast on `surface`, else the last one. */
export function pickContrasting(surface: string, candidates: string[], min: number): string {
	for (const c of candidates) if (getContrastRatio(c, surface) >= min) return c;
	return candidates[candidates.length - 1] ?? "currentColor";
}
