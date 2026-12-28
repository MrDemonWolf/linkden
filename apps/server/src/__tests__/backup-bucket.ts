// Test helper: the multipart half of R2, keeping the bytes. An object exists
// only once its upload completes, as on R2.
import { DatabaseSync } from "node:sqlite";
import { vi } from "vitest";

export interface StoredCopy {
	parts: Uint8Array[];
	options?: R2MultipartOptions;
}

export function fakeBackupBucket(opts: { uploadFails?: Error } = {}) {
	const objects = new Map<string, StoredCopy>();
	const abort = vi.fn(async () => {});
	const createMultipartUpload = vi.fn(async (key: string, options?: R2MultipartOptions) => {
		const parts: Uint8Array[] = [];
		return {
			uploadPart: async (partNumber: number, value: Uint8Array) => {
				if (opts.uploadFails) throw opts.uploadFails;
				parts[partNumber - 1] = value.slice();
				return { partNumber, etag: `etag-${partNumber}` };
			},
			complete: async (uploaded: R2UploadedPart[]) => {
				const stored = uploaded.map((part) => parts[part.partNumber - 1] ?? new Uint8Array());
				objects.set(key, { parts: stored, options });
				return { key, size: stored.reduce((sum, part) => sum + part.length, 0) };
			},
			abort,
		};
	});
	return {
		bucket: { createMultipartUpload } as unknown as R2Bucket,
		objects,
		createMultipartUpload,
		abort,
	};
}

export const copyText = (copy: StoredCopy | undefined) =>
	Buffer.concat(copy?.parts ?? []).toString("utf8");

/** Loads a copy into an empty database, with foreign keys on. */
export function restoreCopy(copy: StoredCopy | undefined): DatabaseSync {
	const restored = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
	restored.exec(copyText(copy));
	return restored;
}
