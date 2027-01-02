import {
	type EmailServiceId,
	emailServiceOf,
	resolveEmailTransport,
	splitSender,
} from "@linkden/api/utils/email";
import type { SettingKey } from "@linkden/validators/settings";
import {
	CONTACT_DELIVERY_MODES,
	SECRET_MASK,
	SETTING_REGISTRY,
} from "@linkden/validators/settings-registry";
import { isValidEmail } from "@/lib/contact-form";
import { EMAIL_SERVICES } from "./email-services";

export type DeliveryMode = (typeof CONTACT_DELIVERY_MODES)[number];

const DELIVERY: Record<DeliveryMode, { label: string; description: string }> = {
	database: { label: "Inbox only", description: "No email is sent." },
	both: {
		label: "Inbox and email",
		description: "An email for each message, and a copy in your Inbox.",
	},
	email: { label: "Email only", description: "Not kept in your Inbox once the email is sent." },
};

// Safe default first; the Record keeps every registry mode ranked and worded.
const DELIVERY_RANK: Record<DeliveryMode, number> = { database: 0, both: 1, email: 2 };

export const DELIVERY_ITEMS = [...CONTACT_DELIVERY_MODES]
	.sort((a, b) => DELIVERY_RANK[a] - DELIVERY_RANK[b])
	.map((value) => ({ value, ...DELIVERY[value] }));

export function isDeliveryMode(v: string | undefined): v is DeliveryMode {
	return (CONTACT_DELIVERY_MODES as readonly string[]).includes(v ?? "");
}

export interface EmailState {
	emailProvider: string;
	emailApiKey: string;
	brevoApiKey: string;
	cloudflareToken: string;
	cloudflareAccountId: string;
	emailFrom: string;
	contactDelivery: DeliveryMode;
	/** The provider on the server, for `validate`. Nothing on the page edits it, and it is never sent. */
	savedProvider: string;
	/** A privacy policy text is saved and in use. Only read, like `savedProvider`. */
	hasPolicyText: boolean;
}

export const parse = (s: Record<string, string>): EmailState => ({
	emailProvider: s.email_provider || "resend",
	emailApiKey: s.email_api_key ?? "",
	brevoApiKey: s.brevo_api_key ?? "",
	cloudflareToken: s.cloudflare_email_token ?? "",
	cloudflareAccountId: s.cloudflare_account_id ?? "",
	emailFrom: s.email_from ?? "",
	// Unset/unknown resolves to database-only on the server (resolveDeliveryMode).
	contactDelivery: isDeliveryMode(s.contact_delivery) ? s.contact_delivery : "database",
	savedProvider: s.email_provider || "resend",
	hasPolicyText: s.branding_pp_mode === "text" && !!s.branding_pp_text?.trim(),
});

export const serialize = (s: EmailState): Array<{ key: SettingKey; value: string }> => [
	{ key: "email_provider", value: s.emailProvider },
	{ key: "email_api_key", value: s.emailApiKey },
	{ key: "brevo_api_key", value: s.brevoApiKey },
	{ key: "cloudflare_email_token", value: s.cloudflareToken },
	{ key: "cloudflare_account_id", value: s.cloudflareAccountId },
	{ key: "email_from", value: s.emailFrom },
	{ key: "contact_delivery", value: s.contactDelivery },
];

/** The form field that holds each service's key. */
export const KEY_FIELDS = {
	resend: "emailApiKey",
	brevo: "brevoApiKey",
	cloudflare: "cloudflareToken",
} as const satisfies Record<EmailServiceId, keyof EmailState>;

type ServiceField = (typeof KEY_FIELDS)[EmailServiceId] | "cloudflareAccountId";

/** What was typed for the services that are not chosen now. It is never sent. */
export type Drafts = Partial<Record<ServiceField, string>>;

const fieldsOf = (service: EmailServiceId | null): ServiceField[] => {
	if (!service) return [];
	return service === "cloudflare"
		? [KEY_FIELDS.cloudflare, "cloudflareAccountId"]
		: [KEY_FIELDS[service]];
};

/** The chosen service, or null for an old one LinkDen can't send with. */
export const serviceOf = (s: Pick<EmailState, "emailProvider">) =>
	emailServiceOf({ email_provider: s.emailProvider });

/** Fields that are not on screen. One can still differ when another tab chose another service. */
export const hiddenFields = (s: EmailState): ServiceField[] => {
	const shown = fieldsOf(serviceOf(s));
	const all = [...Object.values(KEY_FIELDS), "cloudflareAccountId"] as const;
	return all.filter((name) => !shown.includes(name));
};

/** LinkDen can send with these values. */
export const isEmailSetUp = (s: EmailState): boolean =>
	resolveEmailTransport(
		Object.fromEntries(serialize(s).map(({ key, value }) => [key, value.trim()])),
	) !== null;

/**
 * The key in `email_api_key` was saved for a service nobody can name any more: one LinkDen
 * can't send with, or Cloudflare from before it had a token of its own. It stays saved, but
 * is not offered as a Resend key, so another service's key never goes to Resend.
 */
export const hasUnknownKey = (saved: EmailState): boolean =>
	!!saved.emailApiKey &&
	(serviceOf(saved) === null || (serviceOf(saved) === "cloudflare" && !saved.cloudflareToken));

/** Chooses a service. Only its own fields can then differ from the saved ones, so nothing hidden is sent. */
export function chooseService(
	state: EmailState,
	saved: EmailState,
	drafts: Drafts,
	next: EmailServiceId,
): { state: EmailState; drafts: Drafts } {
	const kept: Drafts = { ...drafts };
	const chosen: EmailState = { ...state, emailProvider: next };
	for (const name of fieldsOf(serviceOf(state))) {
		// A value that is only the saved one is read again later: it can change meanwhile.
		if (state[name] === saved[name]) delete kept[name];
		else kept[name] = state[name];
		chosen[name] = saved[name];
	}
	for (const name of fieldsOf(next)) {
		// An empty field can be older than a save that arrived late, and would remove the saved key.
		chosen[name] = kept[name] ?? (chosen[name] || saved[name]);
	}
	if (next === "resend" && hasUnknownKey(saved)) chosen.emailApiKey = kept.emailApiKey ?? "";
	return { state: chosen, drafts: kept };
}

/** The account ID out of a pasted dashboard address, or the text as it is. */
export function readAccountId(text: string): string {
	const entry = text.trim();
	return (
		entry.match(/^(?:https?:\/\/)?dash\.cloudflare\.com\/([0-9a-f]{32})(?![0-9a-z])/i)?.[1] ?? entry
	);
}

const KEY_MAX = SETTING_REGISTRY.email_api_key?.maxLength ?? 512;

/** Field → message for invalid settings of the chosen service, in form order. */
export function emailErrors(s: EmailState): Record<string, string> {
	const errors: Record<string, string> = {};
	const service = serviceOf(s);
	const isSwitch = service !== serviceOf({ emailProvider: s.savedProvider });
	const key = service ? s[KEY_FIELDS[service]] : "";
	if (service) {
		const { keyLabel, isKey, keyError } = EMAIL_SERVICES[service];
		if (key.length > KEY_MAX) {
			errors[KEY_FIELDS[service]] = `Shorten this to ${KEY_MAX} characters or fewer.`;
		} else if (key && key !== SECRET_MASK && !isKey(key)) {
			errors[KEY_FIELDS[service]] = keyError;
		} else if (!key && isSwitch) {
			// Saved like this, a working setup would stop sending.
			errors[KEY_FIELDS[service]] = `Paste your ${keyLabel}. LinkDen can't send email without it.`;
		}
	}
	if (service === "cloudflare") {
		if (s.cloudflareAccountId === "") {
			if (key || isSwitch) {
				errors.cloudflareAccountId = "Enter your account ID. Email can't be sent without one.";
			}
		} else if (!/^[0-9a-f]{32}$/i.test(s.cloudflareAccountId)) {
			errors.cloudflareAccountId = "Paste the whole account ID. It has 32 letters and numbers.";
		}
	}
	if (!s.emailFrom.trim()) {
		// A key alone would save, and then send from an address no service accepts.
		if (key || (service && isSwitch)) {
			errors.emailFrom = "Enter a from address. Email can't be sent without one.";
		}
	} else if (!isValidEmail(splitSender(s.emailFrom).email)) {
		errors.emailFrom = "Enter an email address, like hi@example.com";
	}
	return errors;
}

export const validate = (s: EmailState): Record<string, string> => {
	const errors = emailErrors(s);
	// Without a complete service no email can go out (submitContact then keeps the
	// message in the Inbox), so an email mode would save and silently do nothing.
	if (s.contactDelivery !== "database" && !isEmailSetUp(s)) {
		errors.contactDelivery = "Finish setting up email above, or choose Inbox only.";
	}
	return errors;
};
