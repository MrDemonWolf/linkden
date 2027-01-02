import { db } from "@linkden/db";
import { block } from "@linkden/db/schema/index";
import { missingPart } from "@linkden/validators/block-readiness";
import {
	createBlockSchema,
	MAX_BLOCKS,
	newAddressProblem,
	reorderBlocksSchema,
	UPDATE_BASE_FIELDS,
	type UpdateBlockBase,
	updateBlockSchema,
} from "@linkden/validators/blocks";
import { WEB_ADDRESS_TEXT } from "@linkden/validators/primitives";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, router } from "../index";
import { logAudit } from "../utils/audit";
import { blockCapGuard, mapBlockCapError } from "../utils/block-cap";
import { stripHtml } from "../utils/sanitize";

// ─── Block Router ──────────────────────────────────────────────────────────
// Blocks are the core content units on the public page. Each block has a type
// that determines its rendering and config schema — both come from
// @linkden/validators/blocks, shared with the admin builder so client and
// server validate identically. Blocks follow a draft/published flow: a new
// block starts as "draft" and publishAll promotes the finished drafts. Editing
// an ALREADY-PUBLISHED block must NOT demote it back to draft — that would
// silently pull a live block off the public page (public.getPage filters on
// status="published") until the next Publish.
//
// URLs are rejected by the shared httpUrlSchema (no silent blanking); titles
// still go through stripHtml as a last line of defence against stored XSS.
//
// Positions are assigned here, not trusted from the client: a new block always
// appends after the current maximum, and Undo re-inserts at its old slot by
// shifting the blocks at or after it — so two blocks never share a position.

/** The place after the last block, read inside the statement that writes it. */
export const nextPosition = sql`(select coalesce(max(${block.position}), -1) + 1 from ${block})`;

/** What missingPart reads. */
const READINESS_COLUMNS = {
	id: block.id,
	type: block.type,
	title: block.title,
	url: block.url,
	embedType: block.embedType,
	embedUrl: block.embedUrl,
	config: block.config,
};

/**
 * The same values as one text. SQLite builds it for the check and again in the
 * write, so a draft that changed in between no longer matches.
 */
const CHECKED = sql<string>`json_array(${sql.join(Object.values(READINESS_COLUMNS), sql`, `)})`;

/** Characters per bound parameter. D1 takes 2 MB, and a character can be 3 bytes. */
const MAX_PARAMETER_LENGTH = 500_000;

/** The texts as JSON arrays of at most that length. Nearly always one. */
function jsonParameters(texts: string[]): string[] {
	const lists: string[][] = [];
	let room = 0;
	for (const text of texts) {
		const size = JSON.stringify(text).length + 1;
		if (size > room) {
			lists.push([]);
			room = MAX_PARAMETER_LENGTH;
		}
		lists.at(-1)?.push(text);
		room -= size;
	}
	return lists.map((list) => JSON.stringify(list));
}

const blockGone = () =>
	new TRPCError({ code: "NOT_FOUND", message: "This block no longer exists." });

/** The row by id, and with `base` only while each of those columns still holds its old value. */
function unchangedBlock(id: string, base: UpdateBlockBase | undefined) {
	const old = UPDATE_BASE_FIELDS.flatMap((field) => {
		const value = base?.[field];
		if (value === undefined) return [];
		// `is`, so that null matches null.
		return [
			value === null
				? sql`${block[field]} is null`
				: sql`${block[field]} is ${sql.param(value, block[field])}`,
		];
	});
	return and(eq(block.id, id), ...old);
}

/** Why no row matched `unchangedBlock`: the block is gone, or it holds newer values. */
async function refuseUpdate(id: string): Promise<never> {
	const [row] = await db.select({ id: block.id }).from(block).where(eq(block.id, id));
	if (!row) throw blockGone();
	throw new TRPCError({ code: "CONFLICT", message: "This block changed since you opened it." });
}

/** Refuses an address that breaks the one rule for a block's address, unless `base` holds it. */
function checkNewAddresses(...[input, base]: Parameters<typeof newAddressProblem>) {
	const problem = newAddressProblem(input, base);
	if (problem) throw new TRPCError({ code: "BAD_REQUEST", message: WEB_ADDRESS_TEXT[problem] });
}

export const blocksRouter = router({
	list: protectedProcedure.query(async () => {
		return db
			.select()
			.from(block)
			.orderBy(asc(block.position), asc(block.createdAt), asc(block.id));
	}),

	create: protectedProcedure.input(createBlockSchema).mutation(async ({ input }) => {
		// An explicit status only comes from Undo-after-delete; it restores the
		// block where it was. A new block defaults to draft and appends.
		const isRestore = input.status !== undefined;
		// Undo and Duplicate carry an address that was saved before.
		if (!isRestore) checkNewAddresses(input);
		// reorder accepts at most MAX_BLOCKS rows, so a page can never grow past it.
		const [existing] = await db.select({ count: sql<number>`count(*)` }).from(block);
		if ((existing?.count ?? 0) >= MAX_BLOCKS) {
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: `Page is limited to ${MAX_BLOCKS} blocks. Delete some, then try again.`,
			});
		}
		const values = {
			...input,
			title: input.title === undefined ? undefined : stripHtml(input.title),
			isEnabled: input.isEnabled ?? true,
			status: input.status ?? "draft",
			scheduledStart: input.scheduledStart ?? null,
			scheduledEnd: input.scheduledEnd ?? null,
			config: input.config ?? null,
		};

		if (!isRestore) {
			const [inserted] = await db
				.batch([
					db
						.insert(block)
						.values({
							...values,
							position: nextPosition,
						})
						.returning(),
					blockCapGuard(),
				])
				.catch(mapBlockCapError);
			return inserted[0];
		}

		// One batch: make room at the old slot, then re-insert there.
		const [, inserted] = await db
			.batch([
				db
					.update(block)
					.set({ position: sql`${block.position} + 1` })
					.where(gte(block.position, input.position)),
				db.insert(block).values(values).returning(),
				blockCapGuard(),
			])
			.catch(mapBlockCapError);
		return inserted[0];
	}),

	/**
	 * Change the sent fields. With `base` (their values when the editor opened the
	 * block) nothing is written if one of them has changed since: CONFLICT.
	 */
	update: protectedProcedure.input(updateBlockSchema).mutation(async ({ input }) => {
		const { id, base, ...data } = input;
		checkNewAddresses(data, base);
		// The stored halves the merged check below relies on. The write needs them unchanged.
		let checked: UpdateBlockBase = {};
		// The schema can only check what the (partial) update carries. When the
		// type, config, embed or schedule fields change, validate the row as it
		// will be after the update: stored values merged with the new ones.
		const changesConfig = data.type !== undefined || data.config !== undefined;
		const changesEmbed = data.embedType !== undefined || data.embedUrl !== undefined;
		const changesSchedule = data.scheduledStart !== undefined || data.scheduledEnd !== undefined;
		if (changesConfig || changesEmbed || changesSchedule) {
			const [existing] = await db
				.select({
					type: block.type,
					config: block.config,
					embedType: block.embedType,
					embedUrl: block.embedUrl,
					scheduledStart: block.scheduledStart,
					scheduledEnd: block.scheduledEnd,
				})
				.from(block)
				.where(unchangedBlock(id, base));
			if (!existing) return refuseUpdate(id);
			// Only changed pairs are rechecked; empty strings encode cleared nullable
			// fields. A missing stored config is checked as `{}`, so a type change
			// can't leave a block whose config the new type requires (e.g. text body).
			const parsed = updateBlockSchema.safeParse({
				id,
				...(changesConfig && {
					type: data.type ?? existing.type,
					config: data.config ?? existing.config ?? "",
				}),
				...(changesEmbed && {
					embedType: (data.embedType !== undefined ? data.embedType : existing.embedType) ?? "",
					embedUrl: (data.embedUrl !== undefined ? data.embedUrl : existing.embedUrl) ?? "",
				}),
				// Not `??`: null means the end was cleared.
				...(changesSchedule && {
					scheduledStart:
						data.scheduledStart !== undefined ? data.scheduledStart : existing.scheduledStart,
					scheduledEnd: data.scheduledEnd !== undefined ? data.scheduledEnd : existing.scheduledEnd,
				}),
			});
			if (!parsed.success) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: parsed.error.issues.map((issue) => issue.message).join("; "),
				});
			}
			checked = {
				...(changesConfig && data.type === undefined && { type: existing.type }),
				...(changesConfig && data.config === undefined && { config: existing.config }),
				...(changesEmbed && data.embedType === undefined && { embedType: existing.embedType }),
				...(changesEmbed && data.embedUrl === undefined && { embedUrl: existing.embedUrl }),
				...(changesSchedule &&
					data.scheduledStart === undefined && { scheduledStart: existing.scheduledStart }),
				...(changesSchedule &&
					data.scheduledEnd === undefined && { scheduledEnd: existing.scheduledEnd }),
			};
		}
		const [result] = await db
			.update(block)
			.set({
				...data,
				title: data.title === undefined ? undefined : stripHtml(data.title),
				updatedAt: new Date(),
			})
			// The check and the write are one statement, so no save can slip in between.
			.where(unchangedBlock(id, { ...base, ...checked }))
			.returning();
		return result ?? refuseUpdate(id);
	}),

	delete: protectedProcedure
		.input(z.object({ id: z.string().max(100) }))
		.mutation(async ({ input }) => {
			const [removed] = await db.delete(block).where(eq(block.id, input.id)).returning();
			if (removed) await logAudit("blocks.delete", "block", input.id);
			// Undo is made from this row, not from what a tab last saw.
			return { success: true, block: removed ?? null };
		}),

	reorder: protectedProcedure.input(reorderBlocksSchema).mutation(async ({ input }) => {
		if (input.length === 0) return { success: true };
		// One statement, so all moves land or none do. One JSON parameter: D1 allows 100.
		const rows = JSON.stringify(input);
		const moved = await db
			.update(block)
			.set({
				position: sql`(select value ->> 'position' from json_each(${rows}) where value ->> 'id' = ${block.id})`,
				updatedAt: new Date(),
			})
			.where(
				and(
					sql`${block.id} in (select value ->> 'id' from json_each(${rows}))`,
					// Someone else's block on one of these places means the list was out of date.
					sql`not exists (select 1 from ${block} as other, json_each(${rows}) as target where other.position = target.value ->> 'position' and other.id not in (select value ->> 'id' from json_each(${rows})))`,
					// So does a block that no longer stands where the sender saw it.
					sql`not exists (select 1 from ${block} as seen, json_each(${rows}) as target where seen.id = target.value ->> 'id' and seen.position <> target.value ->> 'from')`,
				),
			)
			.returning({ id: block.id });
		if (moved.length === 0)
			throw new TRPCError({
				code: "CONFLICT",
				message: "The order of your blocks changed somewhere else. Check it, then try again.",
			});
		return { success: true };
	}),

	toggleEnabled: protectedProcedure
		.input(
			z.object({
				id: z.string().max(100),
				isEnabled: z.boolean(),
			}),
		)
		.mutation(async ({ input }) => {
			const [result] = await db
				.update(block)
				.set({ isEnabled: input.isEnabled, updatedAt: new Date() })
				.where(eq(block.id, input.id))
				.returning();
			if (!result) throw blockGone();
			return result;
		}),

	/**
	 * Put drafts on the page: the ones in `ids`, or every draft without it. An
	 * unfinished draft (missingPart) stays a draft and is counted in `skipped`.
	 */
	publishAll: protectedProcedure
		.input(z.object({ ids: z.array(z.string().max(100)).max(MAX_BLOCKS).optional() }).optional())
		.mutation(async ({ input }) => {
			let wanted = input?.ids && new Set(input.ids);
			let published = 0;
			let skipped = 0;
			// A save or a restore can change a draft between the check and the write. The
			// write leaves that draft alone and it is checked again, three times at most.
			for (let attempt = 0; attempt < 3; attempt++) {
				const drafts = await db
					.select({ ...READINESS_COLUMNS, checked: CHECKED })
					.from(block)
					.where(eq(block.status, "draft"));
				const selected = drafts.filter((row) => !wanted || wanted.has(row.id));
				const ready = selected.filter((row) => missingPart(row) === null);
				skipped += selected.length - ready.length;
				const [first, ...rest] = jsonParameters(ready.map((row) => row.checked)).map((checked) =>
					db
						.update(block)
						.set({ status: "published", updatedAt: new Date() })
						.where(
							and(
								eq(block.status, "draft"),
								sql`${CHECKED} in (select value from json_each(${checked}))`,
							),
						)
						.returning({ id: block.id }),
				);
				if (!first) break;
				const added = new Set((await db.batch([first, ...rest])).flat().map((row) => row.id));
				published += added.size;
				if (added.size === ready.length) break;
				wanted = new Set(ready.map((row) => row.id).filter((id) => !added.has(id)));
			}
			return { success: true, published, skipped };
		}),

	hasDraft: protectedProcedure.query(async () => {
		const [result] = await db
			.select({ count: sql<number>`count(*)` })
			.from(block)
			.where(eq(block.status, "draft"));
		return { hasDraft: (result?.count ?? 0) > 0 };
	}),
});
