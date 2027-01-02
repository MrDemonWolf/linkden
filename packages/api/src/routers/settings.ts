import { db } from "@linkden/db";
import { siteSettings } from "@linkden/db/schema/index";
import {
	UPLOADED_IMAGE_PATH,
	WEB_ADDRESS_TEXT,
	webAddressProblem,
} from "@linkden/validators/primitives";
import { settingKeySchema, VALID_SETTING_KEYS } from "@linkden/validators/settings";
import {
	getSettingMeta,
	isSecretKey,
	MAX_SETTING_VALUE_LENGTH,
	maskSecret,
	SECRET_MASK,
} from "@linkden/validators/settings-registry";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, router } from "../index";
import { logAudit } from "../utils/audit";
import {
	CAPTCHA_CHANGED,
	captchaGuard,
	captchaRead,
	mapCaptchaError,
} from "../utils/captcha-write";
import { sanitizeSetting } from "../utils/sanitize-setting";
import {
	assertEmailSwitchAllowed,
	assertMagicLinkAllowed,
	buildMaskedSettingsMap,
	buildSettingsMap,
	runBatch,
	settingUpsertStmt,
	upsertSetting,
} from "../utils/settings";
import { sendTestEmail } from "../utils/test-email";

// ─── Settings Router ───────────────────────────────────────────────────────
// Settings are key-value pairs stored in site_settings. The key whitelist
// (settingKeySchema) prevents arbitrary key injection. Per-key metadata —
// sanitizer kind, max length, secret/mask/backup policy — lives in the shared
// settings registry (@linkden/validators/settings-registry), so the settings,
// wallet, and backup routers all agree on one source of truth.

/** Refuses a new web address no visitor should get. The one already saved may stay. */
async function assertAddressesAllowed(entries: { key: string; value: string }[]): Promise<void> {
	const wrong = entries.flatMap(({ key, value }) => {
		const meta = getSettingMeta(key);
		// Wallet pictures never reach visitors.
		if (meta?.kind !== "url" || meta.wallet || !value || UPLOADED_IMAGE_PATH.test(value)) return [];
		const problem = webAddressProblem(value);
		return problem ? [{ key, value, problem }] : [];
	});
	if (wrong.length === 0) return;
	const stored = await buildSettingsMap(wrong.map(({ key }) => key));
	const fresh = wrong.find(({ key, value }) => stored[key] !== value);
	if (fresh) throw new TRPCError({ code: "BAD_REQUEST", message: WEB_ADDRESS_TEXT[fresh.problem] });
}

export const settingsRouter = router({
	get: protectedProcedure.input(z.object({ key: settingKeySchema })).query(async ({ input }) => {
		const [result] = await db.select().from(siteSettings).where(eq(siteSettings.key, input.key));
		if (!result) return null;
		return { ...result, value: maskSecret(result.key, result.value) };
	}),

	getAll: protectedProcedure.query(() => buildMaskedSettingsMap()),

	update: protectedProcedure
		.input(z.object({ key: settingKeySchema, value: z.string().max(MAX_SETTING_VALUE_LENGTH) }))
		.mutation(async ({ input }) => {
			// Ignore a re-submitted mask — the real secret is already stored.
			if (isSecretKey(input.key) && input.value === SECRET_MASK) {
				return { success: true };
			}
			const sanitizedValue = sanitizeSetting(input.key, input.value);
			await assertAddressesAllowed([{ key: input.key, value: sanitizedValue }]);
			await assertEmailSwitchAllowed([{ key: input.key, value: sanitizedValue }]);
			await assertMagicLinkAllowed([{ key: input.key, value: sanitizedValue }]);
			// One key alone can only turn the spam check off.
			captchaRead([{ key: input.key, value: sanitizedValue }]);
			await upsertSetting(input.key, sanitizedValue);
			await logAudit("settings.update", "setting", input.key);

			return { success: true };
		}),

	updateBulk: protectedProcedure
		.input(
			z
				.array(
					z.object({
						key: settingKeySchema,
						value: z.string().max(MAX_SETTING_VALUE_LENGTH),
						/** The stored value the writer read. Only the spam check uses it (captcha-write.ts). */
						was: z.string().max(MAX_SETTING_VALUE_LENGTH).optional(),
					}),
				)
				.max(VALID_SETTING_KEYS.length),
		)
		.mutation(async ({ input }) => {
			const entries = input
				.filter(({ key, value }) => !(isSecretKey(key) && value === SECRET_MASK))
				.map(({ key, value, was }) => ({ key, value: sanitizeSetting(key, value), was }));
			await assertAddressesAllowed(entries);
			await assertEmailSwitchAllowed(entries);
			await assertMagicLinkAllowed(entries);
			const read = captchaRead(entries);
			await runBatch([
				...(read ? [captchaGuard(read)] : []),
				...entries.map(({ key, value }) => settingUpsertStmt(key, value)),
			]).catch(mapCaptchaError(CAPTCHA_CHANGED));
			await logAudit("settings.updateBulk", "setting");

			return { success: true };
		}),

	/** No input on purpose: it goes to the signed-in account's own address and nowhere else. */
	sendTestEmail: protectedProcedure.mutation(({ ctx }) => sendTestEmail(ctx.session.user.email)),
});
