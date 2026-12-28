import { db } from "@linkden/db";
import { contactQuota } from "@linkden/db/schema/index";
import { TRPCError } from "@trpc/server";
import { eq, sql } from "drizzle-orm";

export const CONTACT_DAILY_LIMIT = 100;

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

/** The next midnight UTC, when the daily count starts again. */
export function contactQuotaResetsAt(now: Date): Date {
	return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
}

/** Whether today's messages are used up. Read only. No row, or another day's row, means no. */
export async function readContactQuota(
	now = new Date(),
): Promise<{ limit: number; reached: boolean; resetsAt: string }> {
	const [quota] = await db.select().from(contactQuota).where(eq(contactQuota.id, "site"));
	return {
		limit: CONTACT_DAILY_LIMIT,
		reached: quota?.day === utcDay(now) && quota.reserved >= CONTACT_DAILY_LIMIT,
		resetsAt: contactQuotaResetsAt(now).toISOString(),
	};
}

/** Reserve before delivery; failures conservatively consume the reservation. */
export async function reserveContactDelivery(now = new Date()): Promise<void> {
	const day = utcDay(now);
	const [reserved] = await db
		.insert(contactQuota)
		.values({ id: "site", day, reserved: 1 })
		.onConflictDoUpdate({
			target: contactQuota.id,
			set: {
				day,
				reserved: sql`case when ${contactQuota.day} = ${day} then ${contactQuota.reserved} + 1 else 1 end`,
			},
			setWhere: sql`${contactQuota.day} < ${day} or (${contactQuota.day} = ${day} and ${contactQuota.reserved} < ${CONTACT_DAILY_LIMIT})`,
		})
		.returning({ reserved: contactQuota.reserved });
	if (!reserved)
		throw new TRPCError({
			code: "TOO_MANY_REQUESTS",
			// apps/web/src/lib/contact-form.ts looks for "daily contact limit".
			message: "The daily contact limit has been reached. Try again tomorrow.",
		});
}
