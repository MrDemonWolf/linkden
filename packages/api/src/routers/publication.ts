import { db } from "@linkden/db";
import { publicationContentFailure } from "@linkden/db/publication";
import {
	block,
	publicationRevision,
	publicationState,
	socialNetwork,
	user,
} from "@linkden/db/schema/index";
import { MAX_BLOCKS } from "@linkden/validators/blocks";
import { isCaptchaProvider } from "@linkden/validators/captcha-origins";
import {
	PUBLIC_PAGE_SETTING_KEYS,
	resolvePublicProfile,
} from "@linkden/validators/public-settings";
import {
	type ApprovedPublicationSource,
	approvedPublicationSourceDigest,
	approvedPublicationSourceSchema,
	createApprovedPublicationSource,
	MAX_PUBLIC_SNAPSHOT_BYTES,
	MAX_PUBLICATION_REVISIONS,
	PUBLICATION_DAILY_LIMIT,
	PUBLICATION_MIN_INTERVAL_MS,
	PUBLICATION_QUEUE_TIMEOUT_MS,
	PUBLICATION_SCHEDULE_INTERVAL_MS,
	type PublicationConfiguration,
	type PublicationJobReference,
	publicationIdentitySchema,
	publicationMode,
	publicationSourceDigest,
	snapshotFromApprovedSource,
} from "@linkden/validators/publication";
import {
	PUBLISHING_INCOMPLETE,
	PUBLISHING_NOT_SET_UP,
} from "@linkden/validators/publication-config";
import { withoutSettingLogins } from "@linkden/validators/settings-registry";
import { hasVcardContent, safeParseVcardData } from "@linkden/validators/vcard";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, getTableColumns, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, router } from "../index";
import { logAudit } from "../utils/audit";
import { settingsQuery, toSettingsMap } from "../utils/settings";

export type {
	PublicationConfiguration,
	PublicationJobReference,
} from "@linkden/validators/publication";
export type PublicationDispatch = (job: PublicationJobReference) => Promise<void>;
/** `contactActionMissing`: this deployment has no public endpoint a contact form could post to. */
type RequestConfiguration = PublicationConfiguration & { contactActionMissing?: boolean };
export interface PublicationDependencies {
	configuration: () => RequestConfiguration;
	dispatch?: PublicationDispatch;
}

const disabled: PublicationConfiguration = {
	enabled: false,
	mode: "static",
	unavailableReason: PUBLISHING_NOT_SET_UP,
};
// Owner-facing text used by both `status` and `request`.
const STORAGE_UNAVAILABLE =
	"LinkDen can't read its publishing records. Check the database migrations on the server, then try again.";
const RECOVERY_REQUIRED =
	"LinkDen can't tell which version is live, so publishing is paused. The Cloudflare guide explains how to recover it.";
const PAGE_CHANGED = "Your page changed since you opened this. Check it, then publish again.";
const PAGE_TOO_LARGE =
	"Your page is over the 1 MB limit for publishing. Remove or shorten some blocks, then publish again.";
const STATUS_CHANGED = "The publishing status changed. Check it, then try again.";
const enabledConfigurationSchema = publicationIdentitySchema.extend({
	enabled: z.literal(true),
	schedulerEnabled: z.boolean().optional().default(false),
	contactActionMissing: z.boolean().optional().default(false),
	// `abort`: without it zod runs the refinement on an unparseable value, and `new URL` throws.
	publicOrigin: z.url({ protocol: /^https?$/, abort: true }).refine((value) => {
		const url = new URL(value);
		return !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
	}),
});
const requestInputSchema = z
	.object({
		expectedSourceDigest: z
			.string()
			.regex(/^[a-f0-9]{64}$/)
			.optional(),
		expectedApprovalDigest: z
			.string()
			.regex(/^[a-f0-9]{64}$/)
			.optional(),
	})
	.strict();

const metadataFields = {
	revision: publicationRevision.revision,
	sourceDigest: publicationRevision.sourceDigest,
	approvedSourceDigest: publicationRevision.approvedSourceDigest,
	approvalRevision: publicationRevision.approvalRevision,
	requestKind: publicationRevision.requestKind,
	targetId: publicationRevision.targetId,
	rendererSourceId: publicationRevision.rendererSourceId,
	publicOrigin: publicationRevision.publicOrigin,
	status: publicationRevision.status,
	createdAt: publicationRevision.createdAt,
	startedAt: publicationRevision.startedAt,
	finishedAt: publicationRevision.finishedAt,
	nextVisibilityBoundary: publicationRevision.nextVisibilityBoundary,
	artifactDigest: publicationRevision.artifactDigest,
	deploymentId: publicationRevision.deploymentId,
	providerVersionId: publicationRevision.providerVersionId,
	failureCode: publicationRevision.failureCode,
};

async function head() {
	const [state] = await db.select().from(publicationState).where(eq(publicationState.id, "site"));
	const revisions = state
		? await db
				.select(metadataFields)
				.from(publicationRevision)
				.where(
					sql`${publicationRevision.revision} in (${state.currentRevision}, ${state.lastGoodRevision})`,
				)
		: [];
	return {
		state,
		current: revisions.find((row) => row.revision === state?.currentRevision) ?? null,
		lastGood: revisions.find((row) => row.revision === state?.lastGoodRevision) ?? null,
	};
}

/**
 * Content the static publisher refuses (e.g. apps/web/src/lib/static-public-page.ts), reported before a
 * request is spent. Covers approved future blocks too: they would fail at their scheduled start.
 */
function assertPublishable(
	source: ApprovedPublicationSource,
	hasCaptchaSecret: boolean,
	contactActionMissing: boolean,
	now: Date,
) {
	const reject = (message: string): never => {
		throw new TRPCError({ code: "PRECONDITION_FAILED", message });
	};
	// Always a pending gate in the publisher (apps/public/publication-preflight.ts).
	if (source.settings.custom_css?.trim())
		reject("Custom CSS can't be published yet. Remove it under Design, Theme, then publish again.");
	const blocks = source.blocks.filter(
		(row) => !row.scheduledEnd || new Date(row.scheduledEnd) >= now,
	);
	const emptyCard = blocks.find(
		(row) => row.type === "vcard" && !hasVcardContent(safeParseVcardData(row.config)),
	);
	if (emptyCard)
		reject(
			`The contact card${emptyCard.title ? ` "${emptyCard.title}"` : ""} has no contact details. Add a name, organization, email or phone number, or hide the block.`,
		);
	if (!blocks.some((row) => row.type === "connect")) return;
	if (
		!isCaptchaProvider(source.settings.captcha_provider) ||
		!source.settings.captcha_site_key ||
		!hasCaptchaSecret
	)
		reject(
			"Your contact form needs a spam check before it can be published. Choose a service and enter both keys under Settings, Spam protection, or hide the form.",
		);
	if (contactActionMissing)
		reject(
			"Your contact form has no public address to send messages to. Set PUBLIC_CONTACT_URL on the server and the matching PUBLICATION_CONTACT_ACTION on the publisher, or hide the form.",
		);
}

async function freezeSource(config: z.infer<typeof enabledConfigurationSchema>, now: Date) {
	const [profiles, blocks, socials, settings, captchaSecret] = await db.batch([
		db.select({ name: user.name }).from(user).limit(1),
		db
			.select()
			.from(block)
			.where(and(eq(block.isEnabled, true), eq(block.status, "published")))
			.orderBy(asc(block.position), asc(block.createdAt), asc(block.id))
			.limit(MAX_BLOCKS + 1),
		db
			.select()
			.from(socialNetwork)
			.where(eq(socialNetwork.isActive, true))
			.orderBy(asc(socialNetwork.addedAt), asc(socialNetwork.slug))
			.limit(201),
		settingsQuery(PUBLIC_PAGE_SETTING_KEYS),
		// Only whether it is there. The key itself must never reach the snapshot.
		settingsQuery(["captcha_secret_key"]),
	]);
	const profile = profiles[0];
	if (!profile)
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Finish setting up your profile, then publish.",
		});
	const values = withoutSettingLogins(toSettingsMap(settings));
	try {
		const approvedSource = createApprovedPublicationSource({
			revision: crypto.randomUUID(),
			publicOrigin: config.publicOrigin,
			builtAt: now.toISOString(),
			profile: resolvePublicProfile(values, profile),
			settings: values,
			blocks,
			socialNetworks: socials,
		});
		assertPublishable(approvedSource, !!captchaSecret[0]?.value, config.contactActionMissing, now);
		const snapshot = snapshotFromApprovedSource(
			approvedSource,
			crypto.randomUUID(),
			now.toISOString(),
		);
		const snapshotJson = JSON.stringify(snapshot);
		if (new TextEncoder().encode(snapshotJson).byteLength > MAX_PUBLIC_SNAPSHOT_BYTES)
			throw new TRPCError({ code: "BAD_REQUEST", message: PAGE_TOO_LARGE });
		return {
			snapshot,
			snapshotJson,
			approvedSourceJson: JSON.stringify(approvedSource),
			approvedSourceDigest: await approvedPublicationSourceDigest(approvedSource, {
				targetId: config.targetId,
				rendererSourceId: config.rendererSourceId,
			}),
			sourceDigest: await publicationSourceDigest(snapshot, {
				targetId: config.targetId,
				rendererSourceId: config.rendererSourceId,
			}),
		};
	} catch (error) {
		if (error instanceof TRPCError) throw error;
		if (
			error instanceof z.ZodError &&
			error.issues.some((issue) => issue.message === "Approved publication source exceeds 1 MB")
		)
			throw new TRPCError({ code: "BAD_REQUEST", message: PAGE_TOO_LARGE });
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Something on your page can't be published. Check your profile and blocks.",
		});
	}
}

function configured(value: PublicationConfiguration) {
	if (!value.enabled)
		throw new TRPCError({ code: "PRECONDITION_FAILED", message: value.unavailableReason });
	const parsed = enabledConfigurationSchema.safeParse(value);
	if (!parsed.success)
		throw new TRPCError({ code: "PRECONDITION_FAILED", message: PUBLISHING_INCOMPLETE });
	return parsed.data;
}

function isGuardError(error: unknown, marker: string): boolean {
	return (
		error instanceof Error && (error.message.includes(marker) || isGuardError(error.cause, marker))
	);
}

function sameSource(
	current: Awaited<ReturnType<typeof head>>["current"],
	digest: string,
	now: Date,
): current is NonNullable<Awaited<ReturnType<typeof head>>["current"]> {
	return (
		!!current &&
		current.sourceDigest === digest &&
		current.status !== "failed" &&
		(current.status !== "draft" ||
			now.getTime() < current.createdAt.getTime() + PUBLICATION_QUEUE_TIMEOUT_MS) &&
		(current.status === "published" ||
			!current.nextVisibilityBoundary ||
			current.nextVisibilityBoundary > now)
	);
}

/**
 * Store the copy only if the site is still at the generation read before the copy was made.
 * Deleting content raises the generation. A reset removes the state row, and the next one starts
 * at a random generation. So a slow request can't put deleted content back. Returns false when
 * nothing was stored. `ownerId` must still exist: a request that was signed in before a reset may
 * read the state only after it.
 */
async function insertRevision(
	values: typeof publicationRevision.$inferInsert,
	generation: number,
	ownerId?: string,
): Promise<boolean> {
	// INSERT ... SELECT needs every column, in table order.
	const row = Object.fromEntries(
		Object.entries(getTableColumns(publicationRevision)).map(([key, column]) => {
			const value = values[key as keyof typeof values];
			return [key, (value == null ? sql`NULL` : sql`${sql.param(value, column)}`).as(column.name)];
		}),
	);
	const inserted = await db
		.insert(publicationRevision)
		.select(
			db
				.select(row as never)
				.from(publicationState)
				.where(
					and(
						eq(publicationState.id, "site"),
						eq(publicationState.generation, generation),
						ownerId ? sql`EXISTS (SELECT 1 FROM ${user} WHERE ${user.id} = ${ownerId})` : undefined,
					),
				) as never,
		)
		.returning({ revision: publicationRevision.revision });
	return inserted.length === 1;
}

/** Internal caller is also reusable by a later controlled scheduler; no unauthenticated HTTP endpoint. */
export async function requestPublication(
	configuration: RequestConfiguration,
	dispatch: PublicationDispatch | undefined,
	now = new Date(),
	expectedSourceDigest?: string,
	expectedApprovalDigest?: string,
	ownerId?: string,
) {
	const config = configured(configuration);
	if (!dispatch)
		throw new TRPCError({ code: "PRECONDITION_FAILED", message: PUBLISHING_INCOMPLETE });
	let before: Awaited<ReturnType<typeof head>>;
	try {
		before = await head();
		if (!before.state) {
			// First use: a delete can only raise a generation that exists. The start is random because a
			// reset deletes this row: from a fixed start, a request from before it would match the new row.
			// The old day makes the insert trigger start a fresh daily count.
			await db
				.insert(publicationState)
				.values({
					id: "site",
					requestDay: "1970-01-01",
					generation: sql`random() & 2147483647`,
				})
				.onConflictDoNothing();
			before = await head();
		}
	} catch {
		throw new TRPCError({ code: "PRECONDITION_FAILED", message: STORAGE_UNAVAILABLE });
	}
	// Read once, before the page is copied, and never again in this request.
	const generation = before.state?.generation;
	if (generation === undefined) throw new TRPCError({ code: "CONFLICT", message: STATUS_CHANGED });
	if (before.state?.recoveryRequired)
		throw new TRPCError({ code: "PRECONDITION_FAILED", message: RECOVERY_REQUIRED });
	const source = await freezeSource(config, now);
	if (
		(expectedSourceDigest && expectedSourceDigest !== source.sourceDigest) ||
		(expectedApprovalDigest && expectedApprovalDigest !== source.approvedSourceDigest)
	)
		throw new TRPCError({ code: "CONFLICT", message: PAGE_CHANGED });
	if (
		sameSource(before.current, source.sourceDigest, now) &&
		before.current.approvedSourceDigest === source.approvedSourceDigest
	) {
		const [updated] = await db
			.update(publicationState)
			.set({
				nextVisibilityBoundary: source.snapshot.nextVisibilityBoundary
					? new Date(source.snapshot.nextVisibilityBoundary)
					: null,
			})
			.where(
				and(
					eq(publicationState.id, "site"),
					eq(publicationState.currentRevision, before.current.revision),
					eq(publicationState.recoveryRequired, false),
				),
			)
			.returning({ revision: publicationState.currentRevision });
		if (!updated) throw new TRPCError({ code: "CONFLICT", message: STATUS_CHANGED });
		return { ...before.current, deduplicated: true, dispatched: false };
	}
	let stored = false;
	let failure: unknown;
	try {
		stored = await insertRevision(
			{
				revision: source.snapshot.revision,
				sourceDigest: source.sourceDigest,
				targetId: config.targetId,
				rendererSourceId: config.rendererSourceId,
				publicOrigin: source.snapshot.publicOrigin,
				snapshotJson: source.snapshotJson,
				approvedSourceJson: source.approvedSourceJson,
				approvedSourceDigest: source.approvedSourceDigest,
				approvalRevision: source.snapshot.revision,
				requestKind: "manual",
				status: "draft",
				nextVisibilityBoundary: source.snapshot.nextVisibilityBoundary
					? new Date(source.snapshot.nextVisibilityBoundary)
					: null,
				createdAt: now,
			},
			generation,
			ownerId,
		);
	} catch (error) {
		failure = error;
	}
	if (!stored) {
		// An equal request at the same moment may have stored this version already.
		const latest = await head();
		if (
			!latest.state?.recoveryRequired &&
			sameSource(latest.current, source.sourceDigest, now) &&
			latest.current.approvedSourceDigest === source.approvedSourceDigest
		)
			return { ...latest.current, deduplicated: true, dispatched: false };
		// No error: the content was deleted, LinkDen was reset or another version was stored.
		if (!failure)
			throw latest.state?.recoveryRequired
				? new TRPCError({ code: "PRECONDITION_FAILED", message: RECOVERY_REQUIRED })
				: new TRPCError({ code: "CONFLICT", message: STATUS_CHANGED });
		if (isGuardError(failure, "publication_recovery_required"))
			throw new TRPCError({ code: "PRECONDITION_FAILED", message: RECOVERY_REQUIRED });
		if (isGuardError(failure, "publication_revision_limit"))
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message: `LinkDen keeps up to ${MAX_PUBLICATION_REVISIONS} versions, and you've reached that limit. Follow "Delete old versions" in the Cloudflare guide, then publish again.`,
			});
		if (isGuardError(failure, "publication_request_limit"))
			throw new TRPCError({
				code: "TOO_MANY_REQUESTS",
				message: `LinkDen can publish once a minute, up to ${PUBLICATION_DAILY_LIMIT} times a day. Wait a minute, then try again. If it still can't publish, try again later today or tomorrow.`,
			});
		throw failure;
	}
	const job: PublicationJobReference = {
		revision: source.snapshot.revision,
		sourceDigest: source.sourceDigest,
		targetId: config.targetId,
		rendererSourceId: config.rendererSourceId,
	};
	try {
		await dispatch(job);
	} catch {
		// A dispatch timeout might arrive after CI claimed it. Do not fail a claimed run.
		await db
			.update(publicationRevision)
			.set({ status: "failed", failureCode: "dispatch_failed", finishedAt: new Date() })
			.where(
				and(
					eq(publicationRevision.revision, job.revision),
					eq(publicationRevision.status, "draft"),
				),
			);
		// The caught error is never logged: it can carry the provider's text.
		console.error(
			JSON.stringify({
				level: "error",
				path: "publication.request",
				stage: "dispatch",
				reason: "Publishing could not be started",
			}),
		);
		// A 4xx on purpose: the editor and the error formatter hide the words of a 5xx.
		throw new TRPCError({
			code: "CONFLICT",
			message: "Publishing may not have started. Check the status, then try again.",
		});
	}
	const [row] = await db
		.select(metadataFields)
		.from(publicationRevision)
		.where(eq(publicationRevision.revision, job.revision));
	if (!row) throw new TRPCError({ code: "CONFLICT", message: STATUS_CHANGED });
	return { ...row, deduplicated: false, dispatched: true };
}

export function createPublicationRouter(
	dependencies: PublicationDependencies = { configuration: () => disabled },
) {
	return router({
		status: protectedProcedure.query(async () => {
			const configuration = dependencies.configuration();
			// Whether a save is already live ("direct") or waits for Publish ("static").
			const mode = publicationMode(configuration);
			// Set only when saved content is the cause: `failureMessage` for the last build,
			// `contentBlocked` when the content can't be published as it is now.
			const contentFailure: { failureMessage?: string; contentBlocked?: boolean } = {};
			const unavailable = (reason: string) => ({
				mode,
				status: "draft" as const,
				available: false,
				unavailableReason: reason,
				...contentFailure,
				sourceDigest: null,
				approvalDigest: null,
				hasUnpublishedChanges: null,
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
					minIntervalMs: PUBLICATION_MIN_INTERVAL_MS,
					dailyRequests: PUBLICATION_DAILY_LIMIT,
					retainedRevisions: MAX_PUBLICATION_REVISIONS,
					snapshotBytes: MAX_PUBLIC_SNAPSHOT_BYTES,
				},
			});
			// Optional publication tables are not required just to run the editor.
			if (!configuration.enabled) return unavailable(configuration.unavailableReason);
			const validatedConfiguration = enabledConfigurationSchema.safeParse(configuration);
			if (!validatedConfiguration.success || !dependencies.dispatch)
				return unavailable(PUBLISHING_INCOMPLETE);
			let current: Awaited<ReturnType<typeof head>>;
			try {
				current = await head();
			} catch {
				return unavailable(STORAGE_UNAVAILABLE);
			}
			let sourceDigest: string | null = null;
			let approvalDigest: string | null = null;
			let unavailableReason: string | null = null;
			if (configuration.enabled) {
				try {
					const source = await freezeSource(configured(configuration), new Date());
					sourceDigest = source.sourceDigest;
					approvalDigest = source.approvedSourceDigest;
				} catch (error) {
					if (error instanceof TRPCError) {
						unavailableReason = error.message;
						if (!current.state?.recoveryRequired) contentFailure.contentBlocked = true;
					} else unavailableReason = "LinkDen can't read your saved page. Try again.";
				}
			}
			if (current.state?.recoveryRequired) unavailableReason = RECOVERY_REQUIRED;
			// The same approval gives another page once a scheduled time has passed.
			const hasUnpublishedChanges = sourceDigest
				? sourceDigest !== current.current?.sourceDigest ||
					(!!current.current?.approvedSourceDigest &&
						approvalDigest !== current.current?.approvedSourceDigest)
				: null;
			const now = Date.now();
			const overdue =
				(!!current.state?.nextVisibilityBoundary &&
					current.state.nextVisibilityBoundary.getTime() <= now) ||
				// Only a version from the same approval: a new publish or a delete replaces the old schedule.
				(!!current.current &&
					current.current.approvalRevision === current.lastGood?.approvalRevision &&
					!!current.lastGood?.nextVisibilityBoundary &&
					current.lastGood.nextVisibilityBoundary.getTime() <= now &&
					current.lastGood.sourceDigest !== current.current.sourceDigest);
			if (current.current?.status === "failed" && !current.state?.recoveryRequired) {
				const message = publicationContentFailure(current.current.failureCode);
				if (message) contentFailure.failureMessage = message;
			}
			const target = enabledConfigurationSchema.safeParse(configuration);
			const lastGoodMatchesTarget =
				target.success &&
				current.lastGood?.targetId === target.data.targetId &&
				current.lastGood.publicOrigin === new URL(target.data.publicOrigin).origin;
			const activationPending =
				current.current?.status === "publishing" &&
				current.current.revision !== current.lastGood?.revision;
			return {
				mode,
				status:
					current.state?.recoveryRequired || current.current?.status === "failed"
						? ("failed" as const)
						: hasUnpublishedChanges || !sourceDigest
							? ("draft" as const)
							: (current.current?.status ?? "draft"),
				available: configuration.enabled && !!dependencies.dispatch && !unavailableReason,
				unavailableReason,
				...contentFailure,
				sourceDigest,
				approvalDigest,
				hasUnpublishedChanges,
				current: current.current,
				lastGood: current.lastGood,
				liveVerified:
					!!lastGoodMatchesTarget && !activationPending && !current.state?.recoveryRequired,
				recoveryRequired: current.state?.recoveryRequired ?? false,
				nextVisibilityBoundary: current.state?.nextVisibilityBoundary ?? null,
				scheduler: {
					configured: configuration.enabled && configuration.schedulerEnabled === true,
					cadenceMinutes: 5,
					approvalAvailable: !!current.state?.approvalRevision,
					overdue,
					lastAttemptAt: current.state?.lastScheduleAttemptAt ?? null,
					failureCode:
						current.state?.scheduleFailureCode ??
						(current.current?.status === "failed" ? current.current.failureCode : null),
				},
				limits: {
					minIntervalMs: PUBLICATION_MIN_INTERVAL_MS,
					dailyRequests: PUBLICATION_DAILY_LIMIT,
					retainedRevisions: MAX_PUBLICATION_REVISIONS,
					snapshotBytes: MAX_PUBLIC_SNAPSHOT_BYTES,
				},
			};
		}),
		request: protectedProcedure
			.input(requestInputSchema.optional())
			.mutation(async ({ ctx, input }) => {
				const result = await requestPublication(
					dependencies.configuration(),
					dependencies.dispatch,
					new Date(),
					input?.expectedSourceDigest,
					input?.expectedApprovalDigest,
					ctx.session.user.id,
				);
				// Here, not in requestPublication: only the owner's own requests are admin actions.
				if (!result.deduplicated)
					await logAudit("publication.request", "publication", result.revision, {
						targetId: result.targetId,
					});
				return result;
			}),
	});
}

/** Five-minute opt-in dispatcher. No authoring table is read anywhere in this path. */
export async function runScheduledPublication(
	configuration: PublicationConfiguration,
	dispatch: PublicationDispatch | undefined,
	now = new Date(),
) {
	if (!configuration.enabled || !configuration.schedulerEnabled || !dispatch)
		return { status: "disabled" as const };
	const config = configured(configuration);
	const before = await head();
	const state = before.state;
	if (
		!state?.approvalRevision ||
		!state.nextVisibilityBoundary ||
		state.nextVisibilityBoundary > now
	)
		return { status: "idle" as const };
	if (state.recoveryRequired || before.current?.status === "failed")
		return { status: "failed" as const };
	// Never supersede an active runner whose remote activation may be in flight.
	if (before.current?.status === "publishing") return { status: "pending" as const };
	const [attempt] = await db
		.update(publicationState)
		.set({
			lastScheduleAttemptAt: now,
			scheduleFailureCode: null,
		})
		.where(
			and(
				eq(publicationState.id, "site"),
				eq(publicationState.approvalRevision, state.approvalRevision),
				eq(publicationState.generation, state.generation),
				eq(publicationState.recoveryRequired, false),
				sql`(${publicationState.lastScheduleAttemptAt} IS NULL OR ${publicationState.lastScheduleAttemptAt} <= ${new Date(now.getTime() - PUBLICATION_SCHEDULE_INTERVAL_MS)})`,
			),
		)
		.returning({ id: publicationState.id });
	if (!attempt) return { status: "pending" as const };
	let failureCode = "source_unavailable";
	try {
		const [approval] = await db
			.select()
			.from(publicationRevision)
			.where(eq(publicationRevision.revision, state.approvalRevision));
		if (!approval?.approvedSourceJson || !approval.approvedSourceDigest)
			throw new Error("Approved source unavailable");
		if (
			approval.targetId !== config.targetId ||
			approval.rendererSourceId !== config.rendererSourceId ||
			approval.publicOrigin !== new URL(config.publicOrigin).origin
		) {
			failureCode = "configuration_changed";
			throw new Error("Approval target changed");
		}
		const approved = approvedPublicationSourceSchema.parse(JSON.parse(approval.approvedSourceJson));
		const identity = { targetId: config.targetId, rendererSourceId: config.rendererSourceId };
		if (
			(await approvedPublicationSourceDigest(approved, identity)) !== approval.approvedSourceDigest
		)
			throw new Error("Approval digest mismatch");
		const snapshot = snapshotFromApprovedSource(approved, crypto.randomUUID(), now.toISOString());
		const sourceDigest = await publicationSourceDigest(snapshot, identity);
		if (sameSource(before.current, sourceDigest, now)) {
			const [updated] = await db
				.update(publicationState)
				.set({
					nextVisibilityBoundary: snapshot.nextVisibilityBoundary
						? new Date(snapshot.nextVisibilityBoundary)
						: null,
				})
				.where(
					and(
						eq(publicationState.id, "site"),
						eq(publicationState.approvalRevision, state.approvalRevision),
						eq(publicationState.generation, state.generation),
					),
				)
				.returning({ id: publicationState.id });
			return { status: updated ? ("unchanged" as const) : ("superseded" as const) };
		}
		const snapshotJson = JSON.stringify(snapshot);
		if (new TextEncoder().encode(snapshotJson).byteLength > MAX_PUBLIC_SNAPSHOT_BYTES)
			throw new Error("Scheduled public snapshot exceeds its size limit");
		failureCode = "request_failed";
		await db.insert(publicationRevision).values({
			revision: snapshot.revision,
			sourceDigest,
			targetId: config.targetId,
			rendererSourceId: config.rendererSourceId,
			publicOrigin: snapshot.publicOrigin,
			snapshotJson,
			approvedSourceDigest: approval.approvedSourceDigest,
			approvalRevision: approval.revision,
			requestKind: "scheduled",
			parentGeneration: state.generation,
			nextVisibilityBoundary: snapshot.nextVisibilityBoundary
				? new Date(snapshot.nextVisibilityBoundary)
				: null,
			createdAt: now,
		});
		const job = {
			revision: snapshot.revision,
			sourceDigest,
			targetId: config.targetId,
			rendererSourceId: config.rendererSourceId,
		};
		try {
			await dispatch(job);
		} catch {
			const failed = await db
				.update(publicationRevision)
				.set({ status: "failed", failureCode: "dispatch_failed", finishedAt: now })
				.where(
					and(
						eq(publicationRevision.revision, job.revision),
						eq(publicationRevision.status, "draft"),
					),
				)
				.returning({ revision: publicationRevision.revision });
			return { status: failed.length ? ("failed" as const) : ("pending" as const) };
		}
		return { status: "dispatched" as const, revision: job.revision };
	} catch (error) {
		if (isGuardError(error, "publication_approval_superseded"))
			return { status: "superseded" as const };
		if (
			isGuardError(error, "publication_request_limit") ||
			isGuardError(error, "publication_revision_limit")
		)
			failureCode = "request_limit";
		await db
			.update(publicationState)
			.set({ scheduleFailureCode: failureCode })
			.where(
				and(
					eq(publicationState.id, "site"),
					eq(publicationState.approvalRevision, state.approvalRevision),
					eq(publicationState.generation, state.generation),
				),
			);
		return { status: "failed" as const };
	}
}
