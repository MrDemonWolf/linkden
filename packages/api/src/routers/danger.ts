import { auth } from "@linkden/auth";
import { db } from "@linkden/db";
import * as schema from "@linkden/db/schema/index";
import {
	block,
	contactSubmission,
	linkClick,
	pageView,
	publicationRevision,
	publicationState,
	user,
} from "@linkden/db/schema/index";
import { TRPCError } from "@trpc/server";
import { and, eq, is, lt, ne, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { protectedProcedure, router } from "../index";
import { logAudit } from "../utils/audit";

// ─── Danger Zone Router ────────────────────────────────────────────────────
// Destructive operations triggered from Settings → Data. Both procedures are
// protected — only the signed-in admin can invoke them.
//
// deleteAllContent: removes all blocks + analytics + form submissions, and the
//   saved copies of the published page except the live one, one being published
//   and one being recovered. Keeps the user account, settings, and social
//   networks intact.
// resetEverything: full wipe of EVERY table in the schema (content, settings,
//   social, audit_log, then auth). Client must signOut() and redirect to
//   /admin/setup; the wizard re-renders when no users exist. It takes the current
//   password, because it opens setup to whoever is at the computer.

/**
 * Every table the schema declares, derived rather than hand-listed so a table
 * added later (e.g. Better Auth's twoFactor) can't silently survive a factory
 * reset and leak into the next admin's install. `user` goes last: the other
 * auth tables reference it.
 */
function allTables(): SQLiteTable[] {
	const tables = (Object.values(schema) as unknown[]).filter((t): t is SQLiteTable =>
		is(t, SQLiteTable),
	);
	const userTable: SQLiteTable = user;
	return [...tables.filter((t) => t !== userTable), userTable];
}

/** Condition for every write below: the account that sent the request still exists. */
function ownerExists(ownerId: string) {
	return sql`EXISTS (SELECT 1 FROM ${user} WHERE ${user.id} = ${ownerId})`;
}

/**
 * Runs the writes in one atomic batch and refuses the request when the account is gone.
 * A request that was signed in before a reset can arrive here after the next setup. Its writes
 * carry `ownerExists`, so they match nothing on the new site.
 */
async function runForOwner(ownerId: string, writes: BatchItem<"sqlite">[]) {
	const [owner] = await db.batch([
		db.select({ id: user.id }).from(user).where(eq(user.id, ownerId)),
		...writes,
	]);
	if (owner.length === 0)
		throw new TRPCError({ code: "UNAUTHORIZED", message: "Authentication required" });
}

/** Refuses the request unless the password is the signed-in account's current one. */
async function requireCurrentPassword(password: string, headers: Headers) {
	try {
		await auth.api.verifyPassword({ body: { password }, headers });
	} catch (error) {
		const code = (error as { body?: { code?: string } } | null)?.body?.code;
		// Not UNAUTHORIZED: the browser would read that as signed out.
		if (code === "INVALID_PASSWORD")
			throw new TRPCError({ code: "BAD_REQUEST", message: "That isn't your current password." });
		if (code === "UNAUTHORIZED")
			throw new TRPCError({ code: "UNAUTHORIZED", message: "Authentication required" });
		throw error;
	}
}

export const dangerRouter = router({
	deleteAllContent: protectedProcedure.mutation(async ({ ctx }) => {
		const ownerId = ctx.session.user.id;
		const whileOwner = ownerExists(ownerId);
		// Optional publication migrations may not be installed on an older site.
		const publicationColumns = await db.all<{ name: string }>(
			sql`PRAGMA table_info(publication_state)`,
		);
		const publicationCleanup = publicationColumns.some(
			(column) => column.name === "approval_revision",
		)
			? [
					db
						.update(publicationState)
						.set({
							approvalRevision: null,
							currentRevision: null,
							generation: sql`${publicationState.generation} + 1`,
							nextVisibilityBoundary: null,
							lastScheduleAttemptAt: null,
							scheduleFailureCode: null,
							// A runner may already be activating remotely; preserve that uncertainty.
							recoveryRequired: sql`CASE WHEN EXISTS (SELECT 1 FROM publication_revision WHERE revision = ${publicationState.currentRevision} AND status = 'publishing') THEN 1 ELSE ${publicationState.recoveryRequired} END`,
							recoveryRevision: sql`CASE WHEN EXISTS (SELECT 1 FROM publication_revision WHERE revision = ${publicationState.currentRevision} AND status = 'publishing') THEN ${publicationState.currentRevision} ELSE ${publicationState.recoveryRevision} END`,
						})
						.where(whileOwner),
					// Runs after the update above, so only the live copy and one being recovered are still named.
					// A workflow run ends after 20 minutes, so a "publishing" row older than a day has no runner left.
					// NOT EXISTS, not NOT IN: these columns are nullable, and NOT IN with a NULL matches nothing.
					db
						.delete(publicationRevision)
						.where(
							and(
								whileOwner,
								or(
									ne(publicationRevision.status, "publishing"),
									lt(publicationRevision.startedAt, new Date(Date.now() - 86_400_000)),
								),
								sql`NOT EXISTS (SELECT 1 FROM ${publicationState} WHERE ${publicationRevision.revision} IN (${publicationState.currentRevision}, ${publicationState.lastGoodRevision}, ${publicationState.approvalRevision}, ${publicationState.recoveryRevision}))`,
							),
						),
				]
			: [];
		await runForOwner(ownerId, [
			...publicationCleanup,
			db.delete(block).where(whileOwner),
			db.delete(pageView).where(whileOwner),
			db.delete(linkClick).where(whileOwner),
			db.delete(contactSubmission).where(whileOwner),
		]);
		// After the batch, so a refused or failed request leaves no entry.
		await logAudit("danger.deleteAllContent");
		return { ok: true };
	}),

	resetEverything: protectedProcedure
		// 128 is Better Auth's own longest password.
		.input(z.object({ password: z.string().min(1).max(128) }))
		.mutation(async ({ ctx, input }) => {
			await requireCurrentPassword(input.password, ctx.headers);
			const ownerId = ctx.session.user.id;
			const whileOwner = ownerExists(ownerId);
			// One atomic batch: a partial wipe would leave a half-reset install.
			// No audit entry: the log is wiped too, and a refused request must not write one.
			await runForOwner(
				ownerId,
				allTables().map((t) => db.delete(t).where(whileOwner)),
			);
			return { ok: true };
		}),
});
