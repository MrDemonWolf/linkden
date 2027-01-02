import { createEmailService, EmailSendError, renderActionEmail } from "@linkden/email";
import { env } from "@linkden/env/server";
import { logAudit } from "./audit";
import { EMAIL_TRANSPORT_SETTING_KEYS, type EmailServiceId, resolveEmailTransport } from "./email";
import { buildSettingsMap, EMAIL_NOT_SET_UP } from "./settings";

const SERVICE_NAMES: Record<EmailServiceId, string> = {
	resend: "Resend",
	brevo: "Brevo",
	cloudflare: "Cloudflare",
};

const LIMIT_REACHED = "Your email service's limit is reached. Try again later.";

const CLOUDFLARE_DOMAIN =
	"Cloudflare can't send from this address yet. Add its domain under Email Sending, in the Cloudflare account LinkDen runs on.";

/** A deploy refuses http, so there the binding only pretends to send. */
const LOCAL_ONLY =
	"This is a local copy of LinkDen, so no email went out. Test Cloudflare on your live site.";

/** Resend answers 400 and 403 for a bad key and for a bad from address, so the words name both. */
const RESEND_REFUSED = "Resend refused the key or the from address. Check both in Resend.";

/** What the owner can do about a refusal, by service and HTTP status or Cloudflare code. */
const REFUSED: Record<EmailServiceId, Partial<Record<string, string>>> = {
	resend: {
		400: RESEND_REFUSED,
		401: "Resend refused the key. Paste a new one.",
		403: RESEND_REFUSED,
	},
	brevo: {
		401: "Brevo refused the key or blocked LinkDen's IP address. Check both in Brevo.",
		402: "Brevo hasn't approved your account, or it is out of credits.",
	},
	cloudflare: {
		E_SENDER_DOMAIN_NOT_CONFIGURED: CLOUDFLARE_DOMAIN,
		E_SENDER_DOMAIN_NOT_AVAILABLE: CLOUDFLARE_DOMAIN,
		E_RECIPIENT_NOT_ALLOWED: CLOUDFLARE_DOMAIN,
		E_EMAIL_SENDING_NOT_READY:
			"Cloudflare is still setting up your domain. This can take up to 24 hours. Try again later.",
		E_RECIPIENT_PLAN_RESTRICTED:
			"On the Workers Free plan, Cloudflare sends only to addresses you verified there. Verify the address you sign in with.",
		E_DAILY_LIMIT_EXCEEDED: LIMIT_REACHED,
		E_RATE_LIMIT_EXCEEDED: LIMIT_REACHED,
		E_RECIPIENT_SUPPRESSED:
			"Cloudflare has blocked your sign-in address or the from address, often after an email bounced. Check the suppression list in Cloudflare.",
		E_DELIVERY_FAILED:
			"The mail service of your sign-in address refused the email. Check that address.",
		E_VALIDATION_ERROR:
			"Cloudflare refused an address. Check the from address and the address you sign in with.",
		E_ACCOUNT_SUSPENDED:
			"Cloudflare has paused email for your account. Look for a message in Cloudflare.",
		NO_BINDING:
			"LinkDen was deployed without Cloudflare email. Deploy it again, then try once more.",
	},
};

/** The owner's words for a failed send. Never the service's own: they can hold an address. */
function failedSentence(service: EmailServiceId, status: EmailSendError["status"]): string {
	if (status === 429) return LIMIT_REACHED;
	const known = status && REFUSED[service][status];
	if (known) return known;
	const name = SERVICE_NAMES[service];
	// A 4xx stays refused however long the owner waits.
	return typeof status === "number" && status >= 400 && status < 500
		? `${name} refused the email. Check the from address and the key in ${name}.`
		: `${name} couldn't send the email. Try again later.`;
}

export interface TestEmailAnswer {
	result: "sent" | "failed" | "notSetUp";
	/** One fixed sentence, ready to show. */
	message: string;
}

/** Send one email through the saved service, to see if it works. */
export async function sendTestEmail(to: string): Promise<TestEmailAnswer> {
	const transport = resolveEmailTransport(await buildSettingsMap(EMAIL_TRANSPORT_SETTING_KEYS));
	if (!transport) return { result: "notSetUp", message: EMAIL_NOT_SET_UP };
	const content = await renderActionEmail({
		heading: "Your email service works",
		body: "LinkDen can send you password resets, sign-in links and message alerts.",
		actionLabel: "Open email settings",
		url: `${env.CORS_ORIGIN}/admin/settings/email`,
		note: "You asked for this test under Settings, Email.",
	});
	try {
		await createEmailService(transport, env.EMAIL).send({
			to,
			subject: "Test email from LinkDen",
			...content,
		});
	} catch (error) {
		if (!(error instanceof EmailSendError)) throw error;
		await logAudit("settings.test_email_failed", "setting", undefined, { reason: error.message });
		return { result: "failed", message: failedSentence(transport.provider, error.status) };
	}
	if (transport.provider === "cloudflare" && env.CORS_ORIGIN.startsWith("http:"))
		return { result: "failed", message: LOCAL_ONLY };
	await logAudit("settings.test_email", "setting");
	return { result: "sent", message: `Sent to ${to}. Check your inbox and spam folder.` };
}
