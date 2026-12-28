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

/** A stalled Resend call must not hold a visitor's request (or an auth email) open. */
export const RESEND_TIMEOUT_MS = 10_000;
/** Cap on how much of an error body is read into the thrown message. */
const ERROR_BODY_LIMIT = 500;

/**
 * The actionable reason from a failed Resend response — its JSON `message`
 * (e.g. "The example.com domain is not verified"), else the status text. The
 * body is bounded and never echoed raw: a non-JSON body (a proxy's HTML error
 * page) is not a reason worth logging.
 */
async function resendErrorReason(response: Response): Promise<string> {
	let body = "";
	try {
		body = (await response.text()).slice(0, ERROR_BODY_LIMIT);
	} catch {
		// Body unreadable — fall back to the status text.
	}
	try {
		const parsed: unknown = JSON.parse(body);
		if (parsed && typeof parsed === "object" && "message" in parsed) {
			const { message } = parsed as { message: unknown };
			if (typeof message === "string" && message.trim()) return message.trim();
		}
	} catch {
		// Not JSON.
	}
	return response.statusText || "no reason given";
}

/**
 * Callers log the reason and keep it in the audit log, and Resend may repeat the
 * recipient's or the visitor's address in it, so every address is cut out here.
 */
function sendError(prefix: string, reason: string): Error {
	return new Error(`${prefix}: ${reason.replace(/[^\s@<>()"',;]+@[^\s@<>()"',;]+/g, "[address]")}`);
}

export function createResendEmailService(apiKey: string, from: string): EmailService {
	return {
		async send({ to, subject, html, text, replyTo }) {
			let response: Response;
			try {
				response = await fetch("https://api.resend.com/emails", {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${apiKey}`,
					},
					body: JSON.stringify({
						from,
						to,
						reply_to: replyTo,
						subject: singleLine(subject),
						html,
						text,
					}),
					signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
				});
			} catch (err) {
				// AbortSignal.timeout rejects with a DOMException named "TimeoutError".
				const reason =
					(err as { name?: unknown } | null)?.name === "TimeoutError"
						? `no response within ${RESEND_TIMEOUT_MS / 1000}s`
						: err instanceof Error
							? err.message
							: "network error";
				throw sendError("Failed to send email", reason);
			}
			if (!response.ok) {
				// The status and Resend's own reason, never the API key.
				const reason = await resendErrorReason(response);
				throw sendError(`Failed to send email (${response.status})`, reason);
			}
		},
	};
}
