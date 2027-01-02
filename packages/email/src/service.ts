import { type EmailTransport, splitSender } from "./transport";

export interface EmailService {
	send(options: {
		to: string;
		subject: string;
		html: string;
		text: string;
		/** Who a mail app's own Reply writes to. Without it, the sender address. */
		replyTo?: string;
	}): Promise<void>;
}

/**
 * Someone else's text as one plain line, for subjects, headings and sentences: line
 * breaks and other control characters become spaces, and the marks that reverse the
 * reading direction go, so a name can't add a header or disguise the words after it.
 */
export function singleLine(value: string): string {
	return value
		.replace(/[\u202A-\u202E\u2066-\u2069]/g, "")
		.replace(/[\p{Cc}\s]+/gu, " ")
		.trim();
}

/** A stalled call must not hold a visitor's request (or an auth email) open. */
export const EMAIL_TIMEOUT_MS = 10_000;
/** Cap on how much of an error body is read into the thrown message. */
const ERROR_BODY_LIMIT = 500;

/** Why an email was not sent. Safe to log: no key, no address and no raw answer. */
export class EmailSendError extends Error {
	/** The HTTP status the service refused with. Missing when it gave no answer. */
	readonly status?: number;
	constructor(message: string, status?: number) {
		super(message);
		this.status = status;
	}
}

type Email = Parameters<EmailService["send"]>[0];

interface EmailRequest {
	url: string;
	headers: Record<string, string>;
	body: Record<string, unknown>;
	/** The service's own reason in its JSON answer. Only words that are safe to log. */
	readReason: (answer: unknown) => unknown;
	/** Why a 2xx answer is still a refusal. */
	refusal?: (answer: unknown) => string | undefined;
}

const parseJson = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};

/**
 * Callers log the reason and keep it in the audit log, and a service may repeat the
 * recipient's or the visitor's address, or the key, so all of them are cut out here.
 */
function sendError({ apiKey }: EmailTransport, reason: string, status?: number): EmailSendError {
	const safe = reason
		.replaceAll(apiKey.trim() || apiKey, "[key]")
		.replace(/[^\s@<>()"',;]+@[^\s@<>()"',;]+/g, "[address]");
	return new EmailSendError(
		`Failed to send email${status === undefined ? "" : ` (${status})`}: ${safe}`,
		status,
	);
}

async function postEmail(transport: EmailTransport, request: EmailRequest): Promise<void> {
	let response: Response;
	try {
		response = await fetch(request.url, {
			method: "POST",
			headers: request.headers,
			body: JSON.stringify(request.body),
			signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
			// A redirect could carry the key to another host. Unfollowed, it is simply not ok.
			redirect: "manual",
		});
	} catch (err) {
		// AbortSignal.timeout rejects with a DOMException named "TimeoutError".
		const reason =
			(err as { name?: unknown } | null)?.name === "TimeoutError"
				? `no response within ${EMAIL_TIMEOUT_MS / 1000}s`
				: // A runtime error can repeat the address of the call, which holds Cloudflare's
					// account ID, or the key in a form sendError would not find.
					transport.provider === "resend" && err instanceof Error
					? err.message
					: "network error";
		throw sendError(transport, reason);
	}
	if (response.ok && !request.refusal) return;
	// An unreadable body only costs the reason.
	const body = await response.text().catch(() => "");
	if (!response.ok) {
		// The status and the service's own reason. The body is bounded and never echoed
		// raw: a non-JSON body (a proxy's HTML error page) is not a reason worth logging.
		const reason = request.readReason(parseJson(body.slice(0, ERROR_BODY_LIMIT)));
		throw sendError(
			transport,
			(typeof reason === "string" && reason.trim()) || response.statusText || "no reason given",
			response.status,
		);
	}
	// The whole body: cut, it would not parse, and a refused address would count as sent.
	const refusal = request.refusal?.(parseJson(body));
	if (refusal) throw sendError(transport, refusal);
}

/** A service's machine code. Anything else can repeat what someone wrote. */
const machineCode = (value: unknown, form: RegExp) =>
	typeof value === "string" && form.test(value) ? value : undefined;
/** `not_enough_credits`, but Brevo also documents codes such as `Insufficient credits`. */
const BREVO_CODE = /^[\w .-]{1,100}$/;
/** Every code Cloudflare documents begins like this, so a bare account ID is none. */
const CLOUDFLARE_CODE = /^email\.sending\.error\.[\w.-]{1,100}$/;

/**
 * Brevo fills in `{{…}}`, `{%…%}` and `{#…#}` in every email, and a visitor's words are
 * in the subject and both bodies. Nothing LinkDen sends is a template, so each opener
 * is broken up: in HTML with an entity that reads the same, in plain text with a space.
 */
const breakTemplates = (text: string, brace: string) => text.replace(/\{(?=[{%#])/g, brace);

/** Brevo's longest sender name. */
const BREVO_NAME_MAX = 70;

function resendRequest({ apiKey, from }: EmailTransport, email: Email): EmailRequest {
	return {
		url: "https://api.resend.com/emails",
		headers: {
			"Content-Type": "application/json",
			"User-Agent": "LinkDen",
			Authorization: `Bearer ${apiKey}`,
		},
		body: {
			from,
			to: email.to,
			reply_to: email.replyTo,
			subject: singleLine(email.subject),
			html: email.html,
			text: email.text,
		},
		// For example "The example.com domain is not verified".
		readReason: (answer) => (answer as { message?: unknown } | null | undefined)?.message,
	};
}

function brevoRequest({ apiKey, from }: EmailTransport, email: Email): EmailRequest {
	const { email: address, name } = splitSender(from);
	const plain = (text: string) => breakTemplates(text, "{ ");
	return {
		url: "https://api.brevo.com/v3/smtp/email",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json",
			"User-Agent": "LinkDen",
			"api-key": apiKey,
		},
		body: {
			sender: {
				email: address,
				name: name && Array.from(plain(name)).slice(0, BREVO_NAME_MAX).join(""),
			},
			to: [{ email: email.to }],
			replyTo: email.replyTo && { email: email.replyTo },
			subject: plain(singleLine(email.subject)),
			htmlContent: breakTemplates(email.html, "&#123;"),
			textContent: plain(email.text),
		},
		readReason: (answer) =>
			machineCode((answer as { code?: unknown } | null | undefined)?.code, BREVO_CODE),
	};
}

interface CloudflareAnswer {
	success?: boolean;
	errors?: { message?: unknown }[] | null;
	result?: { permanent_bounces?: unknown[]; suppressed_recipients?: unknown[] } | null;
}

function cloudflareRequest(
	{ apiKey, accountId, from }: Extract<EmailTransport, { provider: "cloudflare" }>,
	email: Email,
): EmailRequest {
	const { email: address, name } = splitSender(from);
	const readReason = (answer: unknown) =>
		machineCode(
			(answer as CloudflareAnswer | null | undefined)?.errors?.[0]?.message,
			CLOUDFLARE_CODE,
		);
	return {
		url: `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/sending/send`,
		headers: {
			"Content-Type": "application/json",
			"User-Agent": "LinkDen",
			Authorization: `Bearer ${apiKey}`,
		},
		body: {
			from: { address, name },
			to: email.to,
			reply_to: email.replyTo,
			subject: singleLine(email.subject),
			html: email.html,
			text: email.text,
		},
		readReason,
		// Its 200 only means that the request was understood.
		refusal: (answer) => {
			const { success, result } = (answer ?? {}) as CloudflareAnswer;
			if (success === false) return readReason(answer) ?? "no reason given";
			if (result?.permanent_bounces?.length) return "the address bounced";
			if (result?.suppressed_recipients?.length) return "the address is on the suppression list";
		},
	};
}

/** Sends through the service the settings name. Nothing is tried twice. */
export function createEmailService(transport: EmailTransport): EmailService {
	return {
		send(email) {
			if (transport.provider === "cloudflare")
				return postEmail(transport, cloudflareRequest(transport, email));
			const request = transport.provider === "brevo" ? brevoRequest : resendRequest;
			return postEmail(transport, request(transport, email));
		},
	};
}
