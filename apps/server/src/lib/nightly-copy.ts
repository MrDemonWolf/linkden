import { NIGHTLY_COPY_ACTION, nightlyCopyKey, TOO_LARGE } from "@linkden/api/utils/nightly-copy";
import { db } from "@linkden/db";
import { DatabaseTooLargeError, type DumpReader, dumpDatabase } from "@linkden/db/database-dump";
import { auditLog, user } from "@linkden/db/schema/index";
import { eq, sql } from "drizzle-orm";
import { logError } from "./log";

// R2 needs every part but the last to be the same size and at least 5 MiB.
const PART_BYTES = 5 * 1024 * 1024;

/** One D1 batch: a single transaction, so its results belong together. */
const read: DumpReader = async (queries) =>
	(await db.batch(
		queries.map((query) => db.all(sql.raw(query))) as unknown as Parameters<typeof db.batch>[0],
	)) as unknown as Awaited<ReturnType<DumpReader>>;

/**
 * Writes the dump into one R2 object, one part at a time. The object appears
 * only when the upload completes, so a failed or refused dump never shows up as
 * a file and never replaces an earlier copy. Parts that an interrupted upload
 * leaves are cleared after a day by the bucket's rule (packages/infra/alchemy.run.ts).
 * It carries the run's id, which is how the status knows whose file it is.
 * Returns its size.
 */
async function upload(bucket: R2Bucket, key: string, run: string): Promise<number> {
	const target = await bucket.createMultipartUpload(key, {
		httpMetadata: { contentType: "application/sql" },
		customMetadata: { run },
	});
	try {
		const encoder = new TextEncoder();
		const parts: R2UploadedPart[] = [];
		let buffer = new Uint8Array(PART_BYTES);
		let filled = 0;
		let hasAccount = false;
		const send = async () => {
			parts.push(await target.uploadPart(parts.length + 1, buffer.subarray(0, filled)));
			buffer = new Uint8Array(PART_BYTES);
			filled = 0;
		};
		for await (const statement of dumpDatabase(read)) {
			hasAccount ||= statement.startsWith('INSERT INTO "user" (');
			let bytes = encoder.encode(`${statement}\n`);
			while (bytes.length > 0) {
				const slice = bytes.subarray(0, PART_BYTES - filled);
				buffer.set(slice, filled);
				filled += slice.length;
				bytes = bytes.subarray(slice.length);
				if (filled === PART_BYTES) await send();
			}
		}
		if (!hasAccount) throw new Error("The copy has no account in it, so it was not saved");
		if (filled > 0) await send();
		return (await target.complete(parts)).size;
	} catch (error) {
		await target.abort().catch(() => {});
		throw error;
	}
}

/**
 * Makes tonight's copy of the database in the private backup bucket. One
 * audit_log row per run says it started and how it ended; Settings, Data reads
 * that row and the file. A site without an account has nothing to keep, so it
 * is skipped. Rejects when the copy could not be made.
 */
export async function runNightlyCopy(bucket: R2Bucket, now: Date): Promise<"saved" | "skipped"> {
	const [account] = await db.select({ id: user.id }).from(user).limit(1);
	if (!account) return "skipped";

	const id = crypto.randomUUID();
	const key = nightlyCopyKey(now);
	await db.insert(auditLog).values({
		id,
		action: NIGHTLY_COPY_ACTION,
		resourceType: "backup",
		resourceId: key,
		createdAt: now,
	});
	// The file decides success; a lost result row must not turn it into a failure.
	const record = (result: { ok: boolean; bytes?: number; reason?: string }) =>
		db
			.update(auditLog)
			.set({ details: JSON.stringify(result) })
			.where(eq(auditLog.id, id))
			.catch((error) => logError({ path: "scheduled", step: "nightly-copy-record" }, error));
	try {
		const bytes = await upload(bucket, key, id);
		await record({ ok: true, bytes });
		return "saved";
	} catch (error) {
		await record({
			ok: false,
			...(error instanceof DatabaseTooLargeError && { reason: TOO_LARGE }),
		});
		throw error;
	}
}
