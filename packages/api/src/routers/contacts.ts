import { db } from "@linkden/db";
import { contactSubmission } from "@linkden/db/schema/index";
import { and, count, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, router } from "../index";
import { logAudit } from "../utils/audit";
import { readContactQuota } from "../utils/contact-quota";

const filterSchema = z.object({
	isRead: z.boolean().optional(),
	blockId: z.string().max(100).optional(),
});

/** Where clause shared by `list`, `count` and `markAllRead`, so "n of total" always agrees. */
function filterWhere(filter: z.infer<typeof filterSchema> | undefined) {
	const conditions = [];
	if (filter?.isRead !== undefined) {
		conditions.push(eq(contactSubmission.isRead, filter.isRead));
	}
	if (filter?.blockId !== undefined) {
		conditions.push(eq(contactSubmission.blockId, filter.blockId));
	}
	return conditions.length > 0 ? and(...conditions) : undefined;
}

/** The messages after `last` in list order: older, or as old with a smaller id. */
function afterMessage(last: { createdAt: string; id: string }) {
	const createdAt = new Date(last.createdAt);
	return or(
		lt(contactSubmission.createdAt, createdAt),
		and(eq(contactSubmission.createdAt, createdAt), lt(contactSubmission.id, last.id)),
	);
}

export const formsRouter = router({
	// Newest first. Page with `before`, the last message loaded: an `offset` skips
	// a row when one above it leaves the filter, such as Unread. Pair with `count`
	// (same filters) for the total.
	list: protectedProcedure
		.input(
			filterSchema
				.extend({
					limit: z.number().int().min(1).max(100).default(50),
					offset: z.number().int().min(0).default(0),
					/** That message need not exist or match the filters any more. */
					before: z
						.object({
							createdAt: z.iso.datetime({ offset: true }),
							id: z.string().max(100),
						})
						.optional(),
				})
				.optional(),
		)
		.query(async ({ input }) => {
			return db
				.select()
				.from(contactSubmission)
				.where(and(filterWhere(input), input?.before && afterMessage(input.before)))
				.orderBy(desc(contactSubmission.createdAt), desc(contactSubmission.id))
				.limit(input?.limit ?? 50)
				.offset(input?.offset ?? 0);
		}),

	/** One message, or null when it is gone. For a link to a message outside the loaded rows. */
	get: protectedProcedure.input(z.object({ id: z.string().max(100) })).query(async ({ input }) => {
		const [message] = await db
			.select()
			.from(contactSubmission)
			.where(eq(contactSubmission.id, input.id));
		return message ?? null;
	}),

	/** Whether the form has used up today's messages (a UTC day), and when it opens again. */
	quota: protectedProcedure.query(() => readContactQuota()),

	/** Total submissions matching the same filters `list` takes. */
	count: protectedProcedure.input(filterSchema.optional()).query(async ({ input }) => {
		const [result] = await db
			.select({ total: count() })
			.from(contactSubmission)
			.where(filterWhere(input));
		return { total: result?.total ?? 0 };
	}),

	markRead: protectedProcedure
		.input(z.object({ id: z.string().max(100) }))
		.mutation(async ({ input }) => {
			await db
				.update(contactSubmission)
				.set({ isRead: true, updatedAt: new Date() })
				.where(eq(contactSubmission.id, input.id));
			return { success: true };
		}),

	markUnread: protectedProcedure
		.input(z.object({ id: z.string().max(100) }))
		.mutation(async ({ input }) => {
			await db
				.update(contactSubmission)
				.set({ isRead: false, updatedAt: new Date() })
				.where(eq(contactSubmission.id, input.id));
			return { success: true };
		}),

	delete: protectedProcedure
		.input(z.object({ id: z.string().max(100) }))
		.mutation(async ({ input }) => {
			const [removed] = await db
				.delete(contactSubmission)
				.where(eq(contactSubmission.id, input.id))
				.returning({ id: contactSubmission.id });
			if (removed) await logAudit("contact.delete", "contact", input.id);
			return { success: true };
		}),

	/** Set the read state of a selection. Unknown ids are ignored. */
	setRead: protectedProcedure
		.input(z.object({ ids: z.array(z.string().max(100)).min(1).max(100), isRead: z.boolean() }))
		.mutation(async ({ input }) => {
			await db
				.update(contactSubmission)
				.set({ isRead: input.isRead, updatedAt: new Date() })
				// One JSON parameter: 100 ids plus the new values would pass D1's 100-parameter cap.
				.where(
					sql`${contactSubmission.id} in (select value from json_each(${JSON.stringify(input.ids)}))`,
				);
			return { success: true };
		}),

	/** Mark every unread message as read, or only those sent through one form (`blockId`). */
	markAllRead: protectedProcedure
		.input(filterSchema.pick({ blockId: true }).optional())
		.mutation(async ({ input }) => {
			await db
				.update(contactSubmission)
				.set({ isRead: true, updatedAt: new Date() })
				.where(filterWhere({ isRead: false, blockId: input?.blockId }));
			return { success: true };
		}),

	deleteMultiple: protectedProcedure
		.input(z.object({ ids: z.array(z.string().max(100)).min(1).max(100) }))
		.mutation(async ({ input }) => {
			// 100 ids fill D1's 100-parameter cap. To bind anything more, use json_each as setRead does.
			const removed = await db
				.delete(contactSubmission)
				.where(inArray(contactSubmission.id, input.ids))
				.returning({ id: contactSubmission.id });
			if (removed.length > 0)
				await logAudit("contact.deleteMultiple", "contact", undefined, { count: removed.length });
			return { success: true };
		}),

	// Polled by the admin shell: an aggregate served by the isRead index, never
	// the rows themselves.
	unreadCount: protectedProcedure.query(async () => {
		const [result] = await db
			.select({ count: count() })
			.from(contactSubmission)
			.where(eq(contactSubmission.isRead, false));
		return { count: result?.count ?? 0 };
	}),
});
