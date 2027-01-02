import { db } from "@linkden/db";
import { block, contactSubmission, siteSettings, socialNetwork } from "@linkden/db/schema/index";
import { env } from "@linkden/env/server";
import {
	blockImportSchema,
	type ContactSubmissionImport,
	contactSubmissionImportSchema,
	httpUrlSchema,
	MAX_BACKUP_CONTACTS,
	MAX_BLOCKS,
	MAX_IMPORT_CONTACTS,
	socialNetworkImportSchema,
	socialNetworkUpdateSchema,
	type ValidBlockImport,
	validateBlockImport,
} from "@linkden/validators";
import { LINKSTACK_LIMITS } from "@linkden/validators/linkstack";
import { WEB_ADDRESS_TEXT, webAddressProblem } from "@linkden/validators/primitives";
import {
	getSettingMeta,
	MAX_SETTING_VALUE_LENGTH,
	SECRET_SETTING_KEYS,
	shouldBackup,
} from "@linkden/validators/settings-registry";
import { TRPCError } from "@trpc/server";
import { asc, eq, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";
import { protectedProcedure, router } from "../index";
import { logAudit } from "../utils/audit";
import { blockCapGuard, mapBlockCapError } from "../utils/block-cap";
import { captchaForRestore, captchaGuard, mapCaptchaError } from "../utils/captcha-write";
import { extractImageKeys } from "../utils/image-keys";
import { transformLinkStackData } from "../utils/linkstack-transformer";
import { type NightlyCopyStatus, readNightlyCopyStatus } from "../utils/nightly-copy";
import { stripHtml } from "../utils/sanitize";
import { sanitizeSetting } from "../utils/sanitize-setting";
import {
	assertMagicLinkAllowed,
	buildSettingsMap,
	runBatch,
	settingUpsertStmt,
} from "../utils/settings";
import { nextPosition } from "./blocks";

// ─── Backup Router ─────────────────────────────────────────────────────────
// Export format is versioned ("1.0") so future migrations can detect and upgrade
// older backups. Import supports two modes:
//   - "replace": the backup becomes the content — rows not in it are removed.
//     Secrets (never exported) and the click history of blocks that survive by
//     id are kept, so restoring an export can't wipe credentials or analytics.
//     An item that is in the backup but fails validation is skipped: the live
//     row keeps its content, though a block still takes the backup's place.
//   - "merge": upserts by primary key, preserving data not in the backup
//
// The wire format is what export really emits (no tRPC transformer, so dates
// arrive as ISO strings). Rows are re-validated one by one and invalid ones are
// skipped and counted rather than failing the whole restore. Array caps bound
// the payload: blocks at MAX_BLOCKS (the page limit), social links at 500, and
// contact messages at MAX_BACKUP_CONTACTS on the wire, of which the newest
// MAX_IMPORT_CONTACTS are written. Older ones are never deleted by a replace
// while the database still holds them; only those missing from it are
// reported as skipped. Settings are capped at MAX_BACKUP_SETTINGS entries;
// unknown keys are skipped.

/** Far above the registry size; older backups may carry retired keys (skipped). */
const MAX_BACKUP_SETTINGS = 500;

/**
 * A restored block may not stand higher: new blocks go after it, and past 2^53 a place is no
 * longer exact. Not in validateBlockImport, which also checks the stored blocks of a publication.
 */
const MAX_IMPORT_POSITION = 2_147_483_647;

/**
 * Goes with captchaGuard when the restore found no spam check secret. One added since then
 * belongs to the stored service and site key, so the batch rolls back the same way
 * (mapCaptchaError reads the error).
 */
const noCaptchaSecretGuard = () =>
	db
		.select({
			ok: sql`abs(case when exists (select 1 from ${siteSettings} where ${siteSettings.key} = 'captcha_secret_key' and ${siteSettings.value} <> '') then -9223372036854775808 else 0 end)`,
		})
		.from(sql`(select 1)`);

/** Insert values for a backup block (title HTML-stripped, like blocks.create). */
function blockValues(b: ValidBlockImport): typeof block.$inferInsert {
	return { ...b, title: b.title === null ? null : stripHtml(b.title), socialIcons: null };
}

const optionalText = (value: string | null | undefined) =>
	value == null ? null : stripHtml(value);

/** Insert values for a backup message (text HTML-stripped, like submitContact). */
function contactValues(c: ContactSubmissionImport): typeof contactSubmission.$inferInsert {
	return {
		id: c.id,
		name: stripHtml(c.name),
		email: c.email,
		message: stripHtml(c.message),
		phone: optionalText(c.phone),
		subject: optionalText(c.subject),
		company: optionalText(c.company),
		whereMet: optionalText(c.whereMet),
		rating: c.rating ?? null,
		attending: optionalText(c.attending),
		guests: c.guests ?? null,
		blockId: c.blockId ?? null,
		blockTitle: optionalText(c.blockTitle),
		isRead: c.isRead ?? false,
		// NOT NULL with a default: omit rather than write null.
		...(c.createdAt ? { createdAt: c.createdAt } : {}),
		...(c.updatedAt ? { updatedAt: c.updatedAt } : {}),
	};
}

/** The statements that put these blocks after the last one, or a refusal when they don't fit. */
async function addedBlocks(
	blocks: Omit<typeof block.$inferInsert, "position">[],
): Promise<BatchItem<"sqlite">[]> {
	const [countRow] = await db.select({ count: sql<number>`count(*)` }).from(block);
	const total = (countRow?.count ?? 0) + blocks.length;
	if (total > MAX_BLOCKS) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: `These links would put ${total} blocks on your page, and it can hold ${MAX_BLOCKS}. Delete some blocks, then try again.`,
		});
	}
	return [
		...blocks.map((b) => db.insert(block).values({ ...b, position: nextPosition })),
		blockCapGuard(),
	];
}

/** Of two rows with one key, only the last would be stored, without a word. */
const noRepeats = (keys: string[]) => new Set(keys).size === keys.length;

export const backupRouter = router({
	export: protectedProcedure.query(async () => {
		// One batch, so the file holds one moment.
		const [blocks, settings, socials, contacts] = await db.batch([
			db.select().from(block).orderBy(asc(block.position)),
			db.select().from(siteSettings),
			db.select().from(socialNetwork).orderBy(asc(socialNetwork.slug)),
			db.select().from(contactSubmission),
		]);

		// Secrets (API keys, signing certs) are excluded from backups —
		// credentials should never leave the database. See settings-registry.
		const backedUpSettings: Record<string, string> = {};
		for (const s of settings) {
			if (shouldBackup(s.key)) backedUpSettings[s.key] = s.value;
		}

		await logAudit("backup.export");
		return {
			version: "1.0",
			exportedAt: new Date().toISOString(),
			notes:
				"Uploaded images are not included, only their /api/images/ URLs (listed in `images`). " +
				"Keep the originals: after a reset, the daily cleanup deletes images that nothing uses once they are at least 24 hours old.",
			images: [
				...extractImageKeys([
					...Object.values(backedUpSettings),
					...blocks.flatMap((b) => [b.url, b.icon, b.config]),
				]),
			].sort(),
			data: {
				blocks,
				settings: backedUpSettings,
				socialNetworks: socials,
				contactSubmissions: contacts,
			},
		};
	}),

	/** The nightly database copy the API Worker makes (apps/server/src/lib/nightly-copy.ts). */
	nightlyStatus: protectedProcedure.query(
		(): Promise<NightlyCopyStatus> =>
			readNightlyCopyStatus(db, env.BACKUPS_BUCKET, new Date(), env.CF_VERSION_METADATA?.timestamp),
	),

	import: protectedProcedure
		.input(
			z.object({
				mode: z.enum(["merge", "replace"]),
				data: z.object({
					blocks: z
						.array(blockImportSchema)
						.max(MAX_BLOCKS)
						.refine(
							(rows) => noRepeats(rows.map((row) => row.id)),
							"Two blocks in this backup have the same ID",
						)
						.optional(),
					settings: z
						.record(z.string().max(100), z.string().max(MAX_SETTING_VALUE_LENGTH))
						.refine((o) => Object.keys(o).length <= MAX_BACKUP_SETTINGS, "Too many settings")
						.optional(),
					socialNetworks: z
						.array(socialNetworkImportSchema)
						.max(500)
						.refine(
							(rows) => noRepeats(rows.map((row) => row.slug)),
							"One social network is in this backup twice",
						)
						.optional(),
					contactSubmissions: z
						.array(contactSubmissionImportSchema)
						.max(MAX_BACKUP_CONTACTS)
						.refine(
							(rows) => noRepeats(rows.map((row) => row.id)),
							"Two messages in this backup have the same ID",
						)
						.optional(),
				}),
			}),
		)
		.mutation(async ({ input }) => {
			const { mode, data } = input;

			// Build the entire import as one transactional batch so a mid-import
			// failure can't leave a half-wiped / half-restored database. Merge uses
			// upsert semantics (no read-then-write), so both modes are atomic.
			const stmts: BatchItem<"sqlite">[] = [];
			let skippedSettings = 0;
			let skippedBlocks = 0;
			let skippedSocials = 0;
			let skippedContacts = 0;

			if (data.blocks) {
				// Same gate as blocks.create (http(s) URLs, icon format, per-type
				// config): the public page renders stored rows verbatim, so a
				// crafted backup must not be able to plant a javascript: href.
				// Retired types are mapped (form → connect) or dropped (social_icons).
				const valid: ValidBlockImport[] = [];
				const skipped: typeof data.blocks = [];
				for (const row of data.blocks) {
					const b = row.position > MAX_IMPORT_POSITION ? null : validateBlockImport(row);
					if (b) valid.push(b);
					else skipped.push(row);
				}
				skippedBlocks = skipped.length;
				let placed = valid;
				let added: ValidBlockImport[] = [];

				if (mode === "merge") {
					// Merge keeps rows the backup doesn't mention; the page cap still holds.
					const existing = await db.select({ id: block.id, position: block.position }).from(block);
					const ids = new Set([...existing.map((r) => r.id), ...valid.map((b) => b.id)]);
					if (ids.size > MAX_BLOCKS) {
						throw new TRPCError({
							code: "BAD_REQUEST",
							message: `This backup would put ${ids.size} blocks on your page, and it can hold ${MAX_BLOCKS}. Delete some blocks, then try again.`,
						});
					}
					// Rows already on the page take the backup's relative order within
					// the positions they already hold, so none lands on another block's.
					// New rows append after the current last block (in backup order)
					// instead of interleaving with existing blocks.
					const existingIds = new Set(existing.map((r) => r.id));
					const matched = valid
						.filter((b) => existingIds.has(b.id))
						.sort((a, b) => a.position - b.position);
					const matchedIds = [...new Set(matched.map((b) => b.id))];
					const restored = new Set(matchedIds);
					const slots = existing
						.filter((r) => restored.has(r.id))
						.map((r) => r.position)
						.sort((a, b) => a - b);
					const slotOf = new Map(matchedIds.map((id, i) => [id, slots[i] as number]));
					for (const b of matched) b.position = slotOf.get(b.id) as number;
					placed = matched;
					added = valid
						.filter((b) => !existingIds.has(b.id))
						.sort((a, b) => a.position - b.position);
				} else {
					// Upsert-in-place instead of DELETE-all: link_click rows cascade on
					// block delete, so wiping the table would erase the click history
					// of blocks the backup restores. Every id in the file is kept, also
					// one whose copy was skipped above. One bound parameter (a JSON id
					// list) keeps this inside D1's per-statement parameter limit.
					const keep = JSON.stringify(data.blocks.map((b) => b.id));
					stmts.push(
						db.delete(block).where(sql`${block.id} not in (select value from json_each(${keep}))`),
					);
					// A kept row moves to its place in the file; on its old position it
					// could land on a restored block's and leave their order undefined.
					const validIds = new Set(valid.map((b) => b.id));
					for (const { id, position } of skipped) {
						if (
							validIds.has(id) ||
							!Number.isInteger(position) ||
							position < 0 ||
							position > MAX_IMPORT_POSITION
						)
							continue;
						stmts.push(db.update(block).set({ position }).where(eq(block.id, id)));
					}
				}

				const write = (
					values: typeof block.$inferInsert,
					place?: { position: typeof nextPosition },
				) => {
					const { id, ...rest } = values;
					const set = { ...rest, ...place };
					stmts.push(
						db
							.insert(block)
							.values({ id, ...set })
							.onConflictDoUpdate({ target: block.id, set }),
					);
				};
				for (const b of placed) write(blockValues(b));
				// The place is read in the batch, so blocks another tab adds meanwhile keep theirs.
				for (const b of added) write(blockValues(b), { position: nextPosition });
			}

			if (data.settings) {
				let entries: { key: string; value: string }[] = [];
				// Exports never carry secrets, so a replace must not delete them —
				// that would silently break CAPTCHA, email and wallet signing. The email
				// service stays too unless the file names one: without it, email would move to
				// Resend, maybe with a key that is not Resend's.
				const keepKeys = [...SECRET_SETTING_KEYS, "email_provider", "cloudflare_account_id"];
				// Run the same registry-driven sanitization pipeline as settings.update —
				// otherwise a crafted backup can plant unvalidated values (e.g. a
				// non-#RRGGBB custom color that downstream inline styling relies on).
				// The registry (not the settings-router whitelist) is the gate so the
				// wallet/vcard keys that export writes round-trip. Sanitization happens
				// while building the batch; the writes still land atomically below.
				for (const [key, value] of Object.entries(data.settings)) {
					// Secrets are skipped symmetrically with export: a crafted backup
					// must not be able to swap in its own email/CAPTCHA credentials.
					if (!getSettingMeta(key) || !shouldBackup(key)) {
						skippedSettings++;
						continue;
					}
					try {
						entries.push({ key, value: sanitizeSetting(key, value) });
					} catch {
						// Value failed validation (bad URL/color/enum/JSON shape/…) —
						// skip it rather than aborting the whole restore, and leave the
						// live value alone. Magic links are the exception: a replace may
						// remove the sender they need, so they go back to off.
						skippedSettings++;
						if (key !== "magic_link_enabled") keepKeys.push(key);
					}
				}
				try {
					await assertMagicLinkAllowed(entries, mode === "replace" ? keepKeys : undefined);
				} catch (error) {
					if (!(error instanceof TRPCError) || error.code !== "BAD_REQUEST") throw error;
					entries = entries.filter(({ key }) => key !== "magic_link_enabled");
					skippedSettings++;
				}
				// Read before captchaForRestore, so a secret added between the two is noticed too.
				const { captcha_secret_key: secret } = await buildSettingsMap(["captcha_secret_key"]);
				const captcha = await captchaForRestore(entries);
				if (captcha.keepsStored) {
					const isCaptcha = ({ key }: { key: string }) => key.startsWith("captcha_");
					skippedSettings += entries.filter(isCaptcha).length;
					entries = entries.filter((entry) => !isCaptcha(entry));
					keepKeys.push("captcha_provider", "captcha_site_key");
				} else if (captcha.read) {
					stmts.unshift(captchaGuard(captcha.read), ...(secret ? [] : [noCaptchaSecretGuard()]));
				}
				if (mode === "replace") {
					const keep = JSON.stringify(keepKeys);
					stmts.push(
						db
							.delete(siteSettings)
							.where(sql`${siteSettings.key} not in (select value from json_each(${keep}))`),
					);
				}
				stmts.push(...entries.map(({ key, value }) => settingUpsertStmt(key, value)));
			}

			if (data.socialNetworks) {
				if (mode === "replace") {
					// A blank URL clears the network; a URL skipped below keeps the live row.
					const keep = JSON.stringify(data.socialNetworks.filter((s) => s.url).map((s) => s.slug));
					stmts.push(
						db
							.delete(socialNetwork)
							.where(sql`${socialNetwork.slug} not in (select value from json_each(${keep}))`),
					);
				}
				for (const s of data.socialNetworks) {
					const url = s.url || "";
					if (!url) continue;
					const isActive = s.isActive ?? true;
					// Known slug + http(s) URL only: a link saved before socialAddressProblem is kept.
					if (!socialNetworkUpdateSchema.safeParse({ slug: s.slug, url, isActive }).success) {
						skippedSocials++;
						continue;
					}
					// addedAt orders the public icons; keep it so a restore doesn't reshuffle them.
					const set = { url, isActive, ...(s.addedAt ? { addedAt: s.addedAt } : {}) };
					stmts.push(
						db
							.insert(socialNetwork)
							.values({ slug: s.slug, ...set })
							.onConflictDoUpdate({ target: socialNetwork.slug, set }),
					);
				}
			}

			if (data.contactSubmissions) {
				// Newest first, so a file over the per-restore cap keeps recent mail.
				const contacts = [...data.contactSubmissions].sort(
					(a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
				);
				const written = contacts.slice(0, MAX_IMPORT_CONTACTS);
				const overflow = contacts.slice(MAX_IMPORT_CONTACTS);

				if (mode === "replace") {
					// Never wipe the table: only messages the backup doesn't mention at
					// all are removed, so rows past the per-restore cap that are still
					// in the database survive. One bound parameter, as for blocks.
					const keep = JSON.stringify(contacts.map((c) => c.id));
					stmts.push(
						db
							.delete(contactSubmission)
							.where(sql`${contactSubmission.id} not in (select value from json_each(${keep}))`),
					);
				}
				// Only overflow rows that aren't already stored are actually missing.
				if (overflow.length > 0) {
					const overflowIds = JSON.stringify(overflow.map((c) => c.id));
					const present = await db
						.select({ id: contactSubmission.id })
						.from(contactSubmission)
						.where(sql`${contactSubmission.id} in (select value from json_each(${overflowIds}))`);
					const presentIds = new Set(present.map((r) => r.id));
					skippedContacts = overflow.filter((c) => !presentIds.has(c.id)).length;
				}
				for (const c of written) {
					const values = contactValues(c);
					const insert = db.insert(contactSubmission).values(values);
					if (mode === "replace") {
						// The backup is the content: restore its copy (e.g. read state).
						const { id: _id, ...set } = values;
						stmts.push(insert.onConflictDoUpdate({ target: contactSubmission.id, set }));
					} else {
						// Merge keeps the stored copy of a message it already has.
						stmts.push(insert.onConflictDoNothing());
					}
				}
			}

			if (data.blocks) stmts.push(blockCapGuard());
			await runBatch(stmts)
				.catch(
					mapCaptchaError(
						"Your spam protection settings changed while the backup was being restored, so nothing was restored. Try again.",
					),
				)
				.catch(mapBlockCapError);
			if (skippedSettings > 0) {
				await logAudit("backup.import.skipped_settings", undefined, undefined, {
					count: skippedSettings,
				});
			}
			if (skippedBlocks > 0 || skippedSocials > 0 || skippedContacts > 0) {
				await logAudit("backup.import.skipped_rows", undefined, undefined, {
					blocks: skippedBlocks,
					socialNetworks: skippedSocials,
					contactSubmissions: skippedContacts,
				});
			}
			await logAudit("backup.import", undefined, undefined, { mode });
			return {
				success: true,
				skipped: {
					blocks: skippedBlocks,
					socialNetworks: skippedSocials,
					settings: skippedSettings,
					contactSubmissions: skippedContacts,
				},
			};
		}),

	importLinkStack: protectedProcedure
		.input(
			z.object({
				// LinkStack's export is untrusted JSON straight from another app's
				// database: bound every string, cap the link list, and accept its
				// nulls / numeric ids (the admin wizard normalizes first; raw
				// clients may not).
				data: z.object({
					name: z.string().max(LINKSTACK_LIMITS.name).nullish(),
					littlelink_name: z.string().max(LINKSTACK_LIMITS.name).nullish(),
					littlelink_description: z.string().max(LINKSTACK_LIMITS.description).nullish(),
					theme: z.string().max(LINKSTACK_LIMITS.theme).nullish(),
					profile_image: z.string().max(2048).nullish(),
					links: z
						.array(
							z.object({
								button_id: z
									.union([z.string().max(LINKSTACK_LIMITS.buttonId), z.number().int()])
									.nullish(),
								link: z.string().max(2048).nullish(),
								title: z.string().max(LINKSTACK_LIMITS.title).nullish(),
								order: z.number().nullish(),
								click_number: z.number().nullish(),
								custom_css: z.string().max(5000).nullish(),
								custom_icon: z.string().max(200).nullish(),
								type: z.union([z.string().max(100), z.number()]).nullish(),
								type_params: z.string().max(2000).nullish(),
							}),
						)
						.max(MAX_BLOCKS)
						.nullish(),
				}),
				options: z.object({
					importLinks: z.boolean(),
					importProfile: z.boolean(),
					importTheme: z.boolean(),
				}),
			}),
		)
		.mutation(async ({ input }) => {
			const { data, options } = input;
			const optional = <T>(v: T | null | undefined): T | undefined => v ?? undefined;

			const transformed = transformLinkStackData({
				littlelink_name: optional(data.littlelink_name),
				littlelink_description: optional(data.littlelink_description),
				theme: optional(data.theme),
				links: (data.links ?? []).map((l) => ({
					button_id: l.button_id == null ? undefined : String(l.button_id),
					link: optional(l.link),
					title: optional(l.title),
					order: optional(l.order),
				})),
			});

			let linksImported = 0;
			const stmts: BatchItem<"sqlite">[] = [];

			if (options.importLinks && transformed.blocks.length > 0) {
				stmts.push(...(await addedBlocks(transformed.blocks)));
				linksImported = transformed.blocks.length;
			}

			// Only keys something reads: profile_name / bio, and theme_preset when the
			// LinkStack theme names a LinkDen preset (anything else is skipped).
			const settingsToImport: Record<string, string> = {};
			if (options.importProfile) {
				if (transformed.settings.display_name) {
					settingsToImport.profile_name = transformed.settings.display_name;
				}
				if (transformed.settings.bio) {
					settingsToImport.bio = transformed.settings.bio;
				}
			}
			if (options.importTheme && transformed.settings.theme_preset) {
				settingsToImport.theme_preset = transformed.settings.theme_preset;
			}
			for (const [key, value] of Object.entries(settingsToImport)) {
				stmts.push(settingUpsertStmt(key, sanitizeSetting(key, value)));
			}
			const settingsUpdated = Object.keys(settingsToImport).length > 0;

			await runBatch(stmts).catch(mapBlockCapError);
			await logAudit("backup.importLinkStack", undefined, undefined, {
				links: linksImported,
				settings: settingsUpdated,
			});

			return {
				success: true,
				stats: { linksImported, settingsUpdated },
			};
		}),

	/** Links the owner pasted, checked again here: the browser's reading of the text is not trusted. */
	importLinks: protectedProcedure
		.input(
			z.object({
				links: z
					.array(z.object({ title: z.string().max(LINKSTACK_LIMITS.title), url: httpUrlSchema }))
					.min(1)
					.max(MAX_BLOCKS),
			}),
		)
		.mutation(async ({ input: { links } }) => {
			for (const { url } of links) {
				const problem = webAddressProblem(url);
				if (problem) {
					throw new TRPCError({ code: "BAD_REQUEST", message: WEB_ADDRESS_TEXT[problem] });
				}
			}
			await runBatch(
				await addedBlocks(
					links.map(({ title, url }) => ({
						id: crypto.randomUUID(),
						type: "link" as const,
						title: stripHtml(title).trim() || null,
						url,
						isEnabled: true,
						status: "published" as const,
					})),
				),
			).catch(mapBlockCapError);
			await logAudit("backup.importLinks", undefined, undefined, {
				source: "paste",
				links: links.length,
			});
			return { linksImported: links.length };
		}),
});
