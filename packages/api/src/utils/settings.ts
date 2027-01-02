import { db } from "@linkden/db";
import { siteSettings, user } from "@linkden/db/schema/index";
import { maskSecret, SECRET_MASK } from "@linkden/validators/settings-registry";
import { TRPCError } from "@trpc/server";
import { inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
	EMAIL_KEY_SETTINGS,
	EMAIL_TRANSPORT_SETTING_KEYS,
	emailServiceOf,
	resolveEmailTransport,
} from "./email";

/**
 * Build an atomic upsert statement for a single site setting. Single round-trip
 * (INSERT … ON CONFLICT DO UPDATE) so it can be composed into a db.batch().
 */
export function settingUpsertStmt(key: string, value: string) {
	return db
		.insert(siteSettings)
		.values({ key, value })
		.onConflictDoUpdate({ target: siteSettings.key, set: { value } });
}

/**
 * Upsert a single site setting (insert or update by key), atomically.
 */
export async function upsertSetting(key: string, value: string): Promise<void> {
	await settingUpsertStmt(key, value);
}

/**
 * Run a set of write statements in a single D1 transactional batch. A failure
 * in any statement rolls back the whole set. No-op for an empty list.
 */
export async function runBatch(stmts: BatchItem<"sqlite">[]): Promise<void> {
	if (stmts.length === 0) return;
	await db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
}

/** Select site settings rows — every key, or only `keys` when given. */
export function settingsQuery(keys?: readonly string[]) {
	return db
		.select()
		.from(siteSettings)
		.where(keys ? inArray(siteSettings.key, [...keys]) : undefined);
}

/** Fold site_settings rows into a key-value map. */
export function toSettingsMap(
	rows: readonly { key: string; value: string }[],
): Record<string, string> {
	const map: Record<string, string> = {};
	for (const row of rows) {
		map[row.key] = row.value;
	}
	return map;
}

/**
 * Load site settings into a key-value map. Pass `keys` to read only what the
 * caller needs (public paths should never pull secret rows out of D1).
 */
export async function buildSettingsMap(keys?: readonly string[]): Promise<Record<string, string>> {
	return toSettingsMap(await settingsQuery(keys));
}

export const EMAIL_NOT_SET_UP =
	"Email isn't set up. Choose an email service and add what it needs under Settings, Email.";

const KEY_NAMES = {
	resend: "Resend API key",
	brevo: "Brevo API key",
} as const;

const keyMissing = (service: keyof typeof KEY_NAMES) =>
	new TRPCError({
		code: "BAD_REQUEST",
		message: `Paste your ${KEY_NAMES[service]}. LinkDen can't send email without it.`,
	});

/**
 * Refuse a switch to a service that can't send yet: password resets would stop without
 * a word. The saved service may still lose its key, which is how an owner turns email off.
 * Callers leave out a secret that is only its mask.
 */
export async function assertEmailSwitchAllowed(
	entries: ReadonlyArray<{ key: string; value: string }>,
): Promise<void> {
	const changes = toSettingsMap(entries);
	if (changes.email_provider === undefined) return;
	const service = emailServiceOf(changes);
	// An old name that never sends stays writable.
	if (!service) return;
	// The stored key can be an older service's, so a save that names Resend always brings the
	// key along. This must not depend on a read: another save can change the service after it.
	if (service === "resend" && changes.email_api_key === undefined) throw keyMissing(service);
	const stored = await buildSettingsMap(EMAIL_TRANSPORT_SETTING_KEYS);
	if (service === emailServiceOf(stored)) return;
	const after = { ...stored, ...changes };
	if (resolveEmailTransport(after)) return;
	if (service !== "cloudflare" && !after[EMAIL_KEY_SETTINGS[service]]) throw keyMissing(service);
	throw new TRPCError({
		code: "BAD_REQUEST",
		message: "Enter a from address. Email can't be sent without one.",
	});
}

/**
 * Validate explicit enablement against the settings that will survive this write.
 * `surviving` lists the stored keys the write keeps; omit it when it deletes none.
 */
export async function assertMagicLinkAllowed(
	entries: ReadonlyArray<{ key: string; value: string }>,
	surviving?: readonly string[],
): Promise<void> {
	const changes = toSettingsMap(entries);
	if (changes.magic_link_enabled !== "true") return;
	const keys = surviving
		? EMAIL_TRANSPORT_SETTING_KEYS.filter((key) => surviving.includes(key))
		: EMAIL_TRANSPORT_SETTING_KEYS;
	const transport = resolveEmailTransport({ ...(await buildSettingsMap(keys)), ...changes });
	if (!transport || ("apiKey" in transport && transport.apiKey === SECRET_MASK)) {
		throw new TRPCError({ code: "BAD_REQUEST", message: EMAIL_NOT_SET_UP });
	}
	const [admin] = await db.select({ twoFactorEnabled: user.twoFactorEnabled }).from(user).limit(1);
	if (admin?.twoFactorEnabled) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Sign-in links can't be used while two-factor sign-in is on.",
		});
	}
}

/** Admin response projection; secrets are masked through the canonical registry. */
export async function buildMaskedSettingsMap(
	keys?: readonly string[],
): Promise<Record<string, string>> {
	return toSettingsMap(
		(await settingsQuery(keys)).map(({ key, value }) => ({ key, value: maskSecret(key, value) })),
	);
}
