import { PUBLICATION_QUEUE_TIMEOUT_MS } from "@linkden/validators/publication";
import { QueryClient, QueryClientProvider, type QueryObserverOptions } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicationStatus } from "@/lib/publication-state";

const api = vi.hoisted(() => ({
	status: vi.fn(),
	request: vi.fn(),
	unsaved: false,
	timezone: null as string | null,
}));
const toast = vi.hoisted(() => ({
	success: vi.fn(),
	info: vi.fn(),
	error: vi.fn(),
	dismiss: vi.fn(),
}));
const KEY = ["publication-status"];
vi.mock("@/utils/trpc", () => ({
	trpc: {
		settings: {
			get: {
				queryOptions: () => ({
					queryKey: ["timezone"],
					queryFn: async () => (api.timezone === null ? null : { value: api.timezone }),
				}),
			},
		},
		publication: {
			status: { queryOptions: () => ({ queryKey: KEY, queryFn: api.status }) },
			request: {
				mutationOptions: (options: Record<string, unknown>) => ({
					...options,
					mutationFn: api.request,
				}),
			},
		},
	},
}));
vi.mock("@/hooks/use-unsaved-changes", () => ({ useAnyUnsaved: () => api.unsaved }));
vi.mock("sonner", () => ({ toast }));

import { StatePill } from "../state-pill";

const digest = "a".repeat(64);
const approvalDigest = "c".repeat(64);
function metadata(status: "draft" | "publishing" | "published" | "failed") {
	return {
		revision: "revision-one",
		sourceDigest: digest,
		approvedSourceDigest: approvalDigest,
		approvalRevision: "revision-one",
		requestKind: "manual" as const,
		targetId: "approved-staging",
		rendererSourceId: "renderer-one",
		publicOrigin: "https://profile.example.test",
		status,
		createdAt: new Date().toISOString(),
		startedAt: null,
		finishedAt: null,
		nextVisibilityBoundary: null,
		artifactDigest: null,
		deploymentId: null,
		providerVersionId: null,
		failureCode: null,
	};
}
function status(overrides: Partial<PublicationStatus> = {}): PublicationStatus {
	return {
		mode: "static",
		status: "draft",
		available: true,
		unavailableReason: null,
		sourceDigest: digest,
		approvalDigest,
		hasUnpublishedChanges: true,
		current: null,
		lastGood: null,
		liveVerified: false,
		recoveryRequired: false,
		nextVisibilityBoundary: null,
		scheduler: {
			configured: false,
			cadenceMinutes: 5,
			approvalAvailable: false,
			overdue: false,
			lastAttemptAt: null,
			failureCode: null,
		},
		limits: {
			minIntervalMs: 60_000,
			dailyRequests: 20,
			retainedRevisions: 100,
			snapshotBytes: 1024 * 1024,
		},
		...overrides,
	};
}

const NOT_IN_TIME = "Publishing didn't start in time. Check the status, then publish again.";

const clients: QueryClient[] = [];
function renderPill(initial?: { data: PublicationStatus; updatedAt: number }) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
	});
	clients.push(client);
	if (initial) client.setQueryData(KEY, initial.data, { updatedAt: initial.updatedAt });
	render(
		<QueryClientProvider client={client}>
			<StatePill />
		</QueryClientProvider>,
	);
	return client;
}
const READY = "Ready to publish";
const nameOf = (label: string) => `${label === READY ? "Publish" : "Publishing"}: ${label}`;
async function open(label = READY) {
	const trigger = await screen.findByRole("button", { name: nameOf(label) });
	fireEvent.click(trigger);
	// The state is the popover's title.
	await screen.findByRole("dialog", { name: label });
	return trigger;
}
/** Whether the header has room for the state's word. A hidden word is 0px wide. */
const setWide = (isWide: boolean) =>
	vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(isWide ? 120 : 0);
/** It stays focusable while off, so it has aria-disabled in place of disabled. */
const isOff = () =>
	screen.getByRole("button", { name: "Publish" }).getAttribute("aria-disabled") === "true";
beforeEach(() => {
	setWide(true);
	api.unsaved = false;
	api.timezone = null;
	api.status.mockReset().mockResolvedValue(status());
	api.request.mockReset().mockResolvedValue({ deduplicated: false, dispatched: true });
	vi.clearAllMocks();
});
afterEach(() => {
	cleanup();
	for (const client of clients.splice(0)) client.clear();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("explicit publication control", () => {
	it("shows unavailable publishing without claiming Published or making a request", async () => {
		api.status.mockResolvedValue(
			status({
				available: false,
				unavailableReason: "Publishing isn't set up on this server. See the hosting guide.",
				sourceDigest: null,
				hasUnpublishedChanges: null,
			}),
		);
		renderPill();
		await open("Publishing not set up");
		expect(screen.queryByText("Publish changes")).toBeNull();
		const guide = screen.getByRole("link", { name: /^hosting guide/ });
		expect(guide.getAttribute("href")).toMatch(/#split-deployment-and-public-publication$/);
		expect(guide.getAttribute("target")).toBe("_blank");
		expect(guide.parentElement?.textContent).toBe(
			"Publishing isn't set up on this server. See the hosting guide (opens in new tab). What you save is kept, but it won't reach your page yet.",
		);
		expect(screen.getByRole("link", { name: "See drafts" }).getAttribute("href")).toBe(
			"/admin/links?filter=drafts",
		);
		expect(isOff()).toBe(true);
		expect(screen.queryByText("Published", { exact: true })).toBeNull();
		expect(api.request).not.toHaveBeenCalled();
	});

	it("requests only after an explicit click, with the source digest the admin reviewed", async () => {
		api.request.mockImplementation(async () => {
			api.status.mockResolvedValue(
				status({ current: metadata("draft"), hasUnpublishedChanges: false }),
			);
			return { ...metadata("draft"), deduplicated: false, dispatched: true };
		});
		renderPill();
		await open();
		expect(api.request).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Publish" }));
		await waitFor(() => expect(api.request).toHaveBeenCalledTimes(1));
		expect(api.request.mock.calls[0]?.[0]).toEqual({
			expectedSourceDigest: digest,
			expectedApprovalDigest: approvalDigest,
		});
		expect(await screen.findByRole("button", { name: "Publishing: Publishing" })).toBeTruthy();
		expect(isOff()).toBe(true);
		expect(toast.success).toHaveBeenCalledWith("Publishing started", expect.anything());
	});

	it("keeps saved-source publishing disabled while any form has unsaved changes", async () => {
		api.unsaved = true;
		renderPill();
		await open("Unsaved changes");
		expect(screen.getByText("Save or discard your changes, then publish.")).toBeTruthy();
		const publish = screen.getByRole("button", { name: "Publish" });
		fireEvent.click(publish);
		expect(api.request).not.toHaveBeenCalled();
		// The button that is off says why.
		const reason = document.getElementById(publish.getAttribute("aria-describedby") ?? "");
		expect(reason?.textContent).toBe("Save or discard your changes, then publish.");
		cleanup();

		api.unsaved = false;
		renderPill();
		await open();
		expect(screen.getByRole("button", { name: "Publish" }).hasAttribute("aria-describedby")).toBe(
			false,
		);
	});

	it("still links the hosting guide while a form has unsaved changes", async () => {
		api.unsaved = true;
		api.status.mockResolvedValue(
			status({
				available: false,
				unavailableReason: "Publishing isn't set up on this server. See the hosting guide.",
			}),
		);
		renderPill();
		await open("Unsaved changes");
		expect(screen.getByRole("link", { name: /^hosting guide/ })).toBeTruthy();
		expect(isOff()).toBe(true);
	});

	it("coalesces rapid repeated clicks while the request is still pending", async () => {
		let finish: (value: { deduplicated: boolean; dispatched: boolean }) => void = () => {};
		api.request.mockImplementation(
			() =>
				new Promise((resolve) => {
					finish = resolve;
				}),
		);
		renderPill();
		await open();
		const publish = screen.getByRole("button", { name: "Publish" });
		act(() => {
			fireEvent.click(publish);
			fireEvent.click(publish);
		});
		await waitFor(() => expect(api.request).toHaveBeenCalledTimes(1));
		const busy = screen.getByRole("button", { name: "Publishing…" });
		expect(busy.getAttribute("aria-busy")).toBe("true");
		await act(async () => {
			finish({ deduplicated: false, dispatched: true });
		});
	});

	it("does not request another unchanged, verified revision", async () => {
		api.status.mockResolvedValue(
			status({
				status: "published",
				current: metadata("published"),
				lastGood: metadata("published"),
				hasUnpublishedChanges: false,
				liveVerified: true,
			}),
		);
		renderPill();
		await open("Published");
		expect(screen.getByText("Your page is up to date.")).toBeTruthy();
		expect(isOff()).toBe(true);
		const page = screen.getByRole("link", { name: /^View page/ });
		expect(page.getAttribute("href")).toBe("https://profile.example.test/");
		expect(page.querySelector("svg")).not.toBeNull();
		expect(api.request).not.toHaveBeenCalled();
	});

	it("guards approval of future-only edits even when the visible source digest is unchanged", async () => {
		const futureDigest = "d".repeat(64);
		api.status.mockResolvedValue(
			status({
				current: metadata("published"),
				approvalDigest: futureDigest,
				hasUnpublishedChanges: true,
			}),
		);
		renderPill();
		await open();
		fireEvent.click(screen.getByRole("button", { name: "Publish" }));
		await waitFor(() => expect(api.request).toHaveBeenCalledTimes(1));
		expect(api.request.mock.calls[0]?.[0]).toEqual({
			expectedSourceDigest: digest,
			expectedApprovalDigest: futureDigest,
		});
	});

	it("describes configured scheduling and overdue state without rendering provider failure codes", async () => {
		api.status.mockResolvedValue(
			status({
				nextVisibilityBoundary: "2026-12-01T21:00:00.000Z",
				scheduler: {
					configured: true,
					cadenceMinutes: 5,
					approvalAvailable: true,
					overdue: true,
					lastAttemptAt: null,
					failureCode: "RAW_PROVIDER_DETAIL",
				},
			}),
		);
		renderPill();
		await open();
		expect(
			screen.getByText(/LinkDen checks schedules every 5 minutes, then publishes/),
		).toBeTruthy();
		expect(
			screen.getByText(
				"The last scheduled publish didn't work, and a scheduled block is overdue. Publish now to update your page.",
			),
		).toBeTruthy();
		expect(screen.queryByText("RAW_PROVIDER_DETAIL")).toBeNull();
		expect(api.request).not.toHaveBeenCalled();
	});

	it.each([
		["ready", READY, {}, true],
		["unsaved edits", "Unsaved changes", {}, false],
		["a publishing revision", "Publishing", { current: metadata("publishing") }, false],
		[
			"content that blocks it",
			"Can't publish yet",
			{ available: false, contentBlocked: true, unavailableReason: "Fix it." },
			false,
		],
		[
			"a failed publish",
			"Publishing failed",
			{ status: "failed", current: metadata("failed") },
			false,
		],
	] satisfies [string, string, Partial<PublicationStatus>, boolean][])(
		"says Publish now only when Publish can be pressed (%s)",
		async (name, label, overrides, canPublish) => {
			api.unsaved = name === "unsaved edits";
			const { scheduler } = status();
			api.status.mockResolvedValue(
				status({ scheduler: { ...scheduler, overdue: true }, ...overrides }),
			);
			renderPill();
			await open(label);
			expect(screen.getByText(/^A scheduled block is overdue\./).textContent).toBe(
				`A scheduled block is overdue.${canPublish ? " Publish now to update your page." : ""}`,
			);
			if (canPublish) expect(isOff()).toBe(false);
		},
	);

	it("keeps no claim about the live page after a failed check", async () => {
		const { scheduler } = status();
		api.status.mockResolvedValue(
			status({
				status: "published",
				current: metadata("published"),
				lastGood: metadata("published"),
				hasUnpublishedChanges: false,
				liveVerified: true,
				nextVisibilityBoundary: "2026-12-01T21:00:00.000Z",
				scheduler: { ...scheduler, overdue: true },
			}),
		);
		renderPill();
		await open("Published");
		expect(screen.getByText("Live version")).toBeTruthy();
		api.status.mockRejectedValue(new Error("down"));
		fireEvent.click(screen.getByRole("button", { name: "Check status" }));
		await screen.findByRole("dialog", { name: "Status unknown" });
		expect(
			screen.getByText("Last published version. LinkDen can't confirm it is still live."),
		).toBeTruthy();
		expect(screen.queryByText("Live version")).toBeNull();
		expect(screen.queryByRole("link", { name: /^View page/ })).toBeNull();
		expect(screen.queryByText(/Next one due|overdue|Scheduled blocks/)).toBeNull();
	});

	it.each([
		["America/Chicago", /3:00\sPM/],
		["", /9:00\sPM UTC/],
		[null, /9:00\sPM UTC/],
	])("shows the next change in the timezone setting (%j), UTC when unset", async (zone, time) => {
		api.timezone = zone;
		api.status.mockResolvedValue(status({ nextVisibilityBoundary: "2026-12-01T21:00:00.000Z" }));
		renderPill();
		await open();
		expect(await screen.findByText(time)).toBeTruthy();
	});

	it.each([
		["Publishing has already started", { current: metadata("draft") }],
		["Publishing has already started", { current: metadata("publishing") }],
		[
			"Your page is already up to date",
			{ status: "published", current: metadata("published"), liveVerified: true },
		],
		[
			"No new publish was started. Check the publishing status.",
			{ status: "published", current: metadata("published"), liveVerified: false },
		],
		["No new publish was started. Check the publishing status.", null],
	] satisfies [string, Partial<PublicationStatus> | null][])(
		"explains a duplicate from the status read after it: %s",
		async (message, after) => {
			api.request.mockImplementation(async () => {
				if (after) api.status.mockResolvedValue(status({ hasUnpublishedChanges: false, ...after }));
				else api.status.mockRejectedValue(new Error("down"));
				return { ...metadata("published"), deduplicated: true, dispatched: false };
			});
			renderPill();
			await open();
			fireEvent.click(screen.getByRole("button", { name: "Publish" }));
			await waitFor(() => expect(toast.info).toHaveBeenCalledWith(message, expect.anything()));
			expect(toast.success).not.toHaveBeenCalled();
			expect(api.request).toHaveBeenCalledTimes(1);
		},
	);

	it("does not call an old receipt Published when live state is unverified", async () => {
		api.status.mockResolvedValue(
			status({
				status: "published",
				current: metadata("published"),
				lastGood: metadata("published"),
				hasUnpublishedChanges: false,
				liveVerified: false,
			}),
		);
		renderPill();
		await open("Status unknown");
		expect(screen.queryByRole("button", { name: "Publishing: Published" })).toBeNull();
		expect(screen.queryByRole("link", { name: /^View page/ })).toBeNull();
		expect(screen.getByText(/LinkDen can't confirm it is still live/)).toBeTruthy();
	});

	it("keeps last-good history unverified and blocks retry during recovery", async () => {
		api.status.mockResolvedValue(
			status({
				status: "failed",
				available: false,
				recoveryRequired: true,
				current: { ...metadata("failed"), failureCode: "provider-secret-must-not-render" },
				lastGood: metadata("published"),
				liveVerified: false,
			}),
		);
		renderPill();
		await open("Publishing failed");
		expect(screen.getByText(/Last published version\. LinkDen can't confirm/)).toBeTruthy();
		expect(screen.getByText(/publishing is paused/)).toBeTruthy();
		const guide = screen.getByRole("link", { name: /^Cloudflare guide/ });
		expect(guide.getAttribute("href")).toBe(
			"https://mrdemonwolf.github.io/linkden/docs/self-hosting/cloudflare#recover-publishing",
		);
		// Easy to hit: 28px for a mouse, 48px for a finger.
		expect([...guide.classList]).toEqual(
			expect.arrayContaining(["py-1.25", "pointer-coarse:py-3.75"]),
		);
		expect(screen.queryByRole("link", { name: /^View page/ })).toBeNull();
		expect(screen.queryByText("provider-secret-must-not-render")).toBeNull();
		expect(isOff()).toBe(true);
	});

	it.each([
		[true, /tidy your name\. Your last published version is still up\./],
		[false, /tidy your name\.$/],
	])(
		"explains a content failure the owner can fix (live verified: %s)",
		async (liveVerified, text) => {
			api.status.mockResolvedValue(
				status({
					status: "failed",
					current: { ...metadata("failed"), failureCode: "content_og_name" },
					failureMessage: "Please tidy your name.",
					liveVerified,
				}),
			);
			renderPill();
			await open("Publishing failed");
			expect(screen.getByText(text).textContent).toMatch(/^Publishing failed\. Please/);
			expect(screen.queryByText(/content_og_name/)).toBeNull();
		},
	);

	it("reports a safe failure and supports manual status refresh", async () => {
		api.status.mockRejectedValue(new Error("RAW_PROVIDER_SECRET"));
		renderPill();
		await open("Status unknown");
		expect(screen.queryByText("RAW_PROVIDER_SECRET")).toBeNull();
		expect(screen.getByText(/Couldn't check the status\./)).toBeTruthy();
		api.status.mockResolvedValue(status());
		fireEvent.click(screen.getByRole("button", { name: "Check status" }));
		expect(await screen.findByRole("button", { name: "Publish: Ready to publish" })).toBeTruthy();
		expect(api.request).not.toHaveBeenCalled();
	});

	it.each([false, true])(
		"describes retained live state only when verified (%s)",
		async (liveVerified) => {
			api.status.mockResolvedValue(
				status({
					status: "failed",
					current: metadata("failed"),
					lastGood: liveVerified ? metadata("published") : null,
					liveVerified,
				}),
			);
			renderPill();
			await open("Publishing failed");
			expect(
				screen.getByText(
					liveVerified
						? /Your last published version is still up/
						: /LinkDen can't confirm that a page is live/,
				),
			).toBeTruthy();
		},
	);

	it.each([
		["before a first answer", false],
		["after a good one", true],
	])("reads the same failure out again, and keeps the popover (%s)", async (_, hadAnswer) => {
		if (hadAnswer) api.status.mockResolvedValueOnce(status());
		api.status.mockRejectedValueOnce(new Error("down"));
		renderPill();
		if (hadAnswer) {
			await open();
			fireEvent.click(screen.getByRole("button", { name: "Check status" }));
			await screen.findByRole("dialog", { name: "Status unknown" });
		} else await open("Status unknown");
		const region = screen.getByRole("status");
		const words = region.firstElementChild;
		expect(words?.textContent).toBe("Publishing: Status unknown");

		let fail: (error: Error) => void = () => {};
		api.status.mockImplementationOnce(
			() =>
				new Promise((_, reject) => {
					fail = reject;
				}),
		);
		const check = screen.getByRole("button", { name: "Check status" });
		check.focus();
		fireEvent.click(check);
		await waitFor(() => expect(check.getAttribute("aria-busy")).toBe("true"));
		expect(screen.getByRole("dialog", { name: "Status unknown" })).toBeTruthy();
		expect(document.activeElement).toBe(check);
		// Nothing has happened yet, so nothing is said.
		expect(region.firstElementChild).toBe(words);

		await act(async () => fail(new Error("down")));
		await waitFor(() => expect(region.firstElementChild).not.toBe(words));
		expect(screen.getByRole("status")).toBe(region);
		expect(region.textContent).toBe("Publishing: Status unknown");
		expect(document.activeElement).toBe(check);
	});

	it("keeps provider failure details out of publication feedback", async () => {
		api.request.mockRejectedValue({ message: "RAW_PROVIDER_SECRET", data: { httpStatus: 500 } });
		renderPill();
		await open();
		fireEvent.click(screen.getByRole("button", { name: "Publish" }));
		await waitFor(() =>
			expect(toast.error).toHaveBeenCalledWith(
				"Couldn't start publishing. Check the status, then try again.",
				expect.anything(),
			),
		);
		expect(screen.queryByText("RAW_PROVIDER_SECRET")).toBeNull();
	});

	it("closes with Escape and returns keyboard focus to its trigger", async () => {
		renderPill();
		const trigger = await open();
		fireEvent.keyDown(screen.getByRole("button", { name: "Check status" }), { key: "Escape" });
		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(trigger));
	});

	it("polls only a pending available job for two minutes; manual refresh restarts the window", async () => {
		api.status.mockResolvedValue(
			status({
				current: metadata("publishing"),
				status: "publishing",
				hasUnpublishedChanges: false,
			}),
		);
		const client = renderPill();
		await open("Publishing");
		const query = client.getQueryCache().find({ queryKey: KEY })!;
		const interval = (
			query.options as typeof query.options & Pick<QueryObserverOptions, "refetchInterval">
		).refetchInterval;
		expect(typeof interval).toBe("function");
		if (typeof interval !== "function") throw new Error("Expected bounded job polling");
		expect(interval(query)).toBe(10_000);
		const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 120_001);
		expect(interval(query)).toBe(false);
		fireEvent.click(screen.getByRole("button", { name: "Check status" }));
		await waitFor(() => expect(api.status).toHaveBeenCalledTimes(2));
		const resumed = (
			query.options as typeof query.options & Pick<QueryObserverOptions, "refetchInterval">
		).refetchInterval;
		expect(typeof resumed === "function" && resumed(query)).toBe(10_000);
		clock.mockRestore();
		await act(async () => {
			client.setQueryData(KEY, status({ available: false }));
		});
		expect(interval(query)).toBe(false);
	});

	describe("the two minutes of checking", () => {
		const publishing = () =>
			status({
				status: "publishing",
				current: metadata("publishing"),
				hasUnpublishedChanges: false,
			});
		const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
		const spinning = () => document.querySelector("[class*='animate-spin']");
		const reads = () => api.status.mock.calls.length;
		beforeEach(() => vi.useFakeTimers());

		it("gives a version first seen late its own two minutes", async () => {
			api.status.mockResolvedValue(
				status({
					status: "published",
					current: metadata("published"),
					hasUnpublishedChanges: false,
					liveVerified: true,
				}),
			);
			const client = renderPill();
			await advance(180_000);
			expect(reads()).toBe(1);
			api.status.mockResolvedValue(publishing());
			await act(() => client.invalidateQueries({ queryKey: KEY }));
			expect(reads()).toBe(2);
			await advance(30_000);
			expect(reads()).toBeGreaterThanOrEqual(4);
		});

		it("stops turning and says so after two minutes, then looks again on the way back", async () => {
			api.status.mockResolvedValue(publishing());
			renderPill();
			await advance(0);
			expect(spinning()).toBeTruthy();
			await advance(130_000);
			const stoppedAt = reads();
			fireEvent.click(screen.getByRole("button", { name: "Publishing: Publishing" }));
			await advance(0);
			expect(
				screen.getByText(
					"Publishing now. LinkDen stopped checking after 2 minutes. Choose Check status to look again.",
				),
			).toBeTruthy();
			expect(spinning()).toBeNull();
			await advance(60_000);
			expect(reads()).toBe(stoppedAt);

			act(() => void document.dispatchEvent(new Event("visibilitychange")));
			await advance(0);
			expect(reads()).toBe(stoppedAt + 1);
			expect(spinning()).toBeTruthy();
			expect(screen.getByText("Publishing now.")).toBeTruthy();
		});

		it("stays quiet after an error", async () => {
			api.status.mockResolvedValue(publishing());
			renderPill();
			await advance(0);
			api.status.mockRejectedValue(new Error("down"));
			await advance(10_000);
			const after = reads();
			await advance(60_000);
			expect(reads()).toBe(after);
		});
	});

	it("refreshes an expired queued revision before enabling a request with the current digest", async () => {
		const now = Date.now();
		const queued = {
			...metadata("draft"),
			nextVisibilityBoundary: new Date(now - 10_000).toISOString(),
		};
		const currentDigest = "b".repeat(64);
		api.status.mockResolvedValue(status({ current: queued, sourceDigest: currentDigest }));
		renderPill({ data: status({ current: queued }), updatedAt: now - 20_000 });
		await open();
		expect(screen.getByText(NOT_IN_TIME)).toBeTruthy();
		expect(isOff()).toBe(true);
		expect(api.status).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Check status" }));
		await waitFor(() => expect(isOff()).toBe(false));
		fireEvent.click(screen.getByRole("button", { name: "Publish" }));
		await waitFor(() => expect(api.request).toHaveBeenCalledTimes(1));
		expect(api.request.mock.calls[0]?.[0]).toEqual({
			expectedSourceDigest: currentDigest,
			expectedApprovalDigest: approvalDigest,
		});
	});

	it("continues blocking an active Publishing job after a visibility boundary passes", async () => {
		api.status.mockResolvedValue(
			status({
				status: "publishing",
				current: {
					...metadata("publishing"),
					createdAt: new Date(Date.now() - PUBLICATION_QUEUE_TIMEOUT_MS - 1000).toISOString(),
					nextVisibilityBoundary: new Date(Date.now() - 1000).toISOString(),
				},
			}),
		);
		renderPill();
		await open("Publishing");
		expect(isOff()).toBe(true);
		expect(api.request).not.toHaveBeenCalled();
	});

	it("requires a fresh check after an unclaimed queued job times out, then permits an explicit retry", async () => {
		const now = Date.now();
		const expiry = now - 10_000;
		const queued = {
			...metadata("draft"),
			createdAt: new Date(expiry - PUBLICATION_QUEUE_TIMEOUT_MS).toISOString(),
			nextVisibilityBoundary: new Date(now + 60 * 60_000).toISOString(),
		};
		api.status.mockResolvedValue(status({ current: queued, hasUnpublishedChanges: false }));
		renderPill({ data: status({ current: queued }), updatedAt: now - 20_000 });
		await open();
		expect(screen.getByText(NOT_IN_TIME)).toBeTruthy();
		expect(isOff()).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Check status" }));
		await waitFor(() => expect(isOff()).toBe(false));
		fireEvent.click(screen.getByRole("button", { name: "Publish" }));
		await waitFor(() => expect(api.request).toHaveBeenCalledTimes(1));
		expect(api.request.mock.calls[0]?.[0]).toEqual({
			expectedSourceDigest: digest,
			expectedApprovalDigest: approvalDigest,
		});
	});

	it.each([
		["publishing", "Publishing", 10_000],
		["published", "Can't publish yet", false],
		["failed", "Can't publish yet", false],
	] as const)(
		"with a %s revision, unpublishable saved content reads %s, not Publishing not set up",
		async (current, label, poll) => {
			api.status.mockResolvedValue(
				status({
					available: false,
					contentBlocked: true,
					unavailableReason: "The vCard block has no contact details.",
					sourceDigest: null,
					approvalDigest: null,
					hasUnpublishedChanges: null,
					current: metadata(current),
				}),
			);
			const client = renderPill();
			await open(label);
			expect(screen.getByText(/The vCard block has no contact details\./)).toBeTruthy();
			expect(isOff()).toBe(true);
			const query = client.getQueryCache().find({ queryKey: KEY })!;
			const { refetchInterval } = query.options as typeof query.options &
				Pick<QueryObserverOptions, "refetchInterval">;
			expect(typeof refetchInterval === "function" && refetchInterval(query)).toBe(poll);
		},
	);

	it.each([
		[
			"failed",
			{
				status: "failed",
				current: { ...metadata("failed"), failureCode: "content_images" },
				failureMessage: "The images are too large.",
				liveVerified: true,
			},
			"Publishing failed. The images are too large. Your last published version is still up.",
		],
		[
			"failed without an owner-facing reason",
			{ status: "failed", current: metadata("failed") },
			"Publishing failed.",
		],
		[
			"timed out",
			{
				current: {
					...metadata("draft"),
					createdAt: new Date(Date.now() - PUBLICATION_QUEUE_TIMEOUT_MS - 1000).toISOString(),
				},
			},
			"Publishing didn't start in time.",
		],
		[
			"reached a scheduled change",
			{
				current: {
					...metadata("draft"),
					nextVisibilityBoundary: new Date(Date.now() - 1000).toISOString(),
				},
			},
			"Publishing didn't start in time.",
		],
	] satisfies [string, Partial<PublicationStatus>, string][])(
		"still reports a publication that %s when the saved content is also blocked",
		async (_case, overrides, outcome) => {
			api.status.mockResolvedValue(
				status({
					available: false,
					contentBlocked: true,
					unavailableReason: "The contact form needs a CAPTCHA.",
					sourceDigest: null,
					approvalDigest: null,
					hasUnpublishedChanges: null,
					...overrides,
				}),
			);
			renderPill();
			await open("Can't publish yet");
			expect(
				screen.getByText(
					`${outcome} Fix this before you publish again: The contact form needs a CAPTCHA.`,
				),
			).toBeTruthy();
		},
	);

	it("does not blame scheduling for a failed publication when scheduling is off", async () => {
		const base = status();
		api.status.mockResolvedValue(
			status({
				status: "failed",
				current: { ...metadata("failed"), failureCode: "build_failed" },
				scheduler: { ...base.scheduler, failureCode: "build_failed" },
			}),
		);
		renderPill();
		await open("Publishing failed");
		expect(screen.queryByText(/The last scheduled publish/)).toBeNull();
	});

	it("keeps a target that is not available from reading as Publishing", async () => {
		api.status.mockResolvedValue(
			status({
				available: false,
				current: metadata("publishing"),
				unavailableReason: "Publication source is unavailable",
			}),
		);
		renderPill();
		await open("Publishing not set up");
		expect(isOff()).toBe(true);
	});
});

describe("where a save is live at once", () => {
	const direct = () =>
		status({ mode: "direct", available: false, sourceDigest: null, unavailableReason: "Off" });

	it("shows nothing once everything is saved", async () => {
		api.status.mockResolvedValue(direct());
		renderPill();
		await waitFor(() => expect(api.status).toHaveBeenCalled());
		await act(async () => {});
		expect(screen.queryByRole("button")).toBeNull();
		expect(document.body.textContent).toBe("");
		// The live region stays, for the day the mode changes.
		expect(screen.getByRole("status").textContent).toBe("");
	});

	it("says Unsaved changes in plain text, from 768px only", async () => {
		api.unsaved = true;
		api.status.mockResolvedValue(direct());
		renderPill();
		await act(async () => {});
		const text = screen.getByText("Unsaved changes");
		expect(text.className).toContain("hidden");
		expect(text.className).toContain("md:inline-flex");
		expect(text.className).toContain("text-warning");
		expect(screen.queryByRole("button")).toBeNull();
	});
});

describe("the pill's word and icon", () => {
	const classesOf = (element: Element | null | undefined) => element?.getAttribute("class") ?? "";

	it("is ready while nothing was published yet, or saved content differs", async () => {
		api.status.mockResolvedValue(
			status({ unavailableReason: "Published", hasUnpublishedChanges: true }),
		);
		renderPill();
		const pill = await screen.findByRole("button", { name: "Publish: Ready to publish" });
		// One word on a phone, no icon; the whole state from 30rem.
		const short = [...pill.querySelectorAll("span")].find((e) => e.textContent === "Publish");
		expect(classesOf(short)).toContain("@min-[30rem]:hidden");
		expect(classesOf(screen.getAllByText("Ready to publish")[0])).toContain("@max-[30rem]:hidden");
		expect(classesOf(pill.querySelector("svg"))).toContain("@max-[30rem]:hidden");
	});

	it.each([
		["Publishing not set up", { available: false, unavailableReason: "Not set up" }],
		["Publishing failed", { status: "failed", current: metadata("failed") }],
		["Publishing", { status: "publishing", current: metadata("publishing") }],
	] satisfies [string, Partial<PublicationStatus>][])(
		"shows an icon and %s, and on a narrow phone a 44px icon button",
		async (label, overrides) => {
			api.status.mockResolvedValue(status(overrides));
			renderPill();
			const pill = await screen.findByRole("button", { name: `Publishing: ${label}` });
			const [icon, chevron] = pill.querySelectorAll("svg");
			expect(classesOf(icon)).not.toContain("hidden");
			expect(classesOf(icon).split(" ")).toContain("size-4");
			expect(pill.className).toContain("@max-[30rem]:size-[44px]!");
			expect(classesOf(pill.querySelector("span"))).toContain("@max-[30rem]:hidden");
			expect(pill.textContent).toBe(label);
			expect(chevron?.getAttribute("aria-hidden")).toBe("true");
			expect(classesOf(chevron)).toContain("hidden size-3.5");
			expect(classesOf(chevron)).toContain("md:@min-[30rem]:block");
		},
	);

	it("says Unsaved changes from 30rem, and is an icon below that", async () => {
		api.unsaved = true;
		renderPill();
		const pill = await screen.findByRole("button", { name: "Publishing: Unsaved changes" });
		expect(classesOf(pill.querySelector("span"))).toBe("@max-[30rem]:hidden");
		expect(pill.className).toContain("@max-[30rem]:size-[44px]!");
	});

	it("names an icon-only state in a tooltip", async () => {
		api.status.mockResolvedValue(status({ available: false }));
		const focusPill = async () => {
			renderPill();
			const pill = await screen.findByRole("button", { name: "Publishing: Publishing not set up" });
			fireEvent.focus(pill);
		};
		const tooltip = () => document.querySelector('[data-slot="tooltip-content"]');
		setWide(false);
		await focusPill();
		await waitFor(() => expect(tooltip()?.textContent).toBe("Publishing: Publishing not set up"));
		cleanup();
		setWide(true);
		await focusPill();
		await act(async () => {});
		expect(tooltip()).toBeNull();
	});

	it("reads out changes from a status outside the button", async () => {
		renderPill();
		await screen.findByRole("button", { name: "Publish: Ready to publish" });
		const region = screen.getByRole("status");
		expect(region.closest("button")).toBeNull();
		expect(region.textContent).toBe("Publishing: Ready to publish");
	});

	it("says a schedule won't run by itself only when a block is scheduled", async () => {
		renderPill();
		await open();
		expect(screen.queryByText(/won't change on their own/)).toBeNull();
		cleanup();
		api.status.mockResolvedValue(status({ nextVisibilityBoundary: "2026-12-01T21:00:00.000Z" }));
		renderPill();
		await open();
		expect(screen.getByText(/won't change on their own/)).toBeTruthy();
	});

	it("says so when a publish takes long, and stays busy", async () => {
		api.request.mockImplementation(() => new Promise(() => {}));
		renderPill();
		await open();
		const region = screen.getByRole("status", { hidden: true });
		vi.useFakeTimers();
		fireEvent.click(screen.getByRole("button", { name: "Publish" }));
		await act(() => vi.advanceTimersByTimeAsync(20_000));
		vi.useRealTimers();
		const text = "This is taking longer than usual. It may still finish.";
		expect(within(screen.getByRole("dialog")).getByText(text)).toBeTruthy();
		// Read out by the region that was there before the press, and only by that one.
		expect(screen.getAllByRole("status", { hidden: true })).toEqual([region]);
		expect(region.isConnected).toBe(true);
		expect(region.textContent).toBe(text);
		expect(screen.getByRole("button", { name: "Publishing…" }).getAttribute("aria-busy")).toBe(
			"true",
		);
	});
});
