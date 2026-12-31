import { and, count, eq, gt, like, notLike } from "drizzle-orm";
import { verification } from "./schema/auth";
import type { AnySqliteDb } from "./settings-read";

/**
 * How many emailed links of one kind still work. A password reset row holds the user's ID as its
 * value and a hashed identifier; the two-factor rows hold the same value, so they are left out by
 * name. Lives here because `packages/auth` has no drizzle-orm of its own.
 */
export async function countLiveLinks(
	db: AnySqliteDb,
	kind: "magic-link" | { resetFor: string },
): Promise<number> {
	const [row] = await db
		.select({ live: count() })
		.from(verification)
		.where(
			and(
				gt(verification.expiresAt, new Date()),
				...(kind === "magic-link"
					? [like(verification.value, '{"type":"magic-link"%')]
					: [
							eq(verification.value, kind.resetFor),
							notLike(verification.identifier, "2fa-%"),
							notLike(verification.identifier, "trust-device-%"),
						]),
			),
		);
	return row?.live ?? 0;
}

/** Takes back a link whose email could not be sent, by its stored identifier. */
export async function deleteLink(db: AnySqliteDb, identifier: string): Promise<void> {
	await db.delete(verification).where(eq(verification.identifier, identifier));
}
