import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { trpc } from "@/utils/trpc";

/** A failure as a step shows it. */
export interface StepFailure {
	text: string;
	/** Adds the "Sign in" link. */
	signIn: boolean;
}

/** How long to wait for a read before it counts as failed. */
export const READ_TIMEOUT_MS = 10_000;

/** The HTTP status in the API's own answer. Undefined when nothing, or only a proxy, answered. */
export const answeredStatus = (error: unknown): number | undefined =>
	(error as { data?: { httpStatus?: number } | null } | null)?.data?.httpStatus;

/** An ended session has its own words, whatever was being saved. */
export function stepFailure(error: unknown, text: string): StepFailure {
	return answeredStatus(error) === 401
		? { text: "You're signed out.", signIn: true }
		: { text, signIn: false };
}

export function withTimeout<T>(promise: Promise<T>): Promise<T> {
	let timer: ReturnType<typeof setTimeout>;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new DOMException("No answer in time", "TimeoutError")),
			READ_TIMEOUT_MS,
		);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** One fresh try: the step shows a failure itself. */
const ONCE = { staleTime: 0, retry: false, meta: { skipErrorToast: true } } as const;

/** Drops a request that still hangs, or the new one would only wait for it too. */
const dropPending = (client: QueryClient, queryKey: QueryKey) =>
	client.cancelQueries({ queryKey, exact: true });

export async function readBlocks(client: QueryClient) {
	const query = trpc.blocks.list.queryOptions();
	await dropPending(client, query.queryKey);
	return withTimeout(client.fetchQuery({ ...query, ...ONCE }));
}

export async function readPublishing(client: QueryClient) {
	const query = trpc.publication.status.queryOptions();
	await dropPending(client, query.queryKey);
	return withTimeout(client.fetchQuery({ ...query, ...ONCE }));
}

/** The device's time zone when none is saved yet. Not worth stopping setup for. */
export async function missingTimeZone(client: QueryClient): Promise<string | null> {
	try {
		const saved = await withTimeout(
			client.fetchQuery({ ...trpc.settings.get.queryOptions({ key: "timezone" }), ...ONCE }),
		);
		return saved?.value ? null : Intl.DateTimeFormat().resolvedOptions().timeZone;
	} catch {
		return null;
	}
}
