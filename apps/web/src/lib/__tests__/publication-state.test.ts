// @vitest-environment node
import type { QueryKey } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	changesPublicationSource,
	duplicatePublishMessage,
	type PublicationStatus,
	publicationView,
} from "../publication-state";

vi.mock("@linkden/env/web", () => ({ env: { NEXT_PUBLIC_SERVER_URL: "http://localhost:13000" } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import { queryClient, trpc } from "@/utils/trpc";

const statusKey: QueryKey = trpc.publication.status.queryOptions().queryKey;
beforeEach(() => {
	queryClient.clear();
	queryClient.setQueryData(statusKey, undefined);
});
afterEach(() => queryClient.clear());

describe("publication source refresh", () => {
	it("includes public authoring writes and excludes credentials, Inbox, Wallet and publication requests", () => {
		for (const path of [
			["blocks", "update"],
			["social", "update"],
			["vcard", "updateConfig"],
			["backup", "import"],
			["danger", "deleteAllContent"],
		]) {
			expect(changesPublicationSource([path], {})).toBe(true);
		}
		expect(
			changesPublicationSource(
				[["settings", "updateBulk"]],
				[{ key: "profile_name", value: "Saved name" }],
			),
		).toBe(true);
		for (const path of [
			["publication", "request"],
			["forms", "markRead"],
			["wallet", "updateConfig"],
		])
			expect(changesPublicationSource([path], {})).toBe(false);
		expect(
			changesPublicationSource(
				[["settings", "updateBulk"]],
				[{ key: "email_api_key", value: "dummy" }],
			),
		).toBe(false);
		expect(changesPublicationSource(undefined, {})).toBe(false);
	});

	it("invalidates cached status only after a successful saved-source mutation", async () => {
		queryClient.setQueryData(statusKey, { status: "draft" });
		const mutation = queryClient.getMutationCache().build(queryClient, {
			...trpc.settings.updateBulk.mutationOptions(),
			mutationFn: async () => ({ success: true }),
		});
		await mutation.execute([{ key: "profile_name", value: "Saved name" }]);
		expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(true);
	});

	it("refreshes publication status after a public single-setting save such as the Inbox toggle", async () => {
		queryClient.setQueryData(statusKey, { status: "draft" });
		const mutation = queryClient.getMutationCache().build(queryClient, {
			mutationKey: trpc.settings.update.mutationOptions().mutationKey,
			mutationFn: async (_input: { key: string; value: string }) => ({ success: true }),
		});
		await mutation.execute({ key: "contact_form_enabled", value: "false" });
		expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(true);
		expect(
			changesPublicationSource([["settings", "update"]], { key: "email_api_key", value: "dummy" }),
		).toBe(false);
	});

	it("does not invalidate for an unsuccessful save or a private-only settings save", async () => {
		queryClient.setQueryData(statusKey, { status: "draft" });
		const failed = queryClient.getMutationCache().build(queryClient, {
			...trpc.settings.updateBulk.mutationOptions(),
			mutationFn: async () => {
				throw new Error("save failed");
			},
		});
		await expect(failed.execute([{ key: "profile_name", value: "Unsaved name" }])).rejects.toThrow(
			"save failed",
		);
		expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(false);
		const privateSave = queryClient.getMutationCache().build(queryClient, {
			...trpc.settings.updateBulk.mutationOptions(),
			mutationFn: async () => ({ success: true }),
		});
		await privateSave.execute([{ key: "email_api_key", value: "dummy" }]);
		expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(false);
	});
});

describe("the publishing status word", () => {
	const metadata = (status: "draft" | "publishing" | "published" | "failed") =>
		({
			status,
			createdAt: new Date().toISOString(),
			nextVisibilityBoundary: null,
			revision: "one",
		}) as unknown as NonNullable<PublicationStatus["current"]>;
	const saved = (over: Partial<PublicationStatus>) =>
		({
			mode: "static",
			status: "draft",
			available: true,
			unavailableReason: null,
			sourceDigest: "a",
			approvalDigest: "b",
			hasUnpublishedChanges: true,
			current: null,
			lastGood: null,
			liveVerified: false,
			recoveryRequired: false,
			...over,
		}) as PublicationStatus;
	const label = (data: PublicationStatus | undefined, over = {}) =>
		publicationView(data, {
			unsaved: false,
			isError: false,
			isFetching: false,
			requesting: false,
			dataUpdatedAt: Date.now(),
			now: Date.now(),
			...over,
		}).label;
	const published = { status: "published", current: metadata("published") } as const;

	// Each word has a row in the Troubleshooting guide.
	it.each([
		["Ready to publish", saved({})],
		[
			"Ready to publish",
			saved({ current: metadata("published"), lastGood: metadata("published") }),
		],
		["Published", saved({ ...published, hasUnpublishedChanges: false, liveVerified: true })],
		["Status unknown", saved({ ...published, hasUnpublishedChanges: false })],
		["Publishing", saved({ current: metadata("draft"), hasUnpublishedChanges: false })],
		["Can't publish yet", saved({ available: false, contentBlocked: true })],
		["Publishing not set up", saved({ available: false })],
		["Publishing failed", saved({ status: "failed", current: metadata("failed") })],
		["Publishing failed", saved({ available: false, recoveryRequired: true })],
		["Checking…", undefined],
	] as const)("reads %s", (word, data) => {
		expect(label(data)).toBe(word);
	});

	it("explains a request that started nothing from the status read after it", () => {
		const STARTED = "Publishing has already started";
		const UNKNOWN = "No new publish was started. Check the publishing status.";
		const read = (over: Partial<PublicationStatus>) => ({
			status: "success",
			data: saved({ hasUnpublishedChanges: false, ...over }),
		});
		const expired = { ...metadata("draft"), createdAt: new Date(0).toISOString() };
		expect(duplicatePublishMessage(read({ current: metadata("draft") }))).toBe(STARTED);
		expect(duplicatePublishMessage(read({ current: metadata("publishing") }))).toBe(STARTED);
		expect(duplicatePublishMessage(read({ ...published, liveVerified: true }))).toBe(
			"Your page is already up to date",
		);
		expect(duplicatePublishMessage(read(published))).toBe(UNKNOWN);
		expect(duplicatePublishMessage(read({ current: expired }))).toBe(UNKNOWN);
		// A failed read keeps the older answer, which says nothing about now.
		expect(
			duplicatePublishMessage({ ...read({ ...published, liveVerified: true }), status: "error" }),
		).toBe(UNKNOWN);
	});

	it("says what happens to saved work while publishing is off", () => {
		const describe = (over: Partial<PublicationStatus>) =>
			publicationView(saved({ available: false, ...over }), {
				unsaved: false,
				isError: false,
				isFetching: false,
				requesting: false,
				dataUpdatedAt: Date.now(),
				now: Date.now(),
			}).description;
		expect(
			describe({
				unavailableReason: "Publishing isn't set up on this server. See the hosting guide.",
			}),
		).toBe(
			"Publishing isn't set up on this server. See the hosting guide. What you save is kept, but it won't reach your page yet.",
		);
		// Content the owner can fix has its own next step.
		expect(describe({ contentBlocked: true, unavailableReason: "Add a contact detail." })).toBe(
			"Add a contact detail.",
		);
	});

	it("says what stops a publish while there are unsaved changes too", () => {
		const reason = (over: Partial<PublicationStatus>) =>
			publicationView(saved(over), {
				unsaved: true,
				isError: false,
				isFetching: false,
				requesting: false,
				dataUpdatedAt: Date.now(),
				now: Date.now(),
			}).description;
		const STILL_SAVE = " You can still save your changes, but they won't reach your page yet.";
		expect(reason({})).toBe("Save or discard your changes, then publish.");
		expect(
			reason({
				available: false,
				unavailableReason: "Publishing isn't set up on this server. See the hosting guide.",
			}),
		).toBe(`Publishing isn't set up on this server. See the hosting guide.${STILL_SAVE}`);
		expect(reason({ available: false })).toBe(`Publishing isn't set up.${STILL_SAVE}`);
		expect(reason({ available: false, recoveryRequired: true, unavailableReason: "Other" })).toBe(
			`LinkDen can't tell which version is live, so publishing is paused. The Cloudflare guide explains how to recover it.${STILL_SAVE}`,
		);
		// The unsaved change may be the one that fixes it.
		expect(
			reason({
				available: false,
				contentBlocked: true,
				unavailableReason: "Add a contact detail.",
			}),
		).toBe(
			"Save or discard your changes. If your page still can't be published after that, fix this: Add a contact detail.",
		);
	});

	it("puts a failed check and unsaved changes first", () => {
		expect(label(saved({}), { isError: true })).toBe("Status unknown");
		expect(label(saved({}), { isError: true, unsaved: true })).toBe("Unsaved changes");
	});

	it("never reads the reason text", () => {
		const reasons = ["Publishing is off", "Published", "failed", null];
		const words = reasons.map((unavailableReason) => label(saved({ unavailableReason })));
		expect(new Set(words)).toEqual(new Set(["Ready to publish"]));
	});
});
