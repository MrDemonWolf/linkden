import type { contactSubmissionSchema } from "@linkden/validators/blocks";
import type { z } from "zod";

export type ContactSubmission = z.input<typeof contactSubmissionSchema>;

/** Where the page's contact form sends: the API of the live page, or the static page's one action. */
export interface ContactAction {
	kind: "trpc" | "action";
	url: string;
}

/** A deliberate public action, never an administrative API or arbitrary redirect target. */
export function publicContactEndpoint(value: string): string {
	const url = new URL(value);
	const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
	if (
		(url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
		url.username ||
		url.password ||
		url.pathname !== "/api/contact" ||
		url.search ||
		url.hash
	)
		throw new Error("Contact action must be an HTTPS /api/contact URL (HTTP is local-only)");
	return url.href;
}

const CODES: Record<number, string> = {
	400: "BAD_REQUEST",
	403: "FORBIDDEN",
	429: "TOO_MANY_REQUESTS",
};

/** The error the form reads: the server's message, plus a code even when the body says nothing. */
const failure = (status: number, message: unknown, code?: unknown) =>
	Object.assign(
		new Error(typeof message === "string" && message ? message : "Contact submission failed"),
		{
			data: {
				httpStatus: status,
				code: typeof code === "string" ? code : (CODES[status] ?? "INTERNAL_SERVER_ERROR"),
			},
		},
	);

type Json = Record<string, unknown> | null;
const record = (value: unknown): Json =>
	value && typeof value === "object" ? (value as Record<string, unknown>) : null;

async function post(url: string, input: ContactSubmission, init: RequestInit) {
	const response = await fetch(url, {
		method: "POST",
		headers: { "content-type": "application/json", accept: "application/json" },
		body: JSON.stringify(input),
		...init,
	});
	const body = record(await response.json().catch(() => null));
	return { response, body };
}

/** The static page's sender: one public action, no cookies, no redirects. */
export function createPublicContactSubmit(endpoint: string) {
	const target = publicContactEndpoint(endpoint);
	return async (input: ContactSubmission, signal?: AbortSignal): Promise<void> => {
		const { response, body } = await post(target, input, {
			credentials: "omit",
			redirect: "error",
			referrerPolicy: "no-referrer",
			signal,
		});
		if (!response.ok || body?.success !== true) throw failure(response.status, body?.error);
	};
}

/** The live page's sender: `public.submitContact` as a plain request, without the tRPC client. */
export function submitContactTrpc(url: string) {
	return async (input: ContactSubmission, signal?: AbortSignal): Promise<void> => {
		const { response, body } = await post(`${url}/trpc/public.submitContact`, input, {
			credentials: "include",
			signal,
		});
		if (response.ok && record(record(body?.result)?.data)?.success === true) return;
		const error = record(body?.error);
		throw failure(response.status, error?.message, record(error?.data)?.code);
	};
}

export const createContactSubmit = (action: ContactAction) =>
	action.kind === "action" ? createPublicContactSubmit(action.url) : submitContactTrpc(action.url);
