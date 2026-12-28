import { act, cleanup, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ useSession: vi.fn(), getSession: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: auth }));

const USER = { user: { name: "Rowan Ellis", email: "rowan@example.com" } };
type Session = typeof USER | null;

/** The auth client's session store: `cookie` is what the cookie cache answers, `server` the truth. */
interface Answer {
	data: Session;
	error: { status?: number } | null;
	isPending: boolean;
}
const store = {
	cookie: USER as Session,
	server: USER as Session,
	session: { data: USER, error: null, isPending: false } as Answer,
	listeners: new Set<() => void>(),
	set(session: Answer) {
		store.session = session;
		for (const listener of store.listeners) listener();
	},
};
const refetch = vi.fn(async (params?: { query?: { disableCookieCache?: boolean } }) => {
	const data = params?.query?.disableCookieCache ? store.server : store.cookie;
	store.set({ data, error: null, isPending: false });
});

// The module remembers an ended session, so every test loads it again.
let hooks: typeof import("../use-admin-session");
let unsaved: typeof import("../use-unsaved-changes");

function Editor({ dirty }: { dirty: boolean }) {
	unsaved.useUnsavedChanges(dirty);
	const { status, user, hadSession } = hooks.useAdminSession();
	const isOut = hooks.useSignedOut();
	return <output>{[status, user?.name ?? "nobody", hadSession, isOut].join(" ")}</output>;
}
const show = (dirty = false) => render(<Editor dirty={dirty} />);
const text = () => screen.getByRole("status").textContent;
const settle = () => act(async () => {});
const send = (type: string, target: EventTarget = window) =>
	act(async () => {
		target.dispatchEvent(new Event(type));
	});
const SIGNED_IN = "ready Rowan Ellis true false";
const SIGNED_OUT = "signed-out Rowan Ellis true true";

beforeEach(async () => {
	vi.clearAllMocks();
	store.cookie = USER;
	store.server = USER;
	store.session = { data: USER, error: null, isPending: false };
	auth.useSession.mockImplementation(() => ({
		...useSyncExternalStore(
			(listener) => {
				store.listeners.add(listener);
				return () => store.listeners.delete(listener);
			},
			() => store.session,
		),
		refetch,
	}));
	auth.getSession.mockImplementation(async () => ({ data: store.server, error: null }));
	vi.resetModules();
	unsaved = await import("../use-unsaved-changes");
	hooks = await import("../use-admin-session");
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("a session that ends", () => {
	it("stays signed out after a 401, whatever the cookie cache says", async () => {
		show(true);
		expect(text()).toBe(SIGNED_IN);
		store.server = null;
		await act(async () => hooks.reportSignedOut());
		expect(text()).toBe(SIGNED_OUT);
		// The cookie cache still answers with the user.
		await act(() => refetch());
		expect(text()).toBe(SIGNED_OUT);
	});

	it("keeps the person and the open work after an empty session answer", async () => {
		show(true);
		store.server = null;
		await act(async () => store.set({ data: null, error: null, isPending: false }));
		expect(text()).toBe(SIGNED_OUT);
	});

	it("comes back only when an uncached request returns a user", async () => {
		show(true);
		store.server = null;
		await act(async () => hooks.reportSignedOut());
		await send("focus");
		expect(text()).toBe(SIGNED_OUT);

		store.server = USER;
		await send("focus");
		await settle();
		expect(auth.getSession).toHaveBeenLastCalledWith({ query: { disableCookieCache: true } });
		expect(text()).toBe(SIGNED_IN);
	});

	it("does not take an answer from before the 401 for a new session", async () => {
		show(true);
		let answer: (value: unknown) => void = () => {};
		auth.getSession.mockImplementationOnce(
			() =>
				new Promise((resolve) => {
					answer = resolve;
				}),
		);
		await send("online");
		store.server = null;
		await act(async () => hooks.reportSignedOut());
		await act(async () => answer({ data: USER, error: null }));
		await settle();
		expect(text()).toBe(SIGNED_OUT);
	});

	it("does not trust a failed check either way", async () => {
		show(true);
		store.server = null;
		await act(async () => hooks.reportSignedOut());
		auth.getSession.mockRejectedValue(new TypeError("Failed to fetch"));
		await send("focus");
		expect(text()).toBe(SIGNED_OUT);
	});
});

describe("asking again", () => {
	it("asks the server, not the cookie cache, when the connection returns", async () => {
		show();
		auth.getSession.mockClear();
		store.server = null;
		await send("online");
		expect(auth.getSession).toHaveBeenCalledWith({ query: { disableCookieCache: true } });
		expect(text()).toBe(SIGNED_OUT);
	});

	it("stays signed in when that request fails", async () => {
		show();
		auth.getSession.mockResolvedValue({ data: null, error: { status: 503 } });
		await send("online");
		expect(text()).toBe(SIGNED_IN);
	});
});

it("does not call a first visit without a session an ended one", async () => {
	store.session = { data: null, error: null, isPending: false };
	show();
	await settle();
	expect(text()).toBe("signed-out nobody false false");
	await send("focus");
	expect(auth.getSession).not.toHaveBeenCalled();
});
