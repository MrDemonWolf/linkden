import { useSyncExternalStore } from "react";

const SIGNED_OUT = "You're signed out.";
const SERVER_PROBLEM = "The server had a problem.";
const REFUSED = "The server didn't accept one of the values. Check what you entered.";

/** Key names, codes and parser output: written for a log, not for the owner. */
const MACHINE_TEXT =
	/^[[{]|^[A-Z][A-Z_]+$|(?:^|; )(?:Invalid|Unknown setting|Unrecognized|Too (?:big|small))\b|(?:^|; )(?:type|config(?:\.\S+)?): |^No .*procedure|\b[a-z]+(?:_[a-z]+)+\b/;

interface RequestError {
	message?: unknown;
	/** tRPC's error data: present when the server answered in its own shape. */
	data?: { httpStatus?: unknown } | null;
	/** The raw response, also when its body was not the API's (a proxy's error page). */
	meta?: { response?: unknown } | null;
	cause?: unknown;
	name?: unknown;
}

const statusOf = (error: unknown): number | null => {
	const status = (error as RequestError | null)?.data?.httpStatus;
	return typeof status === "number" ? status : null;
};

/** The request was stopped because nothing came back in time. */
function timedOut(error: unknown): boolean {
	const e = error as RequestError | null;
	const names = [e?.name, (e?.cause as RequestError | undefined)?.name];
	return names.some((name) => name === "TimeoutError" || name === "AbortError");
}

/**
 * Whether this tab is signed out. Only `use-admin-session.ts` sets it. It is kept
 * here because the save bar reads it and must not load the auth client.
 */
let signedOut = false;
const listeners = new Set<() => void>();

export const isSignedOut = () => signedOut;

export function setSignedOut(value: boolean): void {
	if (signedOut === value) return;
	signedOut = value;
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** True from the moment the session ends until it is back. */
export const useSignedOut = (): boolean =>
	useSyncExternalStore(subscribe, isSignedOut, () => false);

/**
 * Text for a failed admin mutation: the router's own message when it
 * rejected the request on purpose (a 4xx TRPCError such as "Signer key must be
 * a PEM … key"), else `fallback`. A 5xx can carry internals, and some refusals
 * are written for a log (`MACHINE_TEXT`), so neither is shown verbatim. An ended
 * session has its own words.
 */
export function mutationErrorMessage(error: unknown, fallback: string): string {
	const e = error as RequestError | null;
	const status = statusOf(error);
	const message = typeof e?.message === "string" ? e.message.trim() : "";
	if (status === 401) return SIGNED_OUT;
	if (status === null || status < 400 || status >= 500) return fallback;
	if (!message || MACHINE_TEXT.test(message)) return fallback;
	return message;
}

/** Why a save failed, as one whole sentence from a closed list. Never raw server text. */
export function saveFailureReason(error: unknown): string {
	if (typeof navigator !== "undefined" && navigator.onLine === false) return "You're offline.";
	if (statusOf(error) === 401) return SIGNED_OUT;
	if (timedOut(error)) return "The server took too long to answer.";
	const e = error as RequestError | null;
	if (statusOf(error) === null && !e?.meta?.response) return "Check your connection.";
	const reason = mutationErrorMessage(error, statusOf(error) === 400 ? REFUSED : SERVER_PROBLEM);
	return /[.!?]$/.test(reason) ? reason : `${reason}.`;
}

/** A failed save as `StickySaveBar` and `SaveStatus` show it. */
export interface SaveFailure {
	text: string;
	/** False shows Discard and no save button: the same save can't work. */
	canRetry: boolean;
	/** Adds the "Sign in" link. */
	signIn: boolean;
}

/**
 * `lead` replaces the first and last sentence when part of the save worked, such as
 * "Contact card saved. Couldn't save branding."
 */
export function saveFailure(error: unknown, lead?: string): SaveFailure {
	const reason = saveFailureReason(error);
	return {
		text: lead ? `${lead} ${reason}` : `Couldn't save. ${reason} Your changes are still here.`,
		canRetry: true,
		signIn: statusOf(error) === 401,
	};
}
