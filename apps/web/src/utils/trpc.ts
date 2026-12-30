import type { AppRouter } from "@linkden/api/routers/index";

import { env } from "@linkden/env/web";
import { MutationCache, type Query, QueryCache, QueryClient } from "@tanstack/react-query";
import { createTRPCClient, httpBatchLink, httpLink, splitLink, type TRPCLink } from "@trpc/client";
import { observable } from "@trpc/server/observable";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { reportSignedOut } from "@/hooks/use-admin-session";
import { notify } from "@/lib/notify";
import { changesPublicationSource } from "@/lib/publication-state";
import { SAVE_TIMEOUT_MS } from "@/lib/save-result";

/** One toast for every background refresh that failed. */
const REFRESH_FAILED = "refresh-failed";
const MAX_RETRIES = 3;

const httpStatus = (error: unknown): number | undefined =>
	(error as { data?: { httpStatus?: number } | null } | null)?.data?.httpStatus;

/** The API refused the session. The shell shows it; no toast says it a second time. */
function isSignedOut(error: unknown): boolean {
	if (httpStatus(error) !== 401) return false;
	reportSignedOut();
	return true;
}

/** Asking again can't help while offline, or when the API said no on purpose. */
function shouldRetry(failures: number, error: unknown): boolean {
	const status = httpStatus(error);
	const refused = status !== undefined && status >= 400 && status < 500 && status !== 429;
	return failures < MAX_RETRIES && !refused && navigator.onLine !== false;
}

/**
 * Every query on the screen whose refresh failed. Not one that says so itself, never
 * loaded, or was refused as signed out.
 */
const failedQueries = (): Query[] =>
	queryClient
		.getQueryCache()
		.findAll({ type: "active" })
		.filter(
			({ state, meta }) =>
				state.status === "error" &&
				state.data !== undefined &&
				!meta?.skipErrorToast &&
				httpStatus(state.error) !== 401,
		);

let isRefreshToastOpen = false;

function reportFailedRefresh() {
	isRefreshToastOpen = true;
	notify.error("Couldn't refresh. You're seeing the last loaded version.", {
		id: REFRESH_FAILED,
		retry: () => {
			isRefreshToastOpen = false;
			for (const query of failedQueries()) {
				void queryClient.refetchQueries({ queryKey: query.queryKey, exact: true });
			}
		},
	});
}

export const queryClient = new QueryClient({
	defaultOptions: {
		// Offline requests fail at once and reach the screen, instead of waiting unseen.
		queries: { networkMode: "always", retry: shouldRetry },
		mutations: { networkMode: "always" },
	},
	mutationCache: new MutationCache({
		onError: (error) => {
			isSignedOut(error);
		},
		onSuccess: (_data, variables, _context, mutation) => {
			if (changesPublicationSource(mutation.options.mutationKey, variables)) {
				void queryClient.invalidateQueries({
					queryKey: trpc.publication.status.queryOptions().queryKey,
				});
			}
		},
	}),
	queryCache: new QueryCache({
		onError: (error, query) => {
			if (isSignedOut(error) || query.meta?.skipErrorToast) return;
			// With nothing loaded yet, the screen shows the failure in place of its content.
			if (query.state.data !== undefined) reportFailedRefresh();
		},
	}),
});

// The toast goes with its last cause: a refresh that worked, or a screen that closed.
queryClient.getQueryCache().subscribe((event) => {
	if (!isRefreshToastOpen || !["updated", "observerRemoved", "removed"].includes(event.type)) {
		return;
	}
	if (failedQueries().length > 0) return;
	isRefreshToastOpen = false;
	notify.dismiss(REFRESH_FAILED);
});

const trpcUrl = `${env.NEXT_PUBLIC_SERVER_URL}/trpc`;
const withCredentials: typeof fetch = (url, options) =>
	fetch(url, { ...options, credentials: "include" });

/**
 * Saves that write fixed values, so sending one twice does no harm (a repeated
 * reorder is refused as CONFLICT). Only these stop waiting. Creating, publishing,
 * deleting, restoring and uploads never do.
 */
const TIMED_SAVES: ReadonlySet<string> = new Set([
	"settings.update",
	"settings.updateBulk",
	"blocks.update",
	"blocks.toggleEnabled",
	"blocks.reorder",
	"forms.setRead",
	"forms.markAllRead",
	"social.updateBulk",
	"vcard.updateConfig",
	"wallet.updateConfig",
	"wallet.updateSigningKeys",
]);

/**
 * Aborts a save that has had no answer for 30 seconds. A form that spent part of
 * that on reading first passes `context: { deadline }` (epoch milliseconds).
 */
const saveTimeoutLink: TRPCLink<AppRouter> =
	() =>
	({ op, next }) => {
		const { deadline } = op.context;
		const ms = typeof deadline === "number" ? deadline - Date.now() : SAVE_TIMEOUT_MS;
		const controller = new AbortController();
		const timer = setTimeout(
			() => controller.abort(new DOMException("The save timed out", "TimeoutError")),
			Math.max(0, ms),
		);
		const stop = () => controller.abort(op.signal?.reason);
		if (op.signal?.aborted) stop();
		op.signal?.addEventListener("abort", stop, { once: true });
		const done = () => {
			clearTimeout(timer);
			op.signal?.removeEventListener("abort", stop);
		};
		return observable((observer) => {
			const subscription = next({ ...op, signal: controller.signal }).subscribe({
				next: (value) => observer.next(value),
				error: (error) => {
					done();
					observer.error(error);
				},
				complete: () => {
					done();
					observer.complete();
				},
			});
			return () => {
				done();
				subscription.unsubscribe();
			};
		});
	};

export const trpcClient = createTRPCClient<AppRouter>({
	links: [
		splitLink({
			// backup.* calls get a request of their own: the API grants the 16MB
			// backup body limit only to a request made solely of backup calls.
			condition: (op) => op.path.startsWith("backup."),
			true: httpLink({ url: trpcUrl, fetch: withCredentials }),
			false: splitLink({
				// A request of its own too: aborting it must not cancel its neighbours.
				condition: (op) => TIMED_SAVES.has(op.path),
				true: [saveTimeoutLink, httpLink({ url: trpcUrl, fetch: withCredentials })],
				false: httpBatchLink({
					url: trpcUrl,
					// The API rejects batches above TRPC_MAX_BATCH_SIZE (20) in
					// apps/server/src/index.ts; stay under it so a busy admin page
					// splits into several requests instead of failing.
					maxItems: 10,
					fetch: withCredentials,
				}),
			}),
		}),
	],
});

export const trpc = createTRPCOptionsProxy<AppRouter>({
	client: trpcClient,
	queryClient,
});
