// No imports here: the public page loads this file in the browser, and zod must
// not come along with one pattern.

/**
 * An uploaded image as stored: the origin-relative path `POST /api/upload`
 * returns (`/api/images/<purpose>/<id>.<ext>`), so saved images survive a move
 * to another origin. Same shape the API serves (`SERVABLE_KEY` in
 * apps/server/src/lib/upload-validation.ts, which a test keeps in step).
 */
export const UPLOADED_IMAGE_PATH =
	/^\/api\/images\/[a-z_]+\/[a-z0-9-]+\.(?:jpg|jpeg|png|gif|webp|ico)$/i;
