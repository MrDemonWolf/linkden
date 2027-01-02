import { authClient } from "@/lib/auth-client";

/**
 * Asks the server once whether someone is signed in. Not `useSession`: that store
 * can still hold the session that just ended, and would send the person in a circle.
 */
export async function readSession(): Promise<"in" | "out" | "unknown"> {
	try {
		const { data, error } = await authClient.getSession({ query: { disableCookieCache: true } });
		if (data?.user) return "in";
		return !error || error.status === 401 ? "out" : "unknown";
	} catch {
		return "unknown";
	}
}

/** The email of whoever is signed in. Null when nobody is, or the server did not say. */
export async function readSessionEmail(): Promise<string | null> {
	try {
		const { data } = await authClient.getSession({ query: { disableCookieCache: true } });
		return data?.user.email ?? null;
	} catch {
		return null;
	}
}
