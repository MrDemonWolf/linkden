import {
	MAX_UPLOAD_BYTES,
	UPLOAD_PURPOSES,
	type UploadPurpose,
	uploadPurposeEnum,
} from "@linkden/validators";

export type { UploadPurpose };
export { UPLOAD_PURPOSES, uploadPurposeEnum };

export const VALID_UPLOAD_PURPOSES = UPLOAD_PURPOSES;

export const MAX_FILE_SIZE = MAX_UPLOAD_BYTES; // 5MB, shared with the admin upload field
// Reject the request before buffering the body if Content-Length already exceeds
// the file limit plus a small allowance for multipart framing.
export const MAX_UPLOAD_BODY_SIZE = MAX_FILE_SIZE + 16 * 1024;

/** The types a file may claim for its extension. The first is the one stored and served. */
const EXT_TO_MIME = new Map<string, [string, ...string[]]>([
	["jpg", ["image/jpeg"]],
	["jpeg", ["image/jpeg"]],
	["png", ["image/png"]],
	["gif", ["image/gif"]],
	["webp", ["image/webp"]],
	["ico", ["image/x-icon", "image/vnd.microsoft.icon"]],
]);

export const ALLOWED_EXTENSIONS = new Set(EXT_TO_MIME.keys());

export const ALLOWED_MIME_TYPES = new Set([...EXT_TO_MIME.values()].flat());

/** The name, the claimed type and the bytes must all say the same image type. */
export const TYPE_MISMATCH =
	"This file isn't the image type its name says. Save it again as PNG or JPG.";

export function validateUploadContentLength(raw: string | null | undefined) {
	if (!raw) {
		return { ok: false as const, status: 411 as const, error: "Content-Length is required." };
	}
	if (!/^[1-9]\d*$/.test(raw)) {
		return { ok: false as const, status: 400 as const, error: "Invalid Content-Length." };
	}
	const length = Number(raw);
	if (!Number.isSafeInteger(length)) {
		return { ok: false as const, status: 400 as const, error: "Invalid Content-Length." };
	}
	if (length > MAX_UPLOAD_BODY_SIZE) {
		return {
			ok: false as const,
			status: 413 as const,
			error: "It's over 5 MB. Choose a smaller one.",
		};
	}
	return { ok: true as const, length };
}

export type UploadValidationError =
	{ ok: false; status: 400; error: string } | { ok: false; status: 413; error: string };

export type UploadValidationOk = {
	ok: true;
	ext: string;
	purpose: UploadPurpose;
	/** What to store as the object's type, instead of what the client claimed. */
	contentType: string;
};

export function validateUpload(args: {
	fileName: string;
	fileSize: number;
	mimeType: string;
	purpose: unknown;
}): UploadValidationOk | UploadValidationError {
	const { fileName, fileSize, mimeType, purpose } = args;

	if (fileSize > MAX_FILE_SIZE) {
		return { ok: false, status: 413, error: "It's over 5 MB. Choose a smaller one." };
	}

	const ext = (fileName.split(".").pop() || "").toLowerCase();
	const types = EXT_TO_MIME.get(ext);
	if (!types || !ALLOWED_MIME_TYPES.has(mimeType)) {
		return {
			ok: false,
			status: 400,
			error: `Choose one of these: ${[...ALLOWED_EXTENSIONS].join(", ")}.`,
		};
	}
	if (!types.includes(mimeType)) return { ok: false, status: 400, error: TYPE_MISMATCH };

	const purposeResult = uploadPurposeEnum.safeParse(purpose);
	if (!purposeResult.success) {
		return {
			ok: false,
			status: 400,
			error: `Invalid upload purpose. Allowed purposes: ${UPLOAD_PURPOSES.join(", ")}.`,
		};
	}

	// Apple Wallet shows no other type; the pass would silently leave it out.
	if (purposeResult.data.startsWith("wallet_") && ext !== "png") {
		return { ok: false, status: 400, error: "Wallet images must be PNG." };
	}

	return { ok: true, ext, purpose: purposeResult.data, contentType: types[0] };
}

export function buildR2Key(purpose: UploadPurpose, ext: string, uuid: string): string {
	return `${purpose}/${uuid}.${ext}`;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Every key this app has written is `<purpose>/<id>.<ext>`: a random UUID today,
// a millisecond timestamp in early releases. Anything else cannot exist in the
// bucket, so GET /api/images 404s it without spending an R2 read.
const SERVABLE_KEY = new RegExp(
	`^[a-z_]+/[a-z0-9-]+\\.(?:${[...ALLOWED_EXTENSIONS].join("|")})$`,
	"i",
);

export function isServableImageKey(key: string): boolean {
	return SERVABLE_KEY.test(key);
}

export function replacementKeyForPurpose(replaces: unknown, purpose: UploadPurpose): string | null {
	if (typeof replaces !== "string") return null;
	let url: URL;
	try {
		url = new URL(replaces, "https://linkden.invalid");
	} catch {
		return null;
	}
	if (url.search || url.hash) return null;

	const prefix = `/api/images/${purpose}/`;
	if (!url.pathname.startsWith(prefix)) return null;
	const filename = url.pathname.slice(prefix.length);
	const dot = filename.lastIndexOf(".");
	if (dot < 1 || filename.includes("/")) return null;
	const uuid = filename.slice(0, dot);
	const ext = filename.slice(dot + 1).toLowerCase();
	return UUID_V4.test(uuid) && ALLOWED_EXTENSIONS.has(ext) ? `${purpose}/${filename}` : null;
}

// Maps each allowed extension to the canonical signature its bytes must match.
const EXT_TO_SIGNATURE: Record<string, string> = {
	jpg: "jpg",
	jpeg: "jpg",
	png: "png",
	gif: "gif",
	webp: "webp",
	ico: "ico",
};

/**
 * Identify an image by its magic bytes (not by client-supplied name/MIME).
 * Returns a canonical type token or null if the header matches no known image.
 */
export function sniffImageSignature(bytes: Uint8Array): string | null {
	const b = bytes;
	if (
		b.length >= 8 &&
		b[0] === 0x89 &&
		b[1] === 0x50 &&
		b[2] === 0x4e &&
		b[3] === 0x47 &&
		b[4] === 0x0d &&
		b[5] === 0x0a &&
		b[6] === 0x1a &&
		b[7] === 0x0a
	)
		return "png";
	if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
	if (
		b.length >= 6 &&
		b[0] === 0x47 &&
		b[1] === 0x49 &&
		b[2] === 0x46 &&
		b[3] === 0x38 &&
		(b[4] === 0x37 || b[4] === 0x39) &&
		b[5] === 0x61
	)
		return "gif";
	if (
		b.length >= 12 &&
		b[0] === 0x52 &&
		b[1] === 0x49 &&
		b[2] === 0x46 &&
		b[3] === 0x46 &&
		b[8] === 0x57 &&
		b[9] === 0x45 &&
		b[10] === 0x42 &&
		b[11] === 0x50
	)
		return "webp";
	if (b.length >= 4 && b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00)
		return "ico";
	return null;
}

/** True when the file's magic bytes match the type claimed by its extension. */
export function signatureMatchesExt(ext: string, bytes: Uint8Array): boolean {
	const want = EXT_TO_SIGNATURE[ext];
	return !!want && sniffImageSignature(bytes) === want;
}
