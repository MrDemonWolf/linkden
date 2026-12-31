// @vitest-environment node

import {
	claimPublicationStatement,
	completePublicationStatements,
	currentPublicationStatement,
	failPublicationStatement,
	PUBLICATION_CONTENT_FAILURES,
	type PublicationStatement,
} from "@linkden/db/publication";
import {
	PUBLICATION_DAILY_LIMIT,
	PUBLICATION_MIN_INTERVAL_MS,
	PUBLICATION_QUEUE_TIMEOUT_MS,
	PUBLICATION_SCHEDULE_INTERVAL_MS,
	publicationArtifactManifestJson,
	publicationSourceDigest,
	snapshotFromApprovedSource,
} from "@linkden/validators/publication";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TestClient = Awaited<ReturnType<typeof import("@linkden/db/testing").createTestDb>>["client"];
const store = vi.hoisted(() => ({ client: null as TestClient | null }));
vi.mock("@linkden/env/server", () => ({ env: {} }));
vi.mock("@linkden/auth", () => ({
	auth: { api: { verifyPassword: async () => ({ status: true }) } },
}));
vi.mock("@linkden/db", async () => {
	const { createTestDb } = await import("@linkden/db/testing");
	const test = await createTestDb();
	store.client = test.client;
	return { db: test.db };
});

const { db } = await import("@linkden/db");
const {
	auditLog,
	block,
	contactSubmission,
	publicationRevision,
	publicationState,
	siteSettings,
	socialNetwork,
	user,
} = await import("@linkden/db/schema/index");
const { createPublicationRouter, requestPublication, runScheduledPublication } = await import(
	"../publication"
);
const config = {
	enabled: true as const,
	targetId: "approved-staging",
	rendererSourceId: "immutable-build-1",
	publicOrigin: "https://public.example",
};
const dispatch = vi.fn();
const adminContext = { session: { user: { id: "admin" } }, headers: new Headers() } as never;
const admin = createPublicationRouter({ configuration: () => config, dispatch }).createCaller(
	adminContext,
);
const anonymous = createPublicationRouter({ configuration: () => config, dispatch }).createCaller({
	session: null,
	headers: new Headers(),
});

describe("immutable approved schedule dispatch", () => {
	it("projects future starts and ends only from the manual approval, never later saved edits", async () => {
		const due = new Date(instant.getTime() + PUBLICATION_SCHEDULE_INTERVAL_MS);
		await db.insert(block).values({
			id: "future-approved",
			type: "text",
			position: 1,
			scheduledStart: due,
			scheduledEnd: new Date(due.getTime() + PUBLICATION_SCHEDULE_INTERVAL_MS),
			config: '{"body":"APPROVED_FUTURE"}',
		});
		const manual = await requestPublication(config, dispatch, instant);
		const [approval] = await db
			.select()
			.from(publicationRevision)
			.where(eq(publicationRevision.revision, manual.revision));
		expect(approval?.approvedSourceJson).toContain("APPROVED_FUTURE");
		expect(approval?.snapshotJson).not.toContain("APPROVED_FUTURE");
		expect(JSON.stringify(await admin.status())).not.toContain("APPROVED_FUTURE");
		await execute(claimPublicationStatement(claim(manual.revision)));
		await complete(manual.revision, "runner-1", instant.getTime() + 1);
		await db
			.update(block)
			.set({ config: '{"body":"UNAPPROVED_VISIBLE"}' })
			.where(eq(block.id, "visible"));
		await db
			.update(block)
			.set({ config: '{"body":"UNAPPROVED_FUTURE"}' })
			.where(eq(block.id, "future-approved"));
		await db.update(user).set({ name: "UNAPPROVED_PROFILE" });
		const result = await runScheduledPublication(
			{ ...config, schedulerEnabled: true },
			dispatch,
			due,
		);
		expect(result.status).toBe("dispatched");
		const [scheduled] = await db
			.select()
			.from(publicationRevision)
			.where(eq(publicationRevision.revision, result.revision!));
		expect(scheduled?.approvedSourceJson).toBeNull();
		expect(scheduled?.snapshotJson).toContain("APPROVED_FUTURE");
		expect(scheduled?.snapshotJson).toContain("Public text");
		expect(scheduled?.snapshotJson).not.toContain("UNAPPROVED");
		await execute(
			claimPublicationStatement(claim(result.revision!, "scheduled-runner", due.getTime())),
		);
		await complete(result.revision!, "scheduled-runner", due.getTime() + 1);
		const end = await runScheduledPublication(
			{ ...config, schedulerEnabled: true },
			dispatch,
			new Date(due.getTime() + PUBLICATION_SCHEDULE_INTERVAL_MS + 1),
		);
		expect(end.status).toBe("dispatched");
		const [ended] = await db
			.select()
			.from(publicationRevision)
			.where(eq(publicationRevision.revision, end.revision!));
		expect(ended?.snapshotJson).not.toContain("APPROVED_FUTURE");
		expect(ended?.snapshotJson).not.toContain("UNAPPROVED");
	});

	it("does not let delayed work from an older approval replace a new manual request", async () => {
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: new Date(instant.getTime() + 300_000),
			config: '{"body":"Old approved future"}',
		});
		const first = await requestPublication(config, dispatch, instant);
		const [old] = await db
			.select()
			.from(publicationRevision)
			.where(eq(publicationRevision.revision, first.revision));
		const [state] = await db.select().from(publicationState);
		const delayedAt = new Date(instant.getTime() + 360_000);
		const delayed = snapshotFromApprovedSource(
			JSON.parse(old!.approvedSourceJson!),
			"delayed-schedule",
			delayedAt.toISOString(),
		);
		await db
			.update(block)
			.set({ config: '{"body":"New manual approval"}' })
			.where(eq(block.id, "visible"));
		const next = await requestPublication(config, dispatch, new Date(instant.getTime() + 300_000));
		await expect(
			client().execute({
				sql: "INSERT INTO publication_revision (revision,source_digest,target_id,renderer_source_id,public_origin,snapshot_json,approved_source_digest,approval_revision,request_kind,parent_generation,next_visibility_boundary,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
				args: [
					delayed.revision,
					await publicationSourceDigest(delayed, {
						targetId: config.targetId,
						rendererSourceId: config.rendererSourceId,
					}),
					config.targetId,
					config.rendererSourceId,
					config.publicOrigin,
					JSON.stringify(delayed),
					old!.approvedSourceDigest!,
					first.revision,
					"scheduled",
					state!.generation,
					null,
					delayedAt.getTime(),
				],
			}),
		).rejects.toThrow(/publication_approval_superseded/);
		expect((await db.select().from(publicationState))[0]).toMatchObject({
			currentRevision: next.revision,
			approvalRevision: next.revision,
		});
	});

	it("keeps scheduling opt-in and never supersedes an actively publishing runner", async () => {
		const reads = vi.spyOn(db, "select");
		expect(await runScheduledPublication(config, dispatch, instant)).toEqual({
			status: "disabled",
		});
		expect(reads).not.toHaveBeenCalled();
		reads.mockRestore();
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: new Date(instant.getTime() + 60_000),
			config: '{"body":"Future"}',
		});
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		expect(
			await runScheduledPublication(
				{ ...config, schedulerEnabled: true },
				dispatch,
				new Date(instant.getTime() + 300_000),
			),
		).toEqual({ status: "pending" });
		expect((await db.select().from(publicationState))[0]?.currentRevision).toBe(first.revision);
	});

	it("reports overdue failed dispatch honestly without exposing approved future payloads", async () => {
		const due = new Date(instant.getTime() + 300_000);
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: due,
			config: '{"body":"APPROVED_FUTURE_PAYLOAD"}',
		});
		const manual = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(manual.revision)));
		await complete(manual.revision, "runner-1", instant.getTime() + 1);
		dispatch.mockRejectedValueOnce(new Error("PRIVATE_PROVIDER_RESPONSE"));
		expect(
			await runScheduledPublication({ ...config, schedulerEnabled: true }, dispatch, due),
		).toEqual({ status: "failed" });
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(due);
			const scheduledAdmin = createPublicationRouter({
				configuration: () => ({ ...config, schedulerEnabled: true }),
				dispatch,
			}).createCaller(adminContext);
			const status = await scheduledAdmin.status();
			expect(status).toMatchObject({
				status: "failed",
				liveVerified: true,
				scheduler: {
					configured: true,
					cadenceMinutes: 5,
					approvalAvailable: true,
					overdue: true,
					failureCode: "dispatch_failed",
				},
			});
			expect(status.lastGood?.revision).toBe(manual.revision);
			expect(JSON.stringify(status)).not.toContain("APPROVED_FUTURE_PAYLOAD");
			expect(JSON.stringify(status)).not.toContain("PRIVATE_PROVIDER_RESPONSE");
		} finally {
			vi.useRealTimers();
		}
	});

	it("offers a manual publish when a scheduled block has come due", async () => {
		const due = new Date(instant.getTime() + 600_000);
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: due,
			config: '{"body":"Future"}',
		});
		const manual = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(manual.revision)));
		await complete(manual.revision, "runner-1", instant.getTime() + 1);
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(due.getTime() - 60_000);
			expect(await admin.status()).toMatchObject({
				hasUnpublishedChanges: false,
				scheduler: { overdue: false },
			});
			vi.setSystemTime(due.getTime() + 60_000);
			const status = await admin.status();
			expect(status).toMatchObject({
				hasUnpublishedChanges: true,
				available: true,
				scheduler: { overdue: true },
			});
			const result = await admin.request({
				expectedSourceDigest: status.sourceDigest!,
				expectedApprovalDigest: status.approvalDigest!,
			});
			expect(result.deduplicated).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it("reports nothing overdue after the content and its schedule were deleted", async () => {
		const due = new Date(instant.getTime() + 300_000);
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: due,
			config: '{"body":"Future"}',
		});
		const manual = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(manual.revision)));
		await complete(manual.revision, "runner-1", instant.getTime() + 1);
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(due);
			expect((await admin.status()).scheduler.overdue).toBe(true);
			const { dangerRouter } = await import("../danger");
			await dangerRouter.createCaller(adminContext).deleteAllContent();
			expect(await admin.status()).toMatchObject({
				liveVerified: true,
				nextVisibilityBoundary: null,
				scheduler: { approvalAvailable: false, overdue: false },
			});
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not bring a deleted schedule back as overdue when new content is published", async () => {
		const due = new Date(instant.getTime() + 300_000);
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: due,
			config: '{"body":"Future"}',
		});
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		await complete(first.revision, "runner-1", instant.getTime() + 1);
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(instant.getTime() + 2 * PUBLICATION_MIN_INTERVAL_MS);
			const { dangerRouter } = await import("../danger");
			await dangerRouter.createCaller(adminContext).deleteAllContent();
			await db
				.insert(block)
				.values({ id: "new", type: "text", position: 0, config: '{"body":"New"}' });
			const next = await admin.request();
			vi.setSystemTime(due);
			const expectNotOverdue = async (status: "draft" | "publishing" | "failed") => {
				const result = await admin.status();
				expect(result.current).toMatchObject({ revision: next.revision, status });
				// The old version is still live and still carries the deleted schedule's time.
				expect(result.lastGood).toMatchObject({
					revision: first.revision,
					nextVisibilityBoundary: due,
				});
				expect(result.scheduler.overdue, status).toBe(false);
			};
			await expectNotOverdue("draft");
			await execute(claimPublicationStatement(claim(next.revision, "runner-2", due.getTime())));
			await expectNotOverdue("publishing");
			await execute(
				failPublicationStatement({
					revision: next.revision,
					runnerId: "runner-2",
					code: "verification_failed",
					now: due.getTime() + 1,
				}),
			);
			await expectNotOverdue("failed");
		} finally {
			vi.useRealTimers();
		}
	});

	for (const action of ["deleteAllContent", "resetEverything"] as const) {
		it(`a scheduled publish that is already running stores nothing: ${action}`, async () => {
			const due = new Date(instant.getTime() + 300_000);
			await db.insert(block).values({
				id: "future",
				type: "text",
				position: 1,
				scheduledStart: due,
				config: '{"body":"DELETED_FUTURE"}',
			});
			const manual = await requestPublication(config, dispatch, instant);
			await execute(claimPublicationStatement(claim(manual.revision)));
			await complete(manual.revision, "runner-1", instant.getTime() + 1);
			dispatch.mockClear();
			const { dangerRouter } = await import("../danger");
			const danger = dangerRouter.createCaller(adminContext);
			// The first digest is computed after the approval is read and before anything is stored.
			const digest = crypto.subtle.digest.bind(crypto.subtle);
			const paused = vi
				.spyOn(crypto.subtle, "digest")
				.mockImplementationOnce(async (...args: Parameters<typeof digest>) => {
					if (action === "resetEverything")
						await danger.resetEverything({ password: "current-password" });
					else await danger.deleteAllContent();
					return digest(...args);
				});
			expect(
				await runScheduledPublication({ ...config, schedulerEnabled: true }, dispatch, due),
			).toEqual({ status: "superseded" });
			expect(paused).toHaveBeenCalled();
			expect(await db.select().from(block)).toHaveLength(0);
			expect(dispatch).not.toHaveBeenCalled();
			const rows = await db.select().from(publicationRevision);
			const states = await db.select().from(publicationState);
			if (action === "resetEverything") {
				expect(rows).toEqual([]);
				expect(states).toEqual([]);
				return;
			}
			expect(rows.map((row) => [row.revision, row.requestKind])).toEqual([
				[manual.revision, "manual"],
			]);
			expect(states[0]).toMatchObject({
				approvalRevision: null,
				currentRevision: null,
				scheduleFailureCode: null,
			});
		});
	}

	it("refuses a scheduled version whose generation is old, even with the current approval", async () => {
		const due = new Date(instant.getTime() + 300_000);
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: due,
			config: '{"body":"Approved future"}',
		});
		const manual = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(manual.revision)));
		await complete(manual.revision, "runner-1", instant.getTime() + 1);
		const [approval] = await db.select().from(publicationRevision);
		const [state] = await db.select().from(publicationState);
		const snapshot = snapshotFromApprovedSource(
			JSON.parse(approval!.approvedSourceJson!),
			"old-generation",
			due.toISOString(),
		);
		const scheduled = {
			revision: snapshot.revision,
			sourceDigest: await publicationSourceDigest(snapshot, {
				targetId: config.targetId,
				rendererSourceId: config.rendererSourceId,
			}),
			targetId: config.targetId,
			rendererSourceId: config.rendererSourceId,
			publicOrigin: config.publicOrigin,
			snapshotJson: JSON.stringify(snapshot),
			approvedSourceDigest: approval!.approvedSourceDigest,
			approvalRevision: manual.revision,
			requestKind: "scheduled" as const,
			createdAt: due,
		};
		await expect(
			db
				.insert(publicationRevision)
				.values({ ...scheduled, parentGeneration: state!.generation - 1 }),
		).rejects.toMatchObject({
			cause: { message: expect.stringContaining("publication_approval_superseded") },
		});
		// The same row with the right generation is stored, so only the generation was wrong.
		await db
			.insert(publicationRevision)
			.values({ ...scheduled, parentGeneration: state!.generation });
		expect((await db.select().from(publicationState))[0]?.currentRevision).toBe(snapshot.revision);
	});

	it("does not silently bypass the daily publication cap at a due boundary", async () => {
		const due = new Date(instant.getTime() + 300_000);
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: due,
			config: '{"body":"Future"}',
		});
		const manual = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(manual.revision)));
		await complete(manual.revision, "runner-1", instant.getTime() + 1);
		await db.update(publicationState).set({ requestsToday: 20 });
		expect(
			await runScheduledPublication({ ...config, schedulerEnabled: true }, dispatch, due),
		).toEqual({ status: "failed" });
		expect((await db.select().from(publicationState))[0]).toMatchObject({
			currentRevision: manual.revision,
			lastGoodRevision: manual.revision,
			nextVisibilityBoundary: due,
			scheduleFailureCode: "request_limit",
		});
		expect(dispatch).toHaveBeenCalledTimes(1);
	});

	it("rejects a boundary insertion when the prior runner claims after the scheduler read", async () => {
		const due = new Date(instant.getTime() + 300_000);
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: due,
			config: '{"body":"Approved future"}',
		});
		const manual = await requestPublication(config, dispatch, instant);
		const [approval] = await db.select().from(publicationRevision);
		const [captured] = await db.select().from(publicationState);
		const snapshot = snapshotFromApprovedSource(
			JSON.parse(approval!.approvedSourceJson!),
			"raced-boundary",
			due.toISOString(),
		);
		await execute(claimPublicationStatement(claim(manual.revision)));
		await expect(
			db.insert(publicationRevision).values({
				revision: snapshot.revision,
				sourceDigest: await publicationSourceDigest(snapshot, {
					targetId: config.targetId,
					rendererSourceId: config.rendererSourceId,
				}),
				targetId: config.targetId,
				rendererSourceId: config.rendererSourceId,
				publicOrigin: config.publicOrigin,
				snapshotJson: JSON.stringify(snapshot),
				approvedSourceDigest: approval!.approvedSourceDigest,
				approvalRevision: manual.revision,
				requestKind: "scheduled",
				parentGeneration: captured!.generation,
				createdAt: due,
			}),
		).rejects.toMatchObject({
			cause: { message: expect.stringContaining("publication_approval_superseded") },
		});
		expect((await db.select().from(publicationState))[0]?.currentRevision).toBe(manual.revision);
	});

	it("allows an explicit retry after an unclaimed queue timeout, without expiring Publishing", async () => {
		const first = await requestPublication(config, dispatch, instant);
		expect(
			(
				await requestPublication(
					config,
					dispatch,
					new Date(instant.getTime() + PUBLICATION_QUEUE_TIMEOUT_MS - 1),
				)
			).revision,
		).toBe(first.revision);
		const nextTime = instant.getTime() + PUBLICATION_QUEUE_TIMEOUT_MS;
		const next = await requestPublication(config, dispatch, new Date(nextTime));
		expect(next.revision).not.toBe(first.revision);
		await execute(claimPublicationStatement(claim(next.revision, "active", nextTime)));
		expect(
			(
				await requestPublication(
					config,
					dispatch,
					new Date(nextTime + PUBLICATION_QUEUE_TIMEOUT_MS),
				)
			).revision,
		).toBe(next.revision);
	});

	it("factory reset removes the private approval and fences later boundary dispatch", async () => {
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: new Date(instant.getTime() + 60_000),
			config: '{"body":"Deleted owner data"}',
		});
		await requestPublication(config, dispatch, instant);
		const { dangerRouter } = await import("../danger");
		await dangerRouter.createCaller(adminContext).resetEverything({ password: "current-password" });
		expect(await db.select().from(publicationRevision)).toHaveLength(0);
		expect(
			await runScheduledPublication(
				{ ...config, schedulerEnabled: true },
				dispatch,
				new Date(instant.getTime() + 300_000),
			),
		).toEqual({ status: "idle" });
		expect(dispatch).toHaveBeenCalledTimes(1);
	});

	it("content deletion atomically revokes approved future content and fences an active runner", async () => {
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: new Date(instant.getTime() + 60_000),
			config: '{"body":"Deleted future"}',
		});
		const requested = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(requested.revision)));
		const { dangerRouter } = await import("../danger");
		await dangerRouter.createCaller(adminContext).deleteAllContent();
		expect(await db.select().from(block)).toHaveLength(0);
		expect((await db.select().from(publicationState))[0]).toMatchObject({
			currentRevision: null,
			approvalRevision: null,
			nextVisibilityBoundary: null,
			recoveryRequired: true,
			recoveryRevision: requested.revision,
		});
		expect(
			(await execute(currentPublicationStatement(claim(requested.revision)))).rows,
		).toHaveLength(0);
		expect(
			await runScheduledPublication(
				{ ...config, schedulerEnabled: true },
				dispatch,
				new Date(instant.getTime() + 300_000),
			),
		).toEqual({ status: "idle" });
		expect(dispatch).toHaveBeenCalledTimes(1);
	});
});
const instant = new Date("2026-11-06T12:00:00.000Z");

function client() {
	if (!store.client) throw new Error("Test database missing");
	return store.client;
}
function execute(statement: PublicationStatement) {
	return client().execute({ sql: statement.sql, args: statement.params });
}
async function complete(revision: string, runnerId: string, now: number) {
	const artifactManifestJson = publicationArtifactManifestJson({
		schemaVersion: 1,
		revision,
		files: [{ path: "index.html", sha256: "a".repeat(64) }],
	});
	return client().batch(
		completePublicationStatements({
			revision,
			runnerId,
			targetId: config.targetId,
			rendererSourceId: config.rendererSourceId,
			now,
			artifactDigest: "b".repeat(64),
			deploymentId: `deployment-${revision}`,
			providerVersionId: `version-${revision}`,
			artifactManifestJson,
		}).map((statement) => ({ sql: statement.sql, args: statement.params })),
		"write",
	);
}
function claim(revision: string, runnerId = "runner-1", now = instant.getTime()) {
	return {
		revision,
		runnerId,
		targetId: config.targetId,
		rendererSourceId: config.rendererSourceId,
		now,
	};
}

beforeEach(async () => {
	for (const table of [
		auditLog,
		publicationState,
		publicationRevision,
		block,
		contactSubmission,
		siteSettings,
		socialNetwork,
		user,
	])
		await db.delete(table);
	await db
		.insert(user)
		.values({ id: "admin", name: "Ada", email: "PRIVATE_EMAIL@example.com", emailVerified: true });
	await db
		.insert(block)
		.values({ id: "visible", type: "text", position: 0, config: '{"body":"Public text"}' });
	dispatch.mockReset().mockResolvedValue(undefined);
});
afterAll(() => client().close());
afterEach(() => vi.restoreAllMocks());

describe("protected publication requests", () => {
	it("requires authentication and stays disabled without explicit approved configuration", async () => {
		await expect(anonymous.status()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		await expect(anonymous.request()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		const disabled = createPublicationRouter().createCaller(adminContext);
		const reads = vi.spyOn(db, "select").mockImplementation(() => {
			throw new Error("no such table: publication_state");
		});
		expect(await disabled.status()).toMatchObject({
			available: false,
			status: "draft",
			liveVerified: false,
		});
		await expect(disabled.request()).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
		expect(reads).not.toHaveBeenCalled();
		reads.mockRestore();
		expect(await db.select().from(publicationRevision)).toHaveLength(0);
		expect(dispatch).not.toHaveBeenCalled();
	});

	it("returns the mode in every branch, and direct only when that is certain", async () => {
		const modeOf = async (configuration: object, run: typeof dispatch | undefined = dispatch) => {
			const router = createPublicationRouter({
				configuration: () => configuration as never,
				dispatch: run,
			});
			return router.createCaller(adminContext).status();
		};
		const off = { enabled: false, unavailableReason: "Off" };
		expect(await modeOf({ ...off, mode: "direct" })).toMatchObject({ mode: "direct" });
		expect(await modeOf({ ...off, mode: "static" })).toMatchObject({ mode: "static" });
		// Unknown configuration: no mode, a mode from the future, an invalid target, no runner.
		expect(await modeOf(off)).toMatchObject({ mode: "static" });
		expect(await modeOf({ ...off, mode: "later" })).toMatchObject({ mode: "static" });
		expect(await createPublicationRouter().createCaller(adminContext).status()).toMatchObject({
			mode: "static",
		});
		const incomplete = {
			mode: "static",
			available: false,
			unavailableReason:
				"Publishing is on, but some server settings are missing. See the hosting guide.",
		};
		expect(await modeOf({ ...config, publicOrigin: "invalid" })).toMatchObject(incomplete);
		const noRunner = createPublicationRouter({ configuration: () => config });
		expect(await noRunner.createCaller(adminContext).status()).toMatchObject(incomplete);
		// Enabled: ready to publish, blocked by content, then without its tables.
		expect(await modeOf(config)).toMatchObject({ mode: "static", available: true });
		await db.insert(siteSettings).values({ key: "custom_css", value: "a{}" });
		expect(await modeOf(config)).toMatchObject({ mode: "static", contentBlocked: true });
		vi.spyOn(db, "select").mockImplementation(() => {
			throw new Error("no such table: publication_state");
		});
		expect(await modeOf(config)).toMatchObject({ mode: "static", available: false });
	});

	it("reports missing enabled storage as setup unavailable and refuses to enqueue", async () => {
		vi.spyOn(db, "select").mockImplementation(() => {
			throw new Error("no such table: publication_state");
		});
		const status = await admin.status();
		expect(status).toMatchObject({
			status: "draft",
			available: false,
			sourceDigest: null,
			liveVerified: false,
		});
		expect(status.unavailableReason).toContain("migrations");
		await expect(admin.request()).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
		expect(dispatch).not.toHaveBeenCalled();
	});

	it("publishes the blocks, links and photo the live page shows", async () => {
		await db.insert(block).values([
			{
				id: "new-a",
				type: "text",
				position: 0,
				createdAt: new Date("2026-11-02"),
				config: '{"body":"Newer"}',
			},
			{
				id: "old-z",
				type: "text",
				position: 0,
				createdAt: new Date("2026-11-01"),
				config: '{"body":"Older"}',
			},
		]);
		await db.insert(socialNetwork).values([
			{ slug: "github", url: "https://github.com/ada", addedAt: new Date("2026-11-02") },
			{ slug: "youtube", url: "https://youtube.com/@ada", addedAt: new Date("2026-11-01") },
			{
				slug: "x",
				url: "https://x.com/ada",
				isActive: false,
				addedAt: new Date("2026-11-03"),
			},
		]);
		const photo = "https://example.com/ada.png";
		await db.insert(siteSettings).values({ key: "avatar_url", value: photo });
		const { publicRouter } = await import("../public");
		const live = await publicRouter
			.createCaller({ session: null, headers: new Headers() })
			.getPage();
		await requestPublication(config, dispatch, instant);
		const snapshot = JSON.parse((await db.select().from(publicationRevision))[0]!.snapshotJson);
		expect(snapshot.blocks.map((row: { id: string }) => row.id)).toEqual(
			live.blocks.map((row) => row.id),
		);
		// X is switched off, so neither shows it.
		expect(live.socialNetworks.map((row) => row.slug)).toEqual(["youtube", "github"]);
		expect(snapshot.socialNetworks.map((row: { slug: string }) => row.slug)).toEqual([
			"youtube",
			"github",
		]);
		expect(live.profile?.image).toBe(photo);
		expect(snapshot.profile.image).toBe(photo);
	});

	it("publishes a setting's address without the password it was saved with", async () => {
		await db.insert(siteSettings).values(
			["avatar_url", "branding_pp_url", "branding_link", "seo_og_image"].map((key) => ({
				key,
				value: "https://ada:secret@example.com/x",
			})),
		);
		await requestPublication(config, dispatch, instant);
		const [stored] = await db.select().from(publicationRevision);
		expect(JSON.stringify(stored)).not.toContain("secret");
		const snapshot = JSON.parse(stored!.snapshotJson);
		expect(snapshot.profile.image).toBe("https://example.com/x");
		expect(snapshot.settings.branding_pp_url).toBe("https://example.com/x");
	});

	it("freezes public allowlisted content without auth, inbox, future blocks or saved alternatives", async () => {
		await db.insert(siteSettings).values([
			{ key: "email_api_key", value: "PRIVATE_API_KEY" },
			{ key: "wallet_signer_key", value: "PRIVATE_SIGNING_KEY" },
			{ key: "branding_pp_mode", value: "url" },
			{ key: "branding_pp_text", value: "PRIVATE_ALTERNATIVE" },
		]);
		await db.insert(block).values([
			{
				id: "draft",
				type: "text",
				position: 1,
				status: "draft",
				config: '{"body":"PRIVATE_DRAFT"}',
			},
			{
				id: "future",
				type: "text",
				position: 2,
				scheduledStart: new Date("2026-11-07T00:00:00Z"),
				config: '{"body":"PRIVATE_FUTURE"}',
			},
			{
				id: "disabled",
				type: "text",
				position: 3,
				isEnabled: false,
				config: '{"body":"PRIVATE_DISABLED"}',
			},
			{
				id: "hidden-feature",
				type: "connect",
				position: 4,
				config: '{"buttonText":"PRIVATE_FEATURE"}',
			},
		]);
		await db.insert(contactSubmission).values({
			id: "private",
			name: "PRIVATE_INBOX",
			email: "private@example.com",
			message: "PRIVATE_MESSAGE",
		});
		const requested = await requestPublication(config, dispatch, instant);
		const [stored] = await db.select().from(publicationRevision);
		expect(stored?.snapshotJson).not.toContain("PRIVATE_");
		expect(JSON.parse(stored!.snapshotJson).blocks.map((row: { id: string }) => row.id)).toEqual([
			"visible",
		]);
		expect(stored?.nextVisibilityBoundary?.toISOString()).toBe("2026-11-07T00:00:00.000Z");
		await db
			.update(block)
			.set({ config: '{"body":"Changed later"}' })
			.where(eq(block.id, "visible"));
		expect((await db.select().from(publicationRevision))[0]?.snapshotJson).toBe(
			stored?.snapshotJson,
		);
		expect(dispatch).toHaveBeenCalledWith({
			revision: requested.revision,
			sourceDigest: requested.sourceDigest,
			targetId: config.targetId,
			rendererSourceId: config.rendererSourceId,
		});
		const response = JSON.stringify(await admin.status());
		expect(response).not.toContain("snapshotJson");
		expect(response).not.toContain("artifactManifestJson");
		expect(response).not.toContain("PRIVATE_");
	});

	it("deduplicates identical source and private edits without spending another request or dispatch", async () => {
		const first = await requestPublication(config, dispatch, instant);
		const [stored] = await db.select().from(publicationState);
		await db.insert(siteSettings).values({ key: "email_api_key", value: "PRIVATE_CHANGED" });
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 2,
			scheduledStart: new Date("2026-11-08T00:00:00Z"),
			status: "draft",
			config: '{"body":"Hidden"}',
		});
		const same = await requestPublication(config, dispatch, new Date(instant.getTime() + 1));
		expect(same).toMatchObject({ revision: first.revision, deduplicated: true, dispatched: false });
		expect(dispatch).toHaveBeenCalledTimes(1);
		expect((await db.select().from(publicationState))[0]).toMatchObject({
			requestsToday: 1,
			generation: stored?.generation,
			nextVisibilityBoundary: null,
		});
	});

	it("stores a first request whole and counts it once", async () => {
		const future = new Date(instant.getTime() + 600_000);
		await db.insert(block).values({
			id: "future",
			type: "text",
			position: 1,
			scheduledStart: future,
			config: '{"body":"Later"}',
		});
		const first = await requestPublication(config, dispatch, instant);
		const [state] = await db.select().from(publicationState);
		expect(state).toMatchObject({
			requestsToday: 1,
			requestDay: "2026-11-06",
			currentRevision: first.revision,
			approvalRevision: first.revision,
		});
		expect(Number.isSafeInteger(state?.generation)).toBe(true);
		const [row] = await db.select().from(publicationRevision);
		expect(row).toMatchObject({
			revision: first.revision,
			status: "draft",
			requestKind: "manual",
			createdAt: instant,
			nextVisibilityBoundary: future,
			startedAt: null,
			finishedAt: null,
			artifactDigest: null,
			failureCode: null,
		});
		expect(JSON.parse(row!.approvedSourceJson!).blocks).toHaveLength(2);
	});

	describe("when the content goes away while a request is running", () => {
		/** Runs `action` after the page was copied and before the copy is stored. */
		function betweenCopyAndStore(action: () => Promise<unknown>) {
			const batch = db.batch.bind(db);
			vi.spyOn(db, "batch").mockImplementationOnce((async (queries: never) => {
				const copied = await batch(queries);
				await action();
				return copied;
			}) as never);
		}
		const danger = async () =>
			(await import("../danger")).dangerRouter.createCaller(adminContext) as {
				deleteAllContent: () => Promise<unknown>;
				resetEverything: (input: { password: string }) => Promise<unknown>;
			};
		const later = new Date(instant.getTime() + 60_000);
		async function publishFirst() {
			const first = await requestPublication(config, dispatch, instant);
			await execute(claimPublicationStatement(claim(first.revision)));
			await complete(first.revision, "runner-1", instant.getTime());
			await db.update(block).set({ config: '{"body":"SLOW_REQUEST"}' });
			dispatch.mockClear();
		}
		/** No copy of the content, no approval to schedule from, and no run. */
		async function expectNothingLeft() {
			const copies = JSON.stringify(await db.select().from(publicationRevision));
			expect(copies).not.toContain("SLOW_REQUEST");
			const [state] = await db.select().from(publicationState);
			expect(state?.currentRevision ?? null).toBeNull();
			expect(state?.approvalRevision ?? null).toBeNull();
			expect(dispatch).not.toHaveBeenCalled();
		}

		for (const published of [false, true]) {
			for (const action of ["deleteAllContent", "resetEverything"] as const) {
				it(`stores and starts nothing: ${action}, ${published ? "published" : "never published"}`, async () => {
					if (published) await publishFirst();
					else await db.update(block).set({ config: '{"body":"SLOW_REQUEST"}' });
					const router = await danger();
					betweenCopyAndStore(() =>
						action === "resetEverything"
							? router.resetEverything({ password: "current-password" })
							: router.deleteAllContent(),
					);
					await expect(requestPublication(config, dispatch, later)).rejects.toMatchObject({
						code: "CONFLICT",
						message: "The publishing status changed. Check it, then try again.",
					});
					await expectNothingLeft();
				});
			}
		}

		it("refuses a request that was signed in before a reset and reads the new site", async () => {
			await (await danger()).resetEverything({ password: "current-password" });
			await db.insert(user).values({ id: "new", name: "Grace", email: "new@example.com" });
			await db
				.insert(block)
				.values({ id: "new", type: "text", position: 0, config: '{"body":"New site"}' });
			await expect(admin.request()).rejects.toMatchObject({
				code: "CONFLICT",
				message: "The publishing status changed. Check it, then try again.",
			});
			expect(await db.select().from(publicationRevision)).toEqual([]);
			expect(dispatch).not.toHaveBeenCalled();
			const newOwner = createPublicationRouter({
				configuration: () => config,
				dispatch,
			}).createCaller({ session: { user: { id: "new" } }, headers: new Headers() } as never);
			expect(await newOwner.request()).toMatchObject({ deduplicated: false, dispatched: true });
		});

		it("refuses an old request even if the new site has the same generation", async () => {
			await db.insert(publicationState).values({ id: "site", requestDay: "1970-01-01" });
			const router = await danger();
			const swapped = vi.fn(async () => {
				const [old] = await db.select().from(publicationState);
				await router.resetEverything({ password: "current-password" });
				await db.insert(user).values({ id: "new", name: "Grace", email: "new@example.com" });
				await db
					.insert(publicationState)
					.values({ id: "site", requestDay: "1970-01-01", generation: old!.generation });
			});
			betweenCopyAndStore(swapped);
			await expect(admin.request()).rejects.toMatchObject({ code: "CONFLICT" });
			expect(swapped).toHaveBeenCalledOnce();
			expect(await db.select().from(publicationRevision)).toEqual([]);
			expect(dispatch).not.toHaveBeenCalled();
		});

		it("doesn't let a request from before a reset into the new site", async () => {
			// Both sites have published once, so a fixed first generation would match here.
			await publishFirst();
			const router = await danger();
			let next = "";
			betweenCopyAndStore(async () => {
				await router.resetEverything({ password: "current-password" });
				await db.insert(user).values({ id: "new", name: "Grace", email: "new@example.com" });
				await db
					.insert(block)
					.values({ id: "new", type: "text", position: 0, config: '{"body":"New site"}' });
				// The new site's own first request puts a fresh state row in place.
				next = (await requestPublication(config, dispatch, instant)).revision;
			});
			await expect(requestPublication(config, dispatch, later)).rejects.toMatchObject({
				code: "CONFLICT",
			});
			const rows = await db.select().from(publicationRevision);
			expect(rows.map((row) => row.revision)).toEqual([next]);
			expect(JSON.stringify(rows)).not.toContain("SLOW_REQUEST");
			expect((await db.select().from(publicationState))[0]?.currentRevision).toBe(next);
			expect(dispatch).toHaveBeenCalledTimes(1);
		});

		it("doesn't let a request from before a reset match a new, unpublished state row", async () => {
			await db.update(block).set({ config: '{"body":"SLOW_REQUEST"}' });
			const router = await danger();
			betweenCopyAndStore(async () => {
				await router.resetEverything({ password: "current-password" });
				await db.insert(user).values({ id: "new", name: "Grace", email: "new@example.com" });
				// The new owner publishes, but the page can't be published yet: only the row is made.
				await db.insert(siteSettings).values({ key: "custom_css", value: "a{}" });
				await requestPublication(config, dispatch, instant).catch(() => {});
			});
			await expect(requestPublication(config, dispatch, later)).rejects.toMatchObject({
				code: "CONFLICT",
			});
			expect(await db.select().from(publicationState)).toHaveLength(1);
			await expectNothingLeft();
		});

		it("a reset doesn't let an old request into the new site", async () => {
			await db.update(block).set({ config: '{"body":"OLD_PRIVATE"}' });
			const router = await danger();
			betweenCopyAndStore(async () => {
				await router.resetEverything({ password: "current-password" });
				await db.insert(user).values({ id: "new", name: "Grace", email: "new@example.com" });
				await db
					.insert(block)
					.values({ id: "new", type: "text", position: 0, config: '{"body":"New site"}' });
				// The new page changed since it was reviewed, so this request leaves only its state row.
				await expect(
					requestPublication(config, dispatch, instant, "0".repeat(64)),
				).rejects.toMatchObject({
					code: "CONFLICT",
					message: "Your page changed since you opened this. Check it, then publish again.",
				});
				expect(await db.select().from(publicationState)).toHaveLength(1);
			});
			await expect(requestPublication(config, dispatch, later)).rejects.toMatchObject({
				code: "CONFLICT",
				message: "The publishing status changed. Check it, then try again.",
			});
			expect(await db.select().from(publicationRevision)).toEqual([]);
			const [waiting] = await db.select().from(publicationState);
			expect(waiting).toMatchObject({ currentRevision: null, approvalRevision: null });
			expect(dispatch).not.toHaveBeenCalled();

			// The new site can still publish, and only its own page.
			const normal = await requestPublication(config, dispatch, later);
			expect(normal).toMatchObject({ deduplicated: false, dispatched: true });
			expect(dispatch).toHaveBeenCalledTimes(1);
			const rows = await db.select().from(publicationRevision);
			expect(rows.map((row) => row.revision)).toEqual([normal.revision]);
			expect(JSON.stringify(rows)).toContain("New site");
			expect(JSON.stringify(rows)).not.toContain("OLD_PRIVATE");
			expect((await db.select().from(publicationState))[0]).toMatchObject({
				currentRevision: normal.revision,
				requestsToday: 1,
				generation: waiting!.generation + 1,
			});
		});
	});

	it("records the owner's request once, and not a repeat or an anonymous one", async () => {
		await expect(anonymous.request()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
		const first = await admin.request();
		expect(await admin.request()).toMatchObject({ deduplicated: true });
		const audit = await db.select().from(auditLog);
		expect(audit).toHaveLength(1);
		expect(audit[0]).toMatchObject({
			action: "publication.request",
			resourceType: "publication",
			resourceId: first.revision,
			details: JSON.stringify({ targetId: config.targetId }),
		});
	});

	it("deduplicates concurrent requests atomically", async () => {
		const results = await Promise.all([
			requestPublication(config, dispatch, instant),
			requestPublication(config, dispatch, instant),
		]);
		expect(results[0]?.revision).toBe(results[1]?.revision);
		expect(await db.select().from(publicationRevision)).toHaveLength(1);
		expect(dispatch).toHaveBeenCalledTimes(1);
	});

	it("rejects stale review digests and bounds new-source requests to one per minute", async () => {
		await expect(
			requestPublication(config, dispatch, instant, "0".repeat(64)),
		).rejects.toMatchObject({
			code: "CONFLICT",
			message: "Your page changed since you opened this. Check it, then publish again.",
		});
		await expect(
			requestPublication(config, dispatch, instant, undefined, "0".repeat(64)),
		).rejects.toMatchObject({ code: "CONFLICT" });
		expect(await db.select().from(publicationRevision)).toHaveLength(0);
		await requestPublication(config, dispatch, instant);
		await db.update(block).set({ config: '{"body":"New public content"}' });
		await expect(
			requestPublication(
				config,
				dispatch,
				new Date(instant.getTime() + PUBLICATION_MIN_INTERVAL_MS - 1),
			),
		).rejects.toMatchObject({
			code: "TOO_MANY_REQUESTS",
			message: `LinkDen can publish once a minute, up to ${PUBLICATION_DAILY_LIMIT} times a day. Wait a minute, then try again. If it still can't publish, try again later today or tomorrow.`,
		});
		expect(await db.select().from(publicationRevision)).toHaveLength(1);
		await requestPublication(
			config,
			dispatch,
			new Date(instant.getTime() + PUBLICATION_MIN_INTERVAL_MS),
		);
		expect(await db.select().from(publicationRevision)).toHaveLength(2);
	});

	it("records a sanitized dispatch failure, preserves last-good, and permits a later retry", async () => {
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		await complete(first.revision, "runner-1", instant.getTime());
		await db.update(block).set({ config: '{"body":"New public content"}' });
		dispatch.mockRejectedValueOnce(new Error("PRIVATE_PROVIDER_TOKEN"));
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		await expect(
			requestPublication(config, dispatch, new Date(instant.getTime() + 60_000)),
		).rejects.toMatchObject({
			code: "CONFLICT",
			message: "Publishing may not have started. Check the status, then try again.",
		});
		expect(log).toHaveBeenCalledOnce();
		expect(String(log.mock.calls[0]?.[0])).toContain('"stage":"dispatch"');
		expect(JSON.stringify(log.mock.calls)).not.toContain("PRIVATE_PROVIDER_TOKEN");
		const state = (await db.select().from(publicationState))[0];
		expect(state?.lastGoodRevision).toBe(first.revision);
		const failed = (
			await db
				.select()
				.from(publicationRevision)
				.where(eq(publicationRevision.revision, state!.currentRevision!))
		)[0];
		expect(failed?.failureCode).toBe("dispatch_failed");
		expect(JSON.stringify(failed)).not.toContain("PRIVATE_PROVIDER_TOKEN");
		const retry = await requestPublication(config, dispatch, new Date(instant.getTime() + 120_000));
		expect(retry.revision).not.toBe(failed?.revision);
	});

	it("enforces the UTC daily quota and resets it without deleting retained revisions", async () => {
		for (let index = 0; index < 20; index++) {
			await db.update(block).set({ config: JSON.stringify({ body: `Public revision ${index}` }) });
			await requestPublication(config, dispatch, new Date(instant.getTime() + index * 60_000));
		}
		await db.update(block).set({ config: '{"body":"Next public revision"}' });
		await expect(
			requestPublication(config, dispatch, new Date(instant.getTime() + 20 * 60_000)),
		).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
		expect(await db.select().from(publicationRevision)).toHaveLength(20);
		await requestPublication(config, dispatch, new Date(instant.getTime() + 86_400_000));
		expect((await db.select().from(publicationState))[0]?.requestsToday).toBe(1);
		expect(await db.select().from(publicationRevision)).toHaveLength(21);
	});

	it("stops at 100 retained revisions without pruning last-good or older sources", async () => {
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		await complete(first.revision, "runner-1", instant.getTime());
		for (let index = 1; index < 100; index++) {
			await db.update(block).set({ config: JSON.stringify({ body: `Public revision ${index}` }) });
			const time = instant.getTime() + Math.floor(index / 20) * 86_400_000 + (index % 20) * 60_000;
			await requestPublication(config, dispatch, new Date(time));
		}
		await db.update(block).set({ config: '{"body":"Over retained limit"}' });
		await expect(
			requestPublication(config, dispatch, new Date(instant.getTime() + 5 * 86_400_000)),
		).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message:
				'LinkDen keeps up to 100 versions, and you\'ve reached that limit. Follow "Delete old versions" in the Cloudflare guide, then publish again.',
		});
		expect(await db.select().from(publicationRevision)).toHaveLength(100);
		expect((await db.select().from(publicationState))[0]?.lastGoodRevision).toBe(first.revision);
	});

	it("rejects oversized public sources before storing or dispatching them", async () => {
		await db.insert(block).values(
			Array.from({ length: 499 }, (_, position) => ({
				id: `large-${position}`,
				type: "text" as const,
				position: position + 1,
				config: JSON.stringify({ body: "x".repeat(2000) }),
			})),
		);
		await expect(requestPublication(config, dispatch, instant)).rejects.toMatchObject({
			code: "BAD_REQUEST",
		});
		expect(await db.select().from(publicationRevision)).toHaveLength(0);
		expect(dispatch).not.toHaveBeenCalled();
	});
});

describe("content the static renderer refuses", () => {
	const captcha = [
		{ key: "contact_form_enabled", value: "true" },
		{ key: "captcha_provider", value: "turnstile" },
		{ key: "captcha_site_key", value: "site-key" },
		{ key: "captcha_secret_key", value: "captcha-secret" },
	];
	const contactBlock = { id: "contact", type: "connect" as const, position: 1, config: "{}" };
	async function expectRefused(message: string, configuration: typeof config = config) {
		await expect(requestPublication(configuration, dispatch, instant)).rejects.toMatchObject({
			code: "PRECONDITION_FAILED",
			message: expect.stringContaining(message),
		});
		expect(await db.select().from(publicationRevision)).toHaveLength(0);
		expect(dispatch).not.toHaveBeenCalled();
	}

	it("names an empty vCard block before queuing, and queues once it is filled, ended or off", async () => {
		await db.insert(siteSettings).values({ key: "vcard_enabled", value: "true" });
		await db.insert(block).values({
			id: "card",
			type: "vcard",
			title: "Save me",
			position: 1,
			config: '{"nickname":"Only a nickname"}',
		});
		await expectRefused('The contact card "Save me" has no contact details.');
		expect(await admin.status()).toMatchObject({
			available: false,
			contentBlocked: true,
			unavailableReason: expect.stringContaining("has no contact details"),
		});
		// A future block would fail its own scheduled publication.
		await db
			.update(block)
			.set({ scheduledStart: new Date(instant.getTime() + 86_400_000) })
			.where(eq(block.id, "card"));
		await expectRefused("has no contact details");
		await db
			.update(block)
			.set({ scheduledStart: null, scheduledEnd: new Date(instant.getTime() - 1) })
			.where(eq(block.id, "card"));
		await requestPublication(config, dispatch, instant);
		await db
			.update(block)
			.set({ scheduledEnd: null, config: '{"fullName":"Ada"}' })
			.where(eq(block.id, "card"));
		await requestPublication(config, dispatch, new Date(instant.getTime() + 60_000));
		await db.update(block).set({ config: "{}" }).where(eq(block.id, "card"));
		await db.update(siteSettings).set({ value: "false" });
		await requestPublication(config, dispatch, new Date(instant.getTime() + 120_000));
		expect(dispatch).toHaveBeenCalledTimes(3);
	});

	it("refuses custom CSS before queuing, and ignores a blank value", async () => {
		await db.insert(siteSettings).values({ key: "custom_css", value: ".ld-page { opacity: 1; }" });
		await expectRefused("Custom CSS can't be published yet.");
		await db.update(siteSettings).set({ value: " \n" });
		await requestPublication(config, dispatch, instant);
		expect(dispatch).toHaveBeenCalledTimes(1);
		expect(await admin.status()).not.toHaveProperty("contentBlocked");
	});

	it("gives one plain sentence for a saved value the renderer can't read", async () => {
		await db.insert(siteSettings).values({ key: "page_layout", value: "sideways" });
		const sentence = "Something on your page can't be published. Check your profile and blocks.";
		await expectRefused(sentence);
		expect(await admin.status()).toMatchObject({
			contentBlocked: true,
			unavailableReason: sentence,
		});
	});

	it("keeps an active run visible when a later edit can't be published", async () => {
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		await db.insert(siteSettings).values({ key: "custom_css", value: "a{}" });
		expect(await admin.status()).toMatchObject({
			available: false,
			contentBlocked: true,
			current: { revision: first.revision, status: "publishing" },
		});
		await db.update(publicationState).set({ recoveryRequired: true });
		expect(await admin.status()).not.toHaveProperty("contentBlocked");
	});

	it.each(["captcha_provider", "captcha_site_key", "captcha_secret_key"])(
		"refuses a visible contact form without %s",
		async (missing) => {
			await db.insert(siteSettings).values(captcha.filter((row) => row.key !== missing));
			await db.insert(block).values(contactBlock);
			await expectRefused(
				"Your contact form needs a spam check before it can be published. Choose a service and enter both keys under Settings, Spam protection, or hide the form.",
			);
		},
	);

	it("refuses a visible contact form when the deployment has no public contact action", async () => {
		await db.insert(siteSettings).values(captcha);
		await db.insert(block).values(contactBlock);
		await expectRefused("no public address", { ...config, contactActionMissing: true } as never);
		await expect(requestPublication(config, dispatch, instant)).resolves.toMatchObject({
			dispatched: true,
		});
		const stored = await db.select().from(publicationRevision);
		expect(stored).toHaveLength(1);
		expect(JSON.stringify(stored)).not.toContain("captcha-secret");
	});

	it("explains a content-caused build failure in the status, and keeps others generic", async () => {
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		const fail = (code: Parameters<typeof failPublicationStatement>[0]["code"]) =>
			failPublicationStatement({
				revision: first.revision,
				runnerId: "runner-1",
				code,
				now: instant.getTime() + 1,
			});
		expect(() => fail("PRIVATE_DIAGNOSTIC" as never)).toThrow("Unknown publication failure code");
		await execute(fail("content_text_unsupported"));
		expect(await admin.status()).toMatchObject({
			status: "failed",
			current: { failureCode: "content_text_unsupported" },
			failureMessage: expect.stringContaining("some characters in your name"),
		});
		await db.update(publicationRevision).set({ failureCode: "build_failed" });
		expect(await admin.status()).not.toHaveProperty("failureMessage");
	});

	it("uses the editor's names in every publish failure", () => {
		for (const [code, text] of Object.entries(PUBLICATION_CONTENT_FAILURES))
			expect(text, code).not.toMatch(/vCard|CAPTCHA|SEO|Integrations|\u203a/);
	});
});

describe("credentialed runner conditional SQL", () => {
	it("allows one runner to claim and blocks stale, wrong-target and wrong-source claims", async () => {
		const requested = await requestPublication(config, dispatch, instant);
		expect(
			(
				await execute(
					claimPublicationStatement({ ...claim(requested.revision), targetId: "wrong-target" }),
				)
			).rows,
		).toHaveLength(0);
		expect(
			(
				await execute(
					claimPublicationStatement({
						...claim(requested.revision),
						rendererSourceId: "wrong-source",
					}),
				)
			).rows,
		).toHaveLength(0);
		const claims = await Promise.all([
			execute(claimPublicationStatement(claim(requested.revision, "runner-1"))),
			execute(claimPublicationStatement(claim(requested.revision, "runner-2"))),
		]);
		expect(claims.map((result) => result.rows.length).sort()).toEqual([0, 1]);
	});

	it("publishes only after verification receipt, keeps last-good on stale completion, and retains rollback metadata", async () => {
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		await complete(first.revision, "runner-1", instant.getTime());
		let state = (await db.select().from(publicationState))[0];
		expect(state?.lastGoodRevision).toBe(first.revision);
		const published = (await db.select().from(publicationRevision))[0];
		expect(published).toMatchObject({
			status: "published",
			deploymentId: `deployment-${first.revision}`,
			providerVersionId: `version-${first.revision}`,
		});
		expect(JSON.parse(published!.artifactManifestJson!).files).toHaveLength(1);
		const otherTarget = createPublicationRouter({
			configuration: () => ({
				...config,
				targetId: "different-target",
				publicOrigin: "https://other-public.example",
			}),
			dispatch,
		}).createCaller(adminContext);
		expect(await otherTarget.status()).toMatchObject({
			liveVerified: false,
			lastGood: { revision: first.revision },
		});
		await db.update(block).set({ config: '{"body":"Second"}' });
		const second = await requestPublication(config, dispatch, new Date(instant.getTime() + 60_000));
		await execute(
			claimPublicationStatement(claim(second.revision, "runner-2", instant.getTime() + 60_000)),
		);
		await db.update(block).set({ config: '{"body":"Third"}' });
		const third = await requestPublication(config, dispatch, new Date(instant.getTime() + 120_000));
		expect(
			(
				await execute(
					currentPublicationStatement(
						claim(second.revision, "runner-2", instant.getTime() + 120_000),
					),
				)
			).rows,
		).toHaveLength(0);
		await complete(second.revision, "runner-2", instant.getTime() + 120_000);
		state = (await db.select().from(publicationState))[0];
		expect(state).toMatchObject({
			currentRevision: third.revision,
			lastGoodRevision: first.revision,
		});
	});

	it("treats last-good as historical while a different revision is actively publishing", async () => {
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		await complete(first.revision, "runner-1", instant.getTime() + 1);
		await db.update(block).set({ config: '{"body":"Candidate"}' });
		const second = await requestPublication(config, dispatch, new Date(instant.getTime() + 60_000));
		expect(await admin.status()).toMatchObject({
			liveVerified: true,
			current: { revision: second.revision, status: "draft" },
			lastGood: { revision: first.revision },
		});
		await execute(
			claimPublicationStatement(claim(second.revision, "runner-2", instant.getTime() + 60_000)),
		);
		expect(await admin.status()).toMatchObject({
			liveVerified: false,
			recoveryRequired: false,
			current: { revision: second.revision, status: "publishing" },
			lastGood: { revision: first.revision },
		});
	});

	it("retains verified last-good metadata after a failed candidate with verified rollback", async () => {
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		await complete(first.revision, "runner-1", instant.getTime() + 1);
		await db.update(block).set({ config: '{"body":"Candidate"}' });
		const second = await requestPublication(config, dispatch, new Date(instant.getTime() + 60_000));
		await execute(
			claimPublicationStatement(claim(second.revision, "runner-2", instant.getTime() + 60_000)),
		);
		// The runner writes this terminal code only after rollback verification;
		// ambiguous rollback instead latches recoveryRequired (covered separately).
		await execute(
			failPublicationStatement({
				revision: second.revision,
				runnerId: "runner-2",
				code: "verification_failed",
				now: instant.getTime() + 60_001,
			}),
		);
		expect(await admin.status()).toMatchObject({
			liveVerified: true,
			recoveryRequired: false,
			current: { revision: second.revision, status: "failed", failureCode: "verification_failed" },
			lastGood: { revision: first.revision },
		});
	});

	it("makes source fields immutable and rejects activation after the captured visibility boundary", async () => {
		await db.insert(block).values({
			id: "soon",
			type: "text",
			position: 1,
			scheduledStart: new Date(instant.getTime() + 30_000),
			config: '{"body":"Not yet"}',
		});
		const requested = await requestPublication(config, dispatch, instant);
		await expect(
			db
				.update(publicationRevision)
				.set({ snapshotJson: "{}" })
				.where(eq(publicationRevision.revision, requested.revision)),
		).rejects.toThrow();
		await expect(
			db
				.update(publicationRevision)
				.set({ sourceDigest: "0".repeat(64) })
				.where(eq(publicationRevision.revision, requested.revision)),
		).rejects.toThrow();
		expect(
			(
				await execute(
					claimPublicationStatement(
						claim(requested.revision, "runner", instant.getTime() + 30_000),
					),
				)
			).rows,
		).toHaveLength(0);
	});

	it("treats failed recovery as site-wide even for a stale job, with no claim of verified live state", async () => {
		const first = await requestPublication(config, dispatch, instant);
		await execute(claimPublicationStatement(claim(first.revision)));
		await db.update(block).set({ config: '{"body":"Second"}' });
		const second = await requestPublication(config, dispatch, new Date(instant.getTime() + 60_000));
		await execute(
			failPublicationStatement({
				revision: first.revision,
				runnerId: "runner-1",
				code: "recovery_required",
				now: instant.getTime() + 60_000,
			}),
		);
		expect((await db.select().from(publicationState))[0]).toMatchObject({
			recoveryRequired: true,
			recoveryRevision: first.revision,
			currentRevision: second.revision,
		});
		expect(
			(
				await execute(
					claimPublicationStatement(claim(second.revision, "runner-2", instant.getTime() + 60_000)),
				)
			).rows,
		).toHaveLength(0);
		await expect(
			requestPublication(config, dispatch, new Date(instant.getTime() + 120_000)),
		).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
		expect(await admin.status()).toMatchObject({
			recoveryRequired: true,
			liveVerified: false,
			available: false,
			status: "failed",
		});
	});
});
