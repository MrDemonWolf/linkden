import type { AppRouter } from "@linkden/api/routers/index";
import { PUBLIC_PAGE_SETTING_KEYS } from "@linkden/validators/public-settings";
import { PUBLICATION_QUEUE_TIMEOUT_MS } from "@linkden/validators/publication";
import type { inferRouterOutputs } from "@trpc/server";

export type PublicationStatus = inferRouterOutputs<AppRouter>["publication"]["status"];
export const PUBLICATION_POLL_MS = 10_000;
export const PUBLICATION_POLL_WINDOW_MS = 120_000;
const publicSettingKeys = new Set<string>(PUBLIC_PAGE_SETTING_KEYS);

export function queuedPublicationExpiry(
	status: PublicationStatus | undefined,
	now: number,
): { at: number; reason: "timeout" | "schedule" } | null {
	const current = status?.current;
	if (current?.status !== "draft") return null;
	const timeout = new Date(current.createdAt).getTime() + PUBLICATION_QUEUE_TIMEOUT_MS;
	const boundary = current.nextVisibilityBoundary
		? new Date(current.nextVisibilityBoundary).getTime()
		: Infinity;
	const at = Math.min(timeout, boundary);
	return at <= now ? { at, reason: boundary <= timeout ? "schedule" : "timeout" } : null;
}

export function pendingPublication(
	status: PublicationStatus | undefined,
	now = Date.now(),
): string | null {
	return status?.current &&
		!queuedPublicationExpiry(status, now) &&
		["draft", "publishing"].includes(status.current.status)
		? status.current.revision
		: null;
}

/** The steps for a publishing target whose live version LinkDen has lost track of. */
export const RECOVERY_GUIDE_URL =
	"https://mrdemonwolf.github.io/linkden/docs/self-hosting/cloudflare#recover-publishing";
/** How to set publishing up on the server. */
export const PUBLISHING_GUIDE_URL =
	"https://mrdemonwolf.github.io/linkden/docs/self-hosting/cloudflare#split-deployment-and-public-publication";

/** The word beside the publishing status in the header, for each state. */
export const PUBLICATION_LABELS = {
	unsaved: "Unsaved changes",
	checking: "Checking\u2026",
	unknown: "Status unknown",
	off: "Publishing not set up",
	ready: "Ready to publish",
	blocked: "Can't publish yet",
	publishing: "Publishing",
	published: "Published",
	failed: "Publishing failed",
	draft: "Not published",
} as const;

export type PublicationState = keyof typeof PUBLICATION_LABELS;

const NOT_IN_TIME = "Publishing didn't start in time.";
const STILL_UP = " Your last published version is still up.";
const RECOVER =
	"LinkDen can't tell which version is live, so publishing is paused. The Cloudflare guide explains how to recover it.";
const NOT_SET_UP = "Publishing isn't set up.";

/** Derive display and action guards from the latest observed server state. No provider payloads. */
export function publicationView(
	data: PublicationStatus | undefined,
	options: {
		unsaved: boolean;
		isError: boolean;
		isFetching: boolean;
		requesting: boolean;
		dataUpdatedAt: number;
		now: number;
		/** The two minutes of checking are over, and the last answer was still pending. */
		stoppedChecking?: boolean;
	},
) {
	const pending = !!pendingPublication(data, options.now);
	const expiry = queuedPublicationExpiry(data, options.now);
	const needsRefresh = !!expiry && options.dataUpdatedAt <= expiry.at;
	const unchanged =
		!!data?.current && data.current.status === "published" && data.hasUnpublishedChanges === false;
	const disabled =
		options.unsaved ||
		options.requesting ||
		options.isFetching ||
		options.isError ||
		!data?.available ||
		!data.sourceDigest ||
		!data.approvalDigest ||
		data.recoveryRequired ||
		needsRefresh ||
		pending ||
		unchanged;

	let state: PublicationState = "draft";
	if (options.unsaved) state = "unsaved";
	else if (options.isError) state = "unknown";
	else if (!data) state = "checking";
	else if (data.recoveryRequired) state = "failed";
	else if (!data.available && !data.contentBlocked) state = "off";
	else if (pending) state = "publishing";
	else if (data.contentBlocked) state = "blocked";
	else if (data.status === "published" && data.liveVerified) state = "published";
	else if (data.status === "failed") state = "failed";
	// A publish that never started left the page as it was, so it can go again.
	else if (data.hasUnpublishedChanges !== false || expiry) state = "ready";
	else if (unchanged) state = "unknown";

	let description = "Put your saved changes on your page. Drafts are left out.";
	const fixFirst =
		data?.contentBlocked && data.unavailableReason
			? ` Fix this before you publish again: ${data.unavailableReason}`
			: "";
	const stillUp = data?.liveVerified ? STILL_UP : "";
	if (options.isError) description = "Couldn't check the status. Check again before you publish.";
	else if (options.unsaved) {
		description = "Save or discard your changes, then publish.";
		// Saving alone won't make a publish possible: say what stops it.
		if (data?.contentBlocked && data.unavailableReason)
			description = `Save or discard your changes. If your page still can't be published after that, fix this: ${data.unavailableReason}`;
		else if (data && !data.available)
			description = `${data.recoveryRequired ? RECOVER : data.unavailableReason || NOT_SET_UP} You can still save your changes, but they won't reach your page yet.`;
	} else if (data?.recoveryRequired) description = RECOVER;
	else if (!data) description = "Checking whether you can publish.";
	else if (pending && (data.available || data.contentBlocked)) {
		description =
			(data.current?.status === "draft" ? "Waiting to publish." : "Publishing now.") +
			(options.stoppedChecking
				? " LinkDen stopped checking after 2 minutes. Choose Check status to look again."
				: "") +
			fixFirst;
	} else if (data.contentBlocked && (expiry || data.status === "failed")) {
		// The saved content blocks the next publish, but the last one also went wrong.
		description = expiry
			? NOT_IN_TIME
			: `Publishing failed.${data.failureMessage ? ` ${data.failureMessage}` : ""}`;
		description += stillUp + fixFirst;
	} else if (!data.available) {
		description = data.unavailableReason || NOT_SET_UP;
		// Content that blocks a publish is the owner's to fix: its reason says how.
		if (!data.contentBlocked)
			description += " What you save is kept, but it won't reach your page yet.";
	} else if (expiry) description = `${NOT_IN_TIME} Check the status, then publish again.`;
	else if (unchanged)
		description = data.liveVerified
			? "Your page is up to date."
			: "This version was published before, but LinkDen can't confirm it is live. Check the status first.";
	else if (data.status === "failed" && data.failureMessage)
		description = `Publishing failed. ${data.failureMessage}${stillUp}`;
	else if (data.status === "failed")
		description = data.liveVerified
			? "Publishing failed. Your last published version is still up. Check the status, then try again."
			: "Publishing failed, and LinkDen can't confirm that a page is live. Check the status, then try again.";
	return { pending, disabled, state, label: PUBLICATION_LABELS[state], description };
}

/** After a request that started nothing: only the status read after it says why. */
export function duplicatePublishMessage(
	read: { status: string; data: PublicationStatus | undefined } | undefined,
	now = Date.now(),
): string {
	const data = read?.status === "success" ? read.data : undefined;
	if (pendingPublication(data, now)) return "Publishing has already started";
	if (
		data?.liveVerified &&
		data.current?.status === "published" &&
		data.hasUnpublishedChanges === false
	)
		return "Your page is already up to date";
	return "No new publish was started. Check the publishing status.";
}

export function publicationPollInterval(
	status: PublicationStatus | undefined,
	startedAt: number,
	now: number,
) {
	return (status?.available || status?.contentBlocked) &&
		!status.recoveryRequired &&
		pendingPublication(status, now) &&
		now - startedAt < PUBLICATION_POLL_WINDOW_MS
		? PUBLICATION_POLL_MS
		: false;
}

/** Only successful source-changing mutations should make publication status stale. */
export function changesPublicationSource(
	key: readonly unknown[] | undefined,
	variables: unknown,
): boolean {
	const path = Array.isArray(key?.[0]) ? key[0].join(".") : "";
	if (path === "settings.updateBulk" || path === "settings.update") {
		const updates = path === "settings.update" ? [variables] : variables;
		return (
			Array.isArray(updates) &&
			updates.some(
				(row) =>
					row &&
					typeof row === "object" &&
					"key" in row &&
					typeof row.key === "string" &&
					publicSettingKeys.has(row.key),
			)
		);
	}
	return (
		/^(?:blocks|social)\./.test(path) ||
		[
			"vcard.updateConfig",
			"backup.import",
			"danger.deleteAllContent",
			"danger.resetEverything",
		].includes(path)
	);
}
