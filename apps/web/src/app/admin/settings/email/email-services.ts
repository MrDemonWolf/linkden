import type { EmailServiceId } from "@linkden/api/utils/email";

/** One step: the words before the link, the link, and the words after it. */
interface Step {
	before: string;
	link: string;
	href: string;
	after: string;
}

interface EmailService {
	name: string;
	/** What its tile says. */
	description: string;
	keyLabel: string;
	keyHint: string;
	/** True for a key that can be from this service. */
	isKey: (key: string) => boolean;
	keyError: string;
	steps: readonly Step[];
	/** Under the steps, until the service is connected. */
	approval?: string;
	/** Shown for as long as the service is chosen. */
	limit?: string;
	fromHint: string;
	policyUrl: string;
	/** For the privacy policy template: "Resend, which …". */
	policyFacts: string;
}

/** What the editor says about each service. The Email page and the privacy policy template read it. */
export const EMAIL_SERVICES: Record<EmailServiceId, EmailService> = {
	resend: {
		name: "Resend",
		description: "Sends from a domain you verify. The free plan sends 100 emails a day.",
		keyLabel: "Resend API key",
		keyHint: "It has re_ at the start.",
		isKey: (key) => /^re_\S+$/.test(key),
		keyError: "Paste the whole key from Resend.",
		steps: [
			{
				before: "Verify your ",
				link: "domain in Resend",
				href: "https://resend.com/domains",
				after: ".",
			},
			{
				before: "Make an ",
				link: "API key",
				href: "https://resend.com/api-keys",
				after: " and paste it here.",
			},
		],
		fromHint: "Use a domain you verified in Resend.",
		policyUrl: "https://resend.com/legal/privacy-policy",
		policyFacts: "which keeps emails in the United States for 30 days",
	},
	brevo: {
		name: "Brevo",
		description:
			"The free plan sends 300 emails a day. Brevo tracks opens and can change links to count clicks.",
		keyLabel: "Brevo API key",
		keyHint: "It has xkeysib- at the start. An SMTP key won't work.",
		isKey: (key) => /^xkeysib-\S+$/.test(key),
		keyError: "Paste the whole API key from Brevo. It has xkeysib- at the start.",
		steps: [
			{
				before: "Verify your ",
				link: "from address or domain",
				href: "https://account.brevo.com/senders",
				after: " in Brevo.",
			},
			{
				before: "Make an ",
				link: "API key",
				href: "https://app.brevo.com/settings/keys/api",
				after: " and paste it here.",
			},
			{
				before: "In Brevo's security settings, ",
				link: "turn off blocking of unknown IP addresses",
				href: "https://help.brevo.com/hc/en-us/articles/5740111683858",
				after: ", or emails can stop later.",
			},
		],
		approval: "Brevo must approve your account before it sends.",
		fromHint: "Use a sender or domain you verified in Brevo.",
		policyUrl: "https://www.brevo.com/legal/privacypolicy/",
		policyFacts:
			"which hosts data in the EU and keeps its email logs until the owner's time limit there, or with no time limit if none is set",
	},
	cloudflare: {
		name: "Cloudflare",
		description: "In beta. For a domain that uses Cloudflare DNS.",
		keyLabel: "Cloudflare API token",
		keyHint: "Use a token made only for LinkDen. It needs the Email Sending: Edit permission.",
		// Cloudflare states no format, so only a broken paste is refused.
		isKey: (key) => !/\s/.test(key),
		keyError: "Paste only the token, without spaces.",
		steps: [
			{
				before: "Add your domain under ",
				link: "Email Sending",
				href: "https://dash.cloudflare.com/?to=/:account/email-service/sending",
				after: ".",
			},
			{
				before: "Make an ",
				link: "API token",
				href: "https://dash.cloudflare.com/profile/api-tokens",
				after: " with the Email Sending: Edit permission and paste it here.",
			},
			{
				before: "Copy your ",
				link: "account ID",
				href: "https://dash.cloudflare.com/",
				after: " and paste it here.",
			},
		],
		limit:
			"On the Workers Free plan, Cloudflare sends only to addresses you verified there. Verify the address you sign in with. If you change that address, verify the new one first.",
		fromHint: "Use a domain you added to Email Sending.",
		policyUrl: "https://www.cloudflare.com/privacypolicy/",
		policyFacts:
			"which can keep a copy for about 7 days and a log for up to 30 days, in the places its policy names",
	},
};

export const EMAIL_SERVICE_IDS = Object.keys(EMAIL_SERVICES) as EmailServiceId[];
