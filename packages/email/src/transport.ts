// No imports: the browser loads this file to know whether email is set up.

/**
 * Every service LinkDen can send with, and the setting that holds its key. A key is
 * read for its own service only, so it never reaches another service's API. Cloudflare
 * has none: the API Worker sends through its own EMAIL binding.
 */
export const EMAIL_KEY_SETTINGS = {
	resend: "email_api_key",
	brevo: "brevo_api_key",
	cloudflare: null,
} as const;

export type EmailServiceId = keyof typeof EMAIL_KEY_SETTINGS;

export type EmailTransport =
	| { provider: "resend" | "brevo"; apiKey: string; from: string }
	| { provider: "cloudflare"; from: string };

type Settings = Readonly<Partial<Record<string, string>>>;

/** The chosen service (unset means Resend), or null for one LinkDen can't send with. */
export function emailServiceOf(settings: Settings): EmailServiceId | null {
	const provider = settings.email_provider || "resend";
	return Object.hasOwn(EMAIL_KEY_SETTINGS, provider) ? (provider as EmailServiceId) : null;
}

/**
 * Resolve the stored email settings into a usable transport, or null when email
 * cannot be sent. Shared by the contact notification (packages/api), every auth
 * email (packages/auth), the health report and the admin's own screens.
 */
export function resolveEmailTransport(settings: Settings): EmailTransport | null {
	const provider = emailServiceOf(settings);
	const from = settings.email_from;
	if (!provider || !from) return null;
	if (provider === "cloudflare") return { provider, from };
	const apiKey = settings[EMAIL_KEY_SETTINGS[provider]];
	return apiKey ? { provider, apiKey, from } : null;
}

/** The setting keys resolveEmailTransport reads. */
export const EMAIL_TRANSPORT_SETTING_KEYS = [
	"email_provider",
	"email_api_key",
	"brevo_api_key",
	"email_from",
] as const;

/** The stored from address, `address` or `Name <address>`, as its two parts. */
export function splitSender(value: string): { email: string; name?: string } {
	const [, before = "", address] = value.trim().match(/^(.*?)<([^>]*)>$/) ?? [];
	if (address === undefined) return { email: value.trim() };
	const quoted = before.trim().match(/^"(.*)"$/)?.[1];
	const name = (quoted?.replace(/\\(.)/g, "$1") ?? before).trim();
	return { email: address.trim(), ...(name && { name }) };
}
