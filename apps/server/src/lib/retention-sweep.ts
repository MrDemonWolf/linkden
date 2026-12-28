import { extractImageKeys } from "@linkden/api/utils/image-keys";
import { db } from "@linkden/db";
import { retentionDeletes } from "@linkden/db/retention";
import { block, siteSettings, user } from "@linkden/db/schema/index";
import { sql } from "drizzle-orm";
import { logError } from "./log";
import { runNightlyCopy } from "./nightly-copy";
import { ALLOWED_EXTENSIONS, UPLOAD_PURPOSES } from "./upload-validation";

// Grace period before an unreferenced R2 object is considered an orphan — avoids
// deleting an image that was just uploaded but not yet saved to a setting/block.
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

// Keys LinkDen itself wrote: `<purpose>/<uuid>.<ext>`, or a millisecond timestamp
// in early releases, which also used the purpose "misc" and kept the extension's
// case as typed (".PNG"). The bucket may be an existing one holding unrelated
// files, so the sweep never deletes other keys.
const APP_IMAGE_KEY = new RegExp(
	`^(?:${[...UPLOAD_PURPOSES, "misc"].join("|")})/(?:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|\\d{13})\\.(?:${[...ALLOWED_EXTENSIONS].join("|")})$`,
);

export function isAppImageKey(key: string): boolean {
	return APP_IMAGE_KEY.test(key.replace(/\.[^.]+$/, (ext) => ext.toLowerCase()));
}

/**
 * Collect every R2 image key still referenced by a setting value, a block, the
 * active approval or the account picture (the page's fallback avatar).
 */
export async function collectReferencedKeys(): Promise<Set<string>> {
	const settings = await db.select({ value: siteSettings.value }).from(siteSettings);
	const blocks = await db
		.select({
			url: block.url,
			icon: block.icon,
			socialIcons: block.socialIcons,
			config: block.config,
		})
		.from(block);
	const users = await db.select({ image: user.image }).from(user);
	const texts: string[] = [];
	for (const u of users) if (u.image) texts.push(u.image);
	for (const s of settings) texts.push(s.value);
	for (const b of blocks) {
		if (b.url) texts.push(b.url);
		if (b.icon) texts.push(b.icon);
		if (b.socialIcons) texts.push(b.socialIcons);
		if (b.config) texts.push(b.config);
	}
	try {
		// A future approved upload may no longer be referenced by mutable drafts.
		// Read one active private approval; never enumerate publication history.
		const approvals = await db.all<{ approvedSourceJson: string | null }>(sql`
			SELECT r.approved_source_json AS approvedSourceJson FROM publication_state s
			INNER JOIN publication_revision r ON r.revision = s.approval_revision
			WHERE s.id = 'site' LIMIT 1`);
		for (const row of approvals) if (row.approvedSourceJson) texts.push(row.approvedSourceJson);
	} catch (error) {
		let cause: unknown = error;
		let optionalSchemaMissing = false;
		for (let depth = 0; depth < 4 && cause instanceof Error; depth++) {
			if (
				/no such (?:table|column):[^\n]*(?:publication_(?:state|revision)|approved_source_json|approval_revision)/i.test(
					cause.message,
				)
			)
				optionalSchemaMissing = true;
			cause = cause.cause;
		}
		// Existing installations without optional publication migrations keep working.
		// Every other storage failure aborts cleanup before any R2 object is deleted.
		if (!optionalSchemaMissing) throw error;
	}
	return extractImageKeys(texts);
}

export interface SweepResult {
	deleted: number;
	failed: number;
}

/**
 * Delete LinkDen-written R2 images no longer referenced anywhere and older than the grace
 * window. Deletes go out one batch per listed page (R2 takes up to 1000 keys
 * per call) and only count once R2 confirms them.
 */
export async function sweepOrphanImages(bucket: R2Bucket, now: number): Promise<SweepResult> {
	const referenced = await collectReferencedKeys();
	const result: SweepResult = { deleted: 0, failed: 0 };
	let cursor: string | undefined;
	do {
		const listed = await bucket.list({ cursor });
		const orphans = listed.objects
			.filter(
				(obj) =>
					isAppImageKey(obj.key) &&
					!referenced.has(obj.key) &&
					now - obj.uploaded.getTime() >= ORPHAN_GRACE_MS,
			)
			.map((obj) => obj.key);
		if (orphans.length > 0) {
			try {
				await bucket.delete(orphans);
				result.deleted += orphans.length;
			} catch (e) {
				result.failed += orphans.length;
				logError({ path: "scheduled", step: "orphan-sweep", keys: orphans.length }, e);
			}
		}
		cursor = listed.truncated ? listed.cursor : undefined;
	} while (cursor);
	return result;
}

/**
 * Scheduled maintenance: prune expired analytics / sessions / contacts / audit
 * logs, sweep orphaned R2 images, then make the nightly copy of the database
 * when there is a bucket for it. Each step runs even if another fails and logs
 * its own structured error line; if anything failed the promise
 * rejects with an AggregateError so the cron invocation is reported as an
 * exception instead of a silent success.
 */
export async function runScheduledMaintenance(
	bucket: R2Bucket | undefined,
	now: Date = new Date(),
	backups?: R2Bucket,
): Promise<void> {
	const errors: unknown[] = [];
	try {
		await db.batch(retentionDeletes(db, now) as unknown as Parameters<typeof db.batch>[0]);
	} catch (e) {
		logError({ path: "scheduled", step: "prune" }, e);
		errors.push(e);
	}
	if (bucket) {
		try {
			const { deleted, failed } = await sweepOrphanImages(bucket, now.getTime());
			if (deleted > 0) {
				console.log(
					JSON.stringify({ level: "info", path: "scheduled", step: "orphan-sweep", deleted }),
				);
			}
			if (failed > 0) errors.push(new Error(`${failed} orphan image delete(s) failed`));
		} catch (e) {
			logError({ path: "scheduled", step: "orphan-sweep" }, e);
			errors.push(e);
		}
	}
	// Last, so the copy holds the pruned data. It runs even if a step above failed.
	if (backups) {
		try {
			const result = await runNightlyCopy(backups, now);
			console.log(
				JSON.stringify({ level: "info", path: "scheduled", step: "nightly-copy", result }),
			);
		} catch (e) {
			logError({ path: "scheduled", step: "nightly-copy" }, e);
			errors.push(e);
		}
	}
	if (errors.length > 0) throw new AggregateError(errors, "Scheduled maintenance failed");
}
