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
const NO_RESPONSE = `no response within ${EMAIL_TIMEOUT_MS / 1000}s`;
/** An error body is used only up to this many bytes. Reading stops at the chunk that passes it. */
const ERROR_BODY_LIMIT = 500;

/** Why an email was not sent. Safe to log: no key, no address and no raw answer. */
export class EmailSendError extends Error {
	/** The HTTP status the service refused with, or Cloudflare's own code. Missing without an answer. */
	readonly status?: number | string;
	constructor(message: string, status?: number | string) {
		super(message);
		this.status = status;
	}
}

type Email = Parameters<EmailService["send"]>[0];
type KeyedTransport = Extract<EmailTransport, { apiKey: string }>;

/**
 * What LinkDen uses of the Worker's `send_email` binding. Written out, because the docs
 * site type-checks this file without the Workers types.
 */
interface EmailBinding {
	send(message: {
		from: string | { email: string; name: string };
		to: string;
		replyTo?: string;
		subject: string;
		html: string;
		text: string;
	}): Promise<unknown>;
}

interface EmailRequest {
	url: string;
	headers: Record<string, string>;
	body: Record<string, unknown>;
	/** The service's machine code in its JSON answer. Never its sentence, which can repeat an email. */
	readReason: (answer: unknown) => string | undefined;
}

const parseJson = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};

/**
 * Callers log the reason and keep it in the audit log, so it is LinkDen's own words or a
 * service's machine code, never a service's prose. A code can still have the form of a key.
 */
function sendError({ apiKey }: KeyedTransport, reason: string, status?: number): EmailSendError {
	const safe = reason.replaceAll(apiKey.trim() || apiKey, "[key]");
	return new EmailSendError(
		`Failed to send email${status === undefined ? "" : ` (${status})`}: ${safe}`,
		status,
	);
}

/** The body as text, or nothing when it is too long, breaks off or can't be read. */
async function readShortBody(response: Response): Promise<string> {
	const reader = response.body?.getReader();
	if (!reader) return "";
	const decoder = new TextDecoder();
	let text = "";
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return text;
			size += value.byteLength;
			if (size > ERROR_BODY_LIMIT) return "";
			text += decoder.decode(value, { stream: true });
		}
	} catch {
		return "";
	} finally {
		// Not awaited: nobody needs the rest, and a stalled body must not hold the answer.
		reader.cancel().catch(() => {});
	}
}

async function postEmail(transport: KeyedTransport, request: EmailRequest): Promise<void> {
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
		// AbortSignal.timeout rejects with a DOMException named "TimeoutError". A runtime error
		// can repeat the key in a form sendError would not find, so its words are not used.
		const isTimeout = (err as { name?: unknown } | null)?.name === "TimeoutError";
		throw sendError(transport, isTimeout ? NO_RESPONSE : "network error");
	}
	if (response.ok) return;
	const reason = request.readReason(parseJson(await readShortBody(response)));
	throw sendError(transport, reason ?? "no reason given", response.status);
}

/** A service's machine code. Anything else can repeat what someone wrote. */
const machineCode = (value: unknown, form: RegExp) =>
	typeof value === "string" && form.test(value) ? value : undefined;
/** Such as `validation_error`. Resend also documents `invalid_api_Key`. */
const RESEND_CODE = /^[a-z]+(_[a-z]+)+$/i;
/**
 * Such as `not_enough_credits`. Brevo also documents codes that are plain words, so those a
 * send can meet are listed one by one: https://developers.brevo.com/reference/send-transac-email
 */
const BREVO_CODE =
	/^(?:[a-z]+(?:_[a-z]+)+|unauthorized|Authentication failed|Insufficient credits|Invalid parameters passed|Domain does not exist|DMARC policy requires domain authentication|DNS records not properly configured)$/;
/** Such as `E_DELIVERY_FAILED`. */
const CLOUDFLARE_CODE = /^E_[A-Z_]{1,60}$/;

/**
 * Brevo fills in `{{…}}`, `{%…%}` and `{#…#}` in every email, and a visitor's words are
 * in the subject and both bodies. Nothing LinkDen sends is a template, so each opener
 * is broken up: in HTML with an entity that reads the same, in plain text with a space.
 */
const breakTemplates = (text: string, brace: string) => text.replace(/\{(?=[{%#])/g, brace);

/** Brevo's longest sender name. */
const BREVO_NAME_MAX = 70;

function resendRequest({ apiKey, from }: KeyedTransport, email: Email): EmailRequest {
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
		readReason: (answer) =>
			machineCode((answer as { name?: unknown } | null | undefined)?.name, RESEND_CODE),
	};
}

function brevoRequest({ apiKey, from }: KeyedTransport, email: Email): EmailRequest {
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

/**
 * Cloudflare sends through the Worker's own binding, without a key. Its error message
 * can repeat an address, so only the code is read.
 */
async function sendThroughBinding(
	from: string,
	email: Email,
	binding: EmailBinding | undefined,
): Promise<void> {
	if (!binding) throw new EmailSendError("Failed to send email: no EMAIL binding", "NO_BINDING");
	const { email: address, name } = splitSender(from);
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			binding.send({
				// An address object without a name is refused.
				from: name ? { email: address, name } : address,
				to: email.to,
				...(email.replyTo && { replyTo: email.replyTo }),
				subject: singleLine(email.subject),
				html: email.html,
				text: email.text,
			}),
			// send() can't be aborted, so an email may still go out after this.
			new Promise<never>((_resolve, reject) => {
				timer = setTimeout(
					() => reject(new EmailSendError(`Failed to send email: ${NO_RESPONSE}`)),
					EMAIL_TIMEOUT_MS,
				);
			}),
		]);
	} catch (error) {
		if (error instanceof EmailSendError) throw error;
		const code = machineCode((error as { code?: unknown } | null)?.code, CLOUDFLARE_CODE);
		throw new EmailSendError(`Failed to send email: ${code ?? "no reason given"}`, code);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Sends through the service the settings name. Nothing is tried twice. `binding` is the
 * API Worker's env.EMAIL, and only Cloudflare uses it.
 */
export function createEmailService(
	transport: EmailTransport,
	binding: EmailBinding | undefined,
): EmailService {
	return {
		send(email) {
			if (transport.provider === "cloudflare")
				return sendThroughBinding(transport.from, email, binding);
			const request = transport.provider === "brevo" ? brevoRequest : resendRequest;
			return postEmail(transport, request(transport, email));
		},
	};
}
