const IMAGE_KEY_RE = /\/api\/images\/([A-Za-z0-9._/-]+)/g;

/**
 * R2 object keys referenced by any `/api/images/<key>` URL in the texts. Backup
 * export and the server's orphan sweep share it, so they agree on what is in use.
 */
export function extractImageKeys(texts: Iterable<string | null>): Set<string> {
	const keys = new Set<string>();
	for (const text of texts) {
		if (!text) continue;
		for (const m of text.matchAll(IMAGE_KEY_RE)) if (m[1]) keys.add(m[1]);
	}
	return keys;
}
