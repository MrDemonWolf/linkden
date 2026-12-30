import { db } from "@linkden/db";
import { block } from "@linkden/db/schema/index";
import { MAX_BLOCKS } from "@linkden/validators/blocks";
import { TRPCError } from "@trpc/server";
import { sql } from "drizzle-orm";

/**
 * Last statement of a batch that adds blocks. The checks before the batch can
 * race with another write; this one counts inside it. Over MAX_BLOCKS it runs
 * json('over'), a SQLite runtime error, so the whole batch rolls back.
 */
export function blockCapGuard() {
	return db
		.select({
			ok: sql`json(case when (select count(*) from ${block}) > ${MAX_BLOCKS} then 'over' else 'null' end)`,
		})
		.from(block)
		.limit(1);
}

function isMalformedJson(error: unknown): boolean {
	return (
		error instanceof Error &&
		(error.message.includes("malformed JSON") || isMalformedJson(error.cause))
	);
}

/** Turn a tripped blockCapGuard into the page-limit message; rethrow anything else. */
export function mapBlockCapError(error: unknown): never {
	if (isMalformedJson(error)) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: `Page is limited to ${MAX_BLOCKS} blocks. Delete some, then try again.`,
		});
	}
	throw error;
}
