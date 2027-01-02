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

const CLOUDFLARE_REFUSED =
	"Cloudflare refused the send. Check the token's permission, your domain, and that your sign-in address is verified.";

/** Resend answers 400 and 403 for a bad key and for a bad from address, so the words name both. */
const RESEND_REFUSED = "Resend refused the key or the from address. Check both in Resend.";

/** What the owner can do about a refusal, by service and HTTP status. */
const REFUSED: Record<EmailServiceId, Partial<Record<number, string>>> = {
	resend: {
		400: RESEND_REFUSED,
		401: "Resend refused the key. Paste a new one.",
		403: RESEND_REFUSED,
	},
	brevo: {
		401: "Brevo refused the key or blocked LinkDen's IP address. Check both in Brevo.",
		402: "Brevo hasn't approved your account, or it is out of credits.",
	},
	cloudflare: { 401: CLOUDFLARE_REFUSED, 403: CLOUDFLARE_REFUSED },
};

/** The owner's words for a failed send. Never the service's own: they can hold an address. */
function failedSentence(service: EmailServiceId, status: number | undefined): string {
	if (status === 429) return "Your email service's limit is reached. Try again later.";
	return (
		(status && REFUSED[service][status]) ||
		`${SERVICE_NAMES[service]} couldn't send the email. Try again later.`
	);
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
		await createEmailService(transport).send({
			to,
			subject: "Test email from LinkDen",
			...content,
		});
	} catch (error) {
		if (!(error instanceof EmailSendError)) throw error;
		await logAudit("settings.test_email_failed", "setting", undefined, { reason: error.message });
		return { result: "failed", message: failedSentence(transport.provider, error.status) };
	}
	await logAudit("settings.test_email", "setting");
	return { result: "sent", message: `Sent to ${to}. Check your inbox and spam folder.` };
}
