import { QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ToastOptions = {
	id?: string;
	action?: { label: string; onClick: (this: unknown, e: unknown) => void };
};
const toast = vi.hoisted(() => ({
	error: vi.fn((_text: string, options?: { id?: string }) => options?.id ?? 1),
	success: vi.fn(),
	dismiss: vi.fn(),
}));
const reportSignedOut = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/use-admin-session", () => ({ reportSignedOut }));
vi.mock("@linkden/env/web", () => ({
	env: { NEXT_PUBLIC_SERVER_URL: "https://api.linkden.test" },
}));

import { queryClient, trpcClient } from "../trpc";

const lastToast = () => toast.error.mock.calls.at(-1)?.[1] as ToastOptions | undefined;
const unauthorized = { message: "Authentication required", data: { httpStatus: 401 } };
const REFRESH = "Couldn't refresh. You're seeing the last loaded version.";

const stops: Array<() => void> = [];
/** A query that some screen shows: it has an observer. */
function onScreen(key: string, queryFn: () => Promise<unknown>, meta?: Record<string, unknown>) {
	const observer = new QueryObserver(queryClient, {
		queryKey: [key],
		queryFn,
		retry: false,
		meta,
	});
	const stop = observer.subscribe(() => {});
	stops.push(stop);
	return { stop, refetch: () => queryClient.refetchQueries({ queryKey: [key], exact: true }) };
}
const dataOf = (key: string) =>
	vi.waitFor(() => expect(queryClient.getQueryData([key])).toBe("ok"));

beforeEach(() => {
	vi.clearAllMocks();
});
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
	queryClient.clear();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("a failed background refresh", () => {
	it("shares one toast, and 'Try again' loads every query on screen in error", async () => {
		const a = vi.fn().mockResolvedValue("ok");
		const b = vi.fn().mockResolvedValue("ok");
		const [first, second] = [onScreen("a", a), onScreen("b", b)];
		await Promise.all([dataOf("a"), dataOf("b")]);
		a.mockRejectedValueOnce(new Error("API restarting"));
		b.mockRejectedValueOnce(new Error("API restarting"));
		await Promise.all([first.refetch(), second.refetch()]);

		expect(new Set(toast.error.mock.calls.map((call) => call[1]?.id))).toEqual(
			new Set(["refresh-failed"]),
		);
		expect(toast.error.mock.calls[0]?.[0]).toBe(REFRESH);
		const action = lastToast()?.action;
		if (!action) throw new Error("toast has no retry action");
		expect(action.label).toBe("Try again");
		// Sonner calls `toast.action.onClick.call(toast.action, event)`.
		expect(() => action.onClick.call(action, {})).not.toThrow();
		await vi.waitFor(() => {
			expect(a).toHaveBeenCalledTimes(3);
			expect(b).toHaveBeenCalledTimes(3);
		});
	});

	it("keeps the toast until the last failure on screen is gone", async () => {
		const a = vi.fn().mockResolvedValue("ok");
		const b = vi.fn().mockResolvedValue("ok");
		const [first, second] = [onScreen("a", a), onScreen("b", b)];
		await Promise.all([dataOf("a"), dataOf("b")]);
		a.mockRejectedValueOnce(new Error("x"));
		b.mockRejectedValueOnce(new Error("x"));
		await Promise.all([first.refetch(), second.refetch()]);

		await first.refetch();
		expect(toast.dismiss).not.toHaveBeenCalled();
		await second.refetch();
		await vi.waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith("refresh-failed"));
	});

	it("goes when only a query that says its own failure is left", async () => {
		const a = vi.fn().mockResolvedValue("ok");
		const quiet = vi.fn().mockResolvedValue("ok");
		const never = vi.fn().mockRejectedValue(new Error("x"));
		const first = onScreen("a", a);
		const second = onScreen("quiet", quiet, { skipErrorToast: true });
		onScreen("never", never);
		await Promise.all([dataOf("a"), dataOf("quiet")]);
		await vi.waitFor(() => expect(queryClient.getQueryState(["never"])?.status).toBe("error"));
		a.mockRejectedValueOnce(new Error("x"));
		quiet.mockRejectedValueOnce(new Error("x"));
		await Promise.all([first.refetch(), second.refetch()]);

		// "Try again" asks only for what the toast is about.
		lastToast()?.action?.onClick.call(undefined, {});
		await vi.waitFor(() => expect(a).toHaveBeenCalledTimes(3));
		expect(quiet).toHaveBeenCalledTimes(2);
		expect(never).toHaveBeenCalledOnce();

		a.mockRejectedValueOnce(new Error("x"));
		await first.refetch();
		expect(toast.dismiss).not.toHaveBeenCalled();
		await first.refetch();
		await vi.waitFor(() => expect(toast.dismiss).toHaveBeenCalledWith("refresh-failed"));
	});

	it("says nothing when nothing was loaded yet: the screen shows that", async () => {
		await queryClient
			.fetchQuery({
				queryKey: ["new"],
				queryFn: () => Promise.reject(new Error("x")),
				retry: false,
			})
			.catch(() => {});
		expect(toast.error).not.toHaveBeenCalled();
	});
});

describe("a 401", () => {
	it("reports the ended session and raises no toast", async () => {
		const queryFn = vi.fn().mockResolvedValue("ok");
		const query = onScreen("a", queryFn);
		await dataOf("a");
		queryFn.mockRejectedValueOnce(unauthorized);
		await query.refetch();
		expect(reportSignedOut).toHaveBeenCalledOnce();
		expect(toast.error).not.toHaveBeenCalled();
	});

	it("reports it from a mutation too", async () => {
		await queryClient
			.getMutationCache()
			.build(queryClient, { mutationFn: () => Promise.reject(unauthorized) })
			.execute(undefined)
			.catch(() => {});
		expect(reportSignedOut).toHaveBeenCalledOnce();
	});
});

describe("retries", () => {
	const { retry, networkMode } = queryClient.getDefaultOptions().queries ?? {};
	const ask = (failures: number, error: unknown) =>
		(retry as (failures: number, error: unknown) => boolean)(failures, error);

	it("does not ask again when the API said no, or while offline", () => {
		expect(networkMode).toBe("always");
		expect(ask(0, new Error("x"))).toBe(true);
		expect(ask(3, new Error("x"))).toBe(false);
		expect(ask(0, { data: { httpStatus: 503 } })).toBe(true);
		expect(ask(0, { data: { httpStatus: 429 } })).toBe(true);
		expect(ask(0, unauthorized)).toBe(false);
		vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
		expect(ask(0, new Error("x"))).toBe(false);
	});
});

describe("the 30 second limit", () => {
	/** Requests that never answer, unless they are aborted. */
	function hang() {
		const requests: Array<{ path: string; aborted: boolean }> = [];
		vi.stubGlobal(
			"fetch",
			vi.fn((url: string, init?: RequestInit) => {
				const request = {
					path: new URL(url).pathname.replace("/trpc/", ""),
					aborted: false,
				};
				requests.push(request);
				return new Promise((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => {
						request.aborted = true;
						reject(init.signal?.reason);
					});
				});
			}),
		);
		return requests;
	}
	type Call = { mutate: (input: never, options?: { context?: object }) => Promise<unknown> };
	const call = (path: string): Call => {
		const [router = "", procedure = ""] = path.split(".");
		return (trpcClient as unknown as Record<string, Record<string, Call>>)[router]?.[
			procedure
		] as Call;
	};

	it.each([
		"settings.update",
		"settings.updateBulk",
		"blocks.update",
		"blocks.toggleEnabled",
		"blocks.reorder",
		"social.updateBulk",
		"vcard.updateConfig",
		"wallet.updateConfig",
		"wallet.updateSigningKeys",
		"forms.setRead",
		"forms.markAllRead",
	])("aborts %s", async (path) => {
		vi.useFakeTimers();
		const requests = hang();
		const failed = call(path)
			.mutate({} as never)
			.then(
				() => null,
				(error: unknown) => error,
			);
		await vi.advanceTimersByTimeAsync(29_900);
		expect(requests).toEqual([{ path, aborted: false }]);
		await vi.advanceTimersByTimeAsync(200);
		expect(requests).toEqual([{ path, aborted: true }]);
		const { saveFailureReason } = await import("@/components/admin/settings/mutation-error");
		expect(saveFailureReason(await failed)).toBe("The server took too long to answer.");
	});

	it.each([
		"blocks.create",
		"blocks.publishAll",
		"blocks.delete",
		"backup.import",
		"publication.publish",
		"forms.deleteMultiple",
	])("never aborts %s", async (path) => {
		vi.useFakeTimers();
		const requests = hang();
		void call(path)
			.mutate({} as never)
			.catch(() => {});
		await vi.advanceTimersByTimeAsync(600_000);
		expect(requests).toEqual([{ path, aborted: false }]);
	});

	it("leaves the calls made at the same moment alone", async () => {
		vi.useFakeTimers();
		const requests = hang();
		for (const path of ["blocks.delete", "settings.updateBulk", "forms.markRead"]) {
			void call(path)
				.mutate({} as never)
				.catch(() => {});
		}
		await vi.advanceTimersByTimeAsync(31_000);
		expect(requests.filter((request) => request.aborted).map((request) => request.path)).toEqual([
			"settings.updateBulk",
		]);
		expect(requests).toHaveLength(2);
	});

	it("keeps to the deadline of a form that already spent time reading", async () => {
		vi.useFakeTimers();
		const requests = hang();
		void call("settings.updateBulk")
			.mutate([] as never, { context: { deadline: Date.now() + 5_000 } })
			.catch(() => {});
		await vi.advanceTimersByTimeAsync(5_100);
		expect(requests[0]?.aborted).toBe(true);
	});
});
