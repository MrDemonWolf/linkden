import { auditLog, user } from "@linkden/db/schema/index";
import type { AnySqliteDb } from "@linkden/db/settings-read";
import { DAILY_JOB_HOUR_UTC, NIGHTLY_COPY_DAYS } from "@linkden/validators/retention";
import { asc, desc, eq, inArray } from "drizzle-orm";

/** audit_log action of the row each nightly run writes before it starts. */
export const NIGHTLY_COPY_ACTION = "backup.nightly";
/** audit_log action of the row that keeps when nightly copies began. See startOf. */
const START_ACTION = "backup.nightly-start";
/** The `reason` in that row when the database is over the size limit. */
export const TOO_LARGE = "too-large";
/** A run with no result after this long was cut off. */
const RUN_LIMIT_MS = 15 * 60 * 1000;
/** A run counts as missed this long after its hour. */
const GRACE_MS = 60 * 60 * 1000;

export const nightlyCopyKey = (now: Date) => `d1/${now.toISOString().slice(0, 10)}.sql`;

/** The part of R2Bucket this needs, so the package takes no Workers types. */
export interface NightlyCopyBucket {
	head(key: string): Promise<{
		size: number;
		uploaded: Date;
		customMetadata?: Record<string, string>;
	} | null>;
}

export interface NightlyCopyStatus {
	/**
	 * off: this deploy has no backup bucket. waiting: no run is on record and none
	 * was due yet. running: a run started a moment ago. ok: the copy of the
	 * last run's night is in the bucket. failed: the last run failed or was cut off. too-large: the
	 * database is over the size limit. missed: a run was due and never started.
	 * gone: the last run finished, but its file is missing or was replaced.
	 */
	state: "off" | "waiting" | "running" | "ok" | "failed" | "too-large" | "missed" | "gone";
	/** The newest copy the API Worker made that is still in the bucket. ISO time. */
	lastCopy: { at: string; bytes: number; key: string } | null;
	/** When the last run started. ISO time, or null when none is on record. */
	lastRunAt: string | null;
	/** The last daily run that should have happened. ISO time, set only when missed. */
	missedAt: string | null;
	/** The next daily run. ISO time, or null when the state is off. */
	nextRunAt: string | null;
}

interface Run {
	id: string;
	startedAt: Date;
	key: string | null;
	details: string | null;
}

/** The newest daily run at or before `time`. */
function lastSlot(time: number): Date {
	const slot = new Date(time);
	slot.setUTCHours(DAILY_JOB_HOUR_UTC, 0, 0, 0);
	if (slot.getTime() > time) slot.setUTCDate(slot.getUTCDate() - 1);
	return slot;
}

function resultOf(run: Run): { ok?: boolean; reason?: string } | null {
	if (run.details === null) return null;
	try {
		return JSON.parse(run.details);
	} catch {
		return { ok: false };
	}
}

/**
 * When nightly copies began, for a site with no run on record: the later of its
 * setup and the deploy that brought them. Kept the first time it is asked for, by a
 * scheduled job or the status, so a later deploy can't hide a missed night.
 */
async function startOf(db: AnySqliteDb, now: Date, deployedAt?: string): Promise<number> {
	const kept = async (): Promise<number | undefined> => {
		const [row]: { at: Date }[] = await db
			.select({ at: auditLog.createdAt })
			.from(auditLog)
			.where(eq(auditLog.action, START_ACTION))
			.orderBy(asc(auditLog.createdAt))
			.limit(1);
		return row?.at.getTime();
	};
	const known = await kept();
	if (known !== undefined) return known;
	const [account]: { createdAt: Date }[] = await db
		.select({ createdAt: user.createdAt })
		.from(user)
		.limit(1);
	if (!account) return now.getTime();
	const start = Math.max(account.createdAt.getTime(), Date.parse(deployedAt ?? "") || 0);
	await db
		.insert(auditLog)
		// A fixed id: two first readers at once still leave one row.
		.values({ id: START_ACTION, action: START_ACTION, createdAt: new Date(start) })
		.onConflictDoNothing();
	// Another caller may have written first, with another deploy's time. The row decides.
	return (await kept()) ?? start;
}

/**
 * Keeps that start without waiting for the owner to open Settings, so a deploy
 * before the first look can't hide a missed night. The daily job calls it before the
 * cleanup, which can be cut off. The five-minute job, which only sites with the
 * publishing schedule have, calls it too.
 */
export async function keepNightlyStart(
	db: AnySqliteDb,
	now: Date,
	deployedAt?: string,
): Promise<void> {
	const [known]: { id: string }[] = await db
		.select({ id: auditLog.id })
		.from(auditLog)
		.where(inArray(auditLog.action, [NIGHTLY_COPY_ACTION, START_ACTION]))
		.limit(1);
	if (!known) await startOf(db, now, deployedAt);
}

/** `deployedAt` is the time of the running Worker version, when it is known. */
export async function readNightlyCopyStatus(
	db: AnySqliteDb,
	bucket: NightlyCopyBucket | undefined,
	now: Date,
	deployedAt?: string,
): Promise<NightlyCopyStatus> {
	if (!bucket) {
		return { state: "off", lastCopy: null, lastRunAt: null, missedAt: null, nextRunAt: null };
	}
	const runs: Run[] = await db
		.select({
			id: auditLog.id,
			startedAt: auditLog.createdAt,
			key: auditLog.resourceId,
			details: auditLog.details,
		})
		.from(auditLog)
		.where(eq(auditLog.action, NIGHTLY_COPY_ACTION))
		.orderBy(desc(auditLog.createdAt))
		.limit(NIGHTLY_COPY_DAYS + 1);
	const newest = runs[0];
	const time = now.getTime();

	// Only a file with the run's own id counts, so a copy made by hand, by GitHub
	// or from another database never stands in for a nightly one. The file decides:
	// a run with no result, or a failed one, still counts when its file is there,
	// because R2 can finish an upload and lose the answer.
	let copyRun: Run | undefined;
	let lastCopy: NightlyCopyStatus["lastCopy"] = null;
	for (const run of runs) {
		if (!run.key) continue;
		const file = await bucket.head(run.key);
		if (!file || file.size === 0 || file.customMetadata?.run !== run.id) continue;
		copyRun = run;
		lastCopy = { at: file.uploaded.toISOString(), bytes: file.size, key: run.key };
		break;
	}

	const due = lastSlot(time - GRACE_MS);
	const next = lastSlot(time);
	next.setUTCDate(next.getUTCDate() + 1);

	const base = {
		lastCopy,
		lastRunAt: newest?.startedAt.toISOString() ?? null,
		missedAt: null,
		nextRunAt: next.toISOString(),
	};

	const running =
		newest &&
		newest !== copyRun &&
		newest.details === null &&
		time - newest.startedAt.getTime() <= RUN_LIMIT_MS;
	if (running) return { ...base, state: "running" };

	// Once a run is on record, only the runs count, whatever was deployed since.
	if (!newest && (await startOf(db, now, deployedAt)) > due.getTime()) {
		return { ...base, state: "waiting" };
	}
	if (!newest || newest.startedAt < due) {
		return { ...base, state: "missed", missedAt: due.toISOString() };
	}

	// Cloudflare can start a job twice. Both runs write the same file, so either
	// one's copy is that night's copy.
	if (copyRun && copyRun.key === newest.key) return { ...base, state: "ok" };
	const result = resultOf(newest);
	if (result?.ok) return { ...base, state: "gone" };
	return { ...base, state: result?.reason === TOO_LARGE ? "too-large" : "failed" };
}
