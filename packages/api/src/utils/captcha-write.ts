import { db } from "@linkden/db";
import { siteSettings } from "@linkden/db/schema/index";
import { TRPCError } from "@trpc/server";
import { type SQL, sql } from "drizzle-orm";
import { buildSettingsMap } from "./settings";

// The service, the site key and the secret key of the spam check belong together: a
// secret beside another service's site key refuses every message. Nobody but this server
// can see the secret, so a write that leaves it alone holds only while the service and
// the site key are still the ones the writer read.

type Entry = { key: string; value: string; was?: string };
type Pair = { captcha_provider: string; captcha_site_key: string };

const PROVIDER = "captcha_provider";
const SITE = "captcha_site_key";
const SECRET = "captcha_secret_key";

/** No service is stored as nothing, "" or "none". */
const plain = (key: string, value = "") => {
	const text = value.trim();
	return key === PROVIDER && text === "none" ? "" : text;
};

/** Every character String.trim() removes, so both sides compare the same text. */
const SPACES = sql.raw(
	"char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279)",
);

const stillIs = (key: keyof Pair, value: string): SQL => {
	const text = sql`trim(${siteSettings.value}, ${SPACES})`;
	const stored = key === PROVIDER ? sql`nullif(${text}, 'none')` : text;
	return sql`coalesce((select ${stored} from ${siteSettings} where ${siteSettings.key} = ${key}), '') = ${plain(key, value)}`;
};

/**
 * First statement of a batch that writes one of the three keys. When the stored service or
 * site key is not `read` any more it runs abs() on the smallest integer, a SQLite runtime
 * error, so the whole batch rolls back.
 */
export function captchaGuard(read: Pair) {
	return db
		.select({
			ok: sql`abs(case when ${stillIs(PROVIDER, read.captcha_provider)} and ${stillIs(SITE, read.captcha_site_key)} then 0 else -9223372036854775808 end)`,
		})
		.from(sql`(select 1)`);
}

/** Turn a tripped captchaGuard into `message`; rethrow anything else. */
export function mapCaptchaError(message: string) {
	return (error: unknown): never => {
		for (let e = error; e instanceof Error; e = e.cause) {
			if (e.message.includes("integer overflow")) {
				throw new TRPCError({ code: "CONFLICT", message });
			}
		}
		throw error;
	};
}

export const CAPTCHA_CHANGED =
	"Your spam protection settings changed in another tab or on another device.";

/**
 * What the service and the site key must still be for this write, or null when it is whole
 * by itself: turning the check off, or all three keys at once. Any other write must say
 * which service and site key it read (`was`).
 */
export function captchaRead(entries: readonly Entry[]): Pair | null {
	// The last one, because that is the one a batch leaves stored.
	const of = (key: string) => entries.findLast((entry) => entry.key === key);
	const [provider, site, secret] = [of(PROVIDER), of(SITE), of(SECRET)];
	if (!provider && !site && !secret) return null;
	if (provider?.was !== undefined && site?.was !== undefined) {
		const [before, after] = [plain(PROVIDER, provider.was), plain(PROVIDER, provider.value)];
		// Another service never takes over the secret of the last one.
		if (before === "" || after === "" || before === after || secret) {
			return { captcha_provider: provider.was, captcha_site_key: site.was };
		}
	} else if (provider && site && secret) return null;
	else if (provider && !site && !secret && plain(PROVIDER, provider.value) === "") return null;
	throw new TRPCError({
		code: "BAD_REQUEST",
		message: "Reload this page, then save your spam protection settings again.",
	});
}

/**
 * For a restore: a backup never has the secret key. A stored secret stays with its own
 * service and site key, so a file with other ones leaves all three as they are.
 */
export async function captchaForRestore(
	entries: readonly Entry[],
): Promise<{ read: Pair | null; keepsStored: boolean }> {
	const file = Object.fromEntries(entries.map(({ key, value }) => [key, value]));
	if (file[PROVIDER] === undefined && file[SITE] === undefined) {
		return { read: null, keepsStored: false };
	}
	const stored = await buildSettingsMap([PROVIDER, SITE, SECRET]);
	const read = { captcha_provider: stored[PROVIDER] ?? "", captcha_site_key: stored[SITE] ?? "" };
	const [before, after] = [plain(PROVIDER, stored[PROVIDER]), plain(PROVIDER, file[PROVIDER])];
	const isOther =
		(file[SITE] !== undefined && plain(SITE, file[SITE]) !== plain(SITE, stored[SITE])) ||
		(before !== "" && after !== "" && before !== after);
	return { read, keepsStored: !!stored[SECRET] && isOther };
}
