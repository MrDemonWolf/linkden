"use client";

import { useEffect, useState } from "react";
import {
	isSignedOut,
	setSignedOut,
	useSignedOut,
} from "@/components/admin/settings/mutation-error";
import { useAnyUnsaved } from "@/hooks/use-unsaved-changes";
import { authClient } from "@/lib/auth-client";

/** Waits before each automatic retry; together they outlast the auth API's 10s rate-limit window. */
export const SESSION_RETRY_DELAYS_MS = [1000, 3000, 7000] as const;

/** Better Auth's cookie cache can say "signed in" for a minute after the session has ended. */
const UNCACHED = { query: { disableCookieCache: true } } as const;
/** Focus events come in bursts; the auth API is rate limited. */
const RECHECK_MS = 5_000;

// Once a session has ended, that holds until an uncached request says otherwise,
// whatever the cookie cache answers. Module state (the flag is in mutation-error.ts),
// so a request that gets a 401 outside React can report it.
/** Goes up each time a session ends, so an answer that was asked for before can't undo it. */
let endings = 0;

/** The API answered UNAUTHORIZED: this tab is signed out until a fresh check says it isn't. */
export function reportSignedOut(): void {
	endings += 1;
	setSignedOut(true);
}

export { useSignedOut };

type Refetch = (params?: { query?: { disableCookieCache?: boolean } }) => Promise<void>;

let checking: Promise<void> | null = null;
let lastCheck = 0;

/** Asks the server, not the cookie cache. A failed request changes nothing. */
function checkSession(refetch: Refetch): Promise<void> {
	checking ??= (async () => {
		try {
			let asked: number;
			do {
				asked = endings;
				lastCheck = Date.now();
				const { data, error } = await authClient.getSession(UNCACHED);
				if (data?.user) {
					// The shared session store first, so nobody sees "ready" without a user.
					if (isSignedOut()) await refetch(UNCACHED);
					if (asked === endings) setSignedOut(false);
				} else if (!error || error.status === 401) {
					setSignedOut(true);
				}
				// The session ended while this was on its way: the answer is too old, so ask again.
			} while (asked !== endings);
		} catch {
			// No answer says nothing about the session.
		} finally {
			checking = null;
		}
	})();
	return checking;
}

/**
 * The console's session gate. `useSession` answers `data: null` both when there
 * is no session and when the request failed (offline, 429, 5xx), so only a clean
 * empty answer or a 401 counts as signed out. Other failures are retried with a
 * backoff, then reported as `error` with a manual `retry`. A session that was
 * already loaded survives a failed refresh.
 *
 * After `hadSession`, `user` keeps the last known person while signed out, so the
 * shell can leave unsaved work on screen.
 */
export function useAdminSession() {
	const { data, error, isPending, refetch } = authClient.useSession();
	const sessionEnded = useSignedOut();
	const isUnsaved = useAnyUnsaved();
	const [retries, setRetries] = useState(0);
	const [known, setKnown] = useState<NonNullable<typeof data>["user"] | null>(null);
	const current = data?.user ?? null;
	if (current && current !== known) setKnown(current);
	const hadSession = known !== null;
	const failed = !isPending && !current && !!error && error.status !== 401;
	const isEmpty = !isPending && !current && !failed;
	const exhausted = retries >= SESSION_RETRY_DELAYS_MS.length;

	useEffect(() => {
		if (!failed || exhausted) return;
		const timer = setTimeout(() => {
			// Counted once the request settles, so `error` never flashes mid-retry.
			void refetch().finally(() => setRetries((n) => n + 1));
		}, SESSION_RETRY_DELAYS_MS[retries]);
		return () => clearTimeout(timer);
	}, [failed, exhausted, retries, refetch]);

	// A plain first visit without a session holds nothing: signing in answers it.
	useEffect(() => {
		if (hadSession && isEmpty) reportSignedOut();
	}, [hadSession, isEmpty]);

	// A user while the session counts as ended is either the cookie cache or a new
	// sign-in in this tab. Only the server knows which.
	const [checkedUser, setCheckedUser] = useState<typeof current>(null);
	useEffect(() => {
		if (!sessionEnded || !current) return;
		void checkSession(refetch).then(() => setCheckedUser(current));
	}, [sessionEnded, current, refetch]);

	useEffect(() => {
		if (!hadSession) return;
		const onReturn = () => {
			if (document.visibilityState === "hidden") return;
			if (isSignedOut() || Date.now() - lastCheck > RECHECK_MS) void checkSession(refetch);
		};
		const onOnline = () => void checkSession(refetch);
		window.addEventListener("focus", onReturn);
		document.addEventListener("visibilitychange", onReturn);
		window.addEventListener("online", onOnline);
		return () => {
			window.removeEventListener("focus", onReturn);
			document.removeEventListener("visibilitychange", onReturn);
			window.removeEventListener("online", onOnline);
		};
	}, [hadSession, refetch]);

	let status: "ready" | "signed-out" | "error" | "loading";
	if (sessionEnded) {
		// Someone who just signed in again waits for the check instead of being sent
		// back to the sign-in page. Unsaved work never sees a loading screen.
		const isUnchecked = current !== null && current !== checkedUser && !isUnsaved;
		status = isUnchecked ? "loading" : "signed-out";
	} else if (current) status = "ready";
	else if (isEmpty) status = "signed-out";
	else status = exhausted ? "error" : "loading";

	return {
		status,
		user: current ?? known,
		/** True once this tab has shown the editor. */
		hadSession,
		isRetrying: isPending,
		retry: () => refetch(UNCACHED),
	};
}
