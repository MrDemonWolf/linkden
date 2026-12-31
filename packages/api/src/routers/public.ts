import { db } from "@linkden/db";
import { block, contactSubmission, socialNetwork, user } from "@linkden/db/schema/index";
import { createResendEmailService, renderContactEmail } from "@linkden/email";
import { env } from "@linkden/env/server";
import { socialBrandMap } from "@linkden/ui/social-brands";
import {
	type ContactSubmissionInput,
	contactSubmissionSchema,
	publicBlockConfig,
} from "@linkden/validators/blocks";
import { withoutLogin } from "@linkden/validators/primitives";
import {
	filledText,
	PUBLIC_PAGE_SETTING_KEYS,
	resolvePublicPageSettings,
	resolvePublicProfile,
} from "@linkden/validators/public-settings";
import { isBlockFeatureEnabled, publicThemeSchema } from "@linkden/validators/publication";
import { withoutSettingLogins } from "@linkden/validators/settings-registry";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { publicProcedure, router } from "../index";
import { logAudit } from "../utils/audit";
import { verifyCaptcha } from "../utils/captcha";
import { resolveDeliveryMode } from "../utils/contact-delivery";
import { reserveContactDelivery } from "../utils/contact-quota";
import { EMAIL_TRANSPORT_SETTING_KEYS, resolveEmailTransport } from "../utils/email";
import { requestMeta } from "../utils/request-meta";
import { stripHtml } from "../utils/sanitize";
import { publicBlockWhere } from "../utils/schedule";
import { buildSettingsMap, settingsQuery, toSettingsMap } from "../utils/settings";
import { hasVcardContent, safeParseVcardData } from "./vcard";

// Fail closed: without a parseable site origin a token's hostname can't be
// checked, so CAPTCHA is treated as misconfigured rather than skipped.
function expectedCaptchaHostname(origin: string): string {
	try {
		return new URL(origin).hostname;
	} catch {
		throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "CAPTCHA is misconfigured" });
	}
}

export { PUBLIC_PAGE_SETTING_KEYS } from "@linkden/validators/public-settings";

// Email keys are read only to report `emailConfigured`; their values never leave.
const SETUP_STATUS_SETTING_KEYS = [
	"magic_link_enabled",
	...EMAIL_TRANSPORT_SETTING_KEYS,
	"branding_logo_url",
	"branding_site_name",
	"branding_pp_url",
	"branding_tos_url",
	"branding_pp_mode",
	"branding_pp_text",
	"branding_tos_mode",
	"branding_tos_text",
] as const;

const CONTACT_SETTING_KEYS = [
	"contact_form_enabled",
	"captcha_provider",
	"captcha_secret_key",
	"contact_delivery",
	"email_provider",
	"email_api_key",
	"email_from",
] as const;

/** Plain-text field: tags stripped, blank → null. */
function optionalText(value: string | undefined): string | null {
	const trimmed = value?.trim();
	return trimmed ? stripHtml(trimmed) : null;
}

type Submission = Omit<typeof contactSubmission.$inferInsert, "id">;

/** One-line JSON log matching the server's error format. Never logs visitor data. */
function logContactFailure(stage: string, reason: string) {
	console.error(JSON.stringify({ level: "error", path: "public.submitContact", stage, reason }));
}

async function storeSubmission(values: Submission): Promise<void> {
	try {
		await db.insert(contactSubmission).values({ id: crypto.randomUUID(), ...values });
	} catch (err) {
		// Drizzle's error message embeds the bound params (the visitor's name,
		// email and message); keep only the driver's reason for the log.
		const reason =
			err instanceof Error && err.cause instanceof Error ? err.cause.message : "unknown";
		throw new TRPCError({
			code: "INTERNAL_SERVER_ERROR",
			message: "Failed to save the submission",
			cause: new Error(`contact_submission insert failed: ${reason}`),
		});
	}
}

/** A visitor who got no answer sends again: the same message within this time counts once. */
const REPEAT_WINDOW_MS = 15 * 60_000;

async function isRepeat(s: Submission): Promise<boolean> {
	const found = await db
		.select({ id: contactSubmission.id })
		.from(contactSubmission)
		.where(
			and(
				gt(contactSubmission.createdAt, new Date(Date.now() - REPEAT_WINDOW_MS)),
				eq(contactSubmission.email, s.email),
				eq(contactSubmission.name, s.name),
				eq(contactSubmission.message, s.message),
				// `is`, because either side can be null.
				sql`${contactSubmission.whereMet} is ${s.whereMet}`,
				sql`${contactSubmission.blockId} is ${s.blockId}`,
			),
		)
		.limit(1)
		// Better twice than lost.
		.catch(() => []);
	return found.length > 0;
}

/**
 * Email the admin about a submission. Never throws: returns false (after
 * logging and writing an audit entry for the admin) when email is not
 * configured or the send fails, so the caller decides what "delivered" means.
 */
async function notifyAdmin(
	settings: Record<string, string>,
	s: Submission,
	siteUrl: string,
): Promise<boolean> {
	const transport = resolveEmailTransport(settings);
	let reason = "Email delivery is not configured";
	if (transport) {
		// What the log says if a step throws. Only a send error's own words are used:
		// they name the status or the sender, while a database or rendering error can
		// hold the visitor's text.
		let failure = "Could not look up the notification address";
		let sending = false;
		try {
			const [admin] = await db.select({ email: user.email }).from(user).limit(1);
			if (admin?.email) {
				failure = "Failed to send notification email";
				const email = await renderContactEmail({
					name: s.name,
					email: s.email,
					message: s.message,
					whereMet: s.whereMet,
					blockTitle: s.blockTitle,
					siteUrl,
				});
				sending = true;
				await createResendEmailService(transport.apiKey, transport.from).send({
					to: admin.email,
					// Reply in a mail app answers the visitor.
					replyTo: s.email,
					...email,
				});
				return true;
			}
		} catch (error) {
			reason =
				sending && error instanceof Error
					? // The reason could repeat the reply address or the admin's own.
						error.message
							.replaceAll(s.email, "[visitor]")
							.replace(/[^\s@<>()"',;]+@[^\s@<>()"',;]+/g, "[address]")
					: failure;
		}
	}
	logContactFailure("email", reason);
	await logAudit("contact.email_failed", "contact", undefined, { reason });
	return false;
}

const FORM_CLOSED = "This form isn't accepting messages right now.";

export async function submitContact(
	input: ContactSubmissionInput,
	options: {
		headers: Headers;
		expectedOrigin: string;
		requireCaptcha?: boolean;
	},
) {
	const settings = await buildSettingsMap(CONTACT_SETTING_KEYS);
	if (settings.contact_form_enabled !== "true")
		throw new TRPCError({ code: "FORBIDDEN", message: FORM_CLOSED });
	if (input.website) return { success: true };
	// The name of the form is read here: a visitor could send any text as the name.
	const [form] = input.blockId
		? await db
				.select({ id: block.id, title: block.title })
				.from(block)
				.where(and(eq(block.id, input.blockId), eq(block.type, "connect")))
				.limit(1)
		: [];
	// A published static page can be older than the blocks table, so only the live page's form is checked.
	if (!options.requireCaptcha) {
		const [open] = await db
			.select({ type: block.type })
			.from(block)
			.where(
				and(
					eq(block.type, "connect"),
					// The form the message names, or any form when it names none that exists.
					form ? eq(block.id, form.id) : undefined,
					publicBlockWhere(new Date()),
				),
			)
			.limit(1);
		if (!open) throw new TRPCError({ code: "FORBIDDEN", message: FORM_CLOSED });
	}
	const provider = settings.captcha_provider;
	if (options.requireCaptcha && (!provider || provider === "none"))
		throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "CAPTCHA is misconfigured" });
	if (provider && provider !== "none") {
		const { ip } = requestMeta(options.headers);
		await verifyCaptcha({
			provider,
			secret: settings.captcha_secret_key || "",
			token: input.captchaToken,
			remoteip: ip || undefined,
			expectedHostname: expectedCaptchaHostname(options.expectedOrigin),
		});
	}
	const submission: Submission = {
		name: stripHtml(`${input.firstName} ${input.lastName}`),
		email: input.email,
		message: input.message ? stripHtml(input.message) : "",
		whereMet: optionalText(input.whereMet),
		blockId: form?.id ?? null,
		blockTitle: optionalText(form?.title ?? undefined),
	};
	const { wantDb, wantEmail } = resolveDeliveryMode(settings.contact_delivery);
	// With email only, a stored message is one whose email failed, so a repeat is tried again.
	if (wantDb && (await isRepeat(submission))) return { success: true };
	try {
		await reserveContactDelivery();
	} catch (error) {
		// Log only: an audit row per refusal would let anonymous callers grow audit_log.
		if (error instanceof TRPCError && error.code === "TOO_MANY_REQUESTS")
			logContactFailure("quota", "Daily contact limit reached; submission refused");
		throw error;
	}
	if (wantDb) await storeSubmission(submission);
	if (wantEmail) {
		const emailed = await notifyAdmin(settings, submission, options.expectedOrigin);
		if (!emailed && !wantDb) await storeSubmission(submission);
	}
	return { success: true };
}

// ─── Public Router ─────────────────────────────────────────────────────────
// These endpoints are unauthenticated — they power the public-facing link page.
// Because they're open to the internet, every input has strict .max() limits to
// prevent payload abuse, and CAPTCHA is enforced when configured. The write
// endpoints are rate limited per procedure (every call in a batch counts) by
// the tRPC guard in apps/server/src/index.ts.
//
// getPage: Assembles the full public page in one D1 round trip (profile,
//   blocks, social networks, public settings). Blocks are filtered by status
//   and schedule in SQL (publicBlockWhere) and by feature flags (e.g. contact
//   form blocks hidden when the form is off). Exposes the CAPTCHA provider and
//   public site key so the contact form can render the widget — never a secret.
//
// submitContact: Public form submission. CAPTCHA (Turnstile / reCAPTCHA /
//   hCaptcha) is verified server-side and fails closed. A hidden honeypot field
//   silently drops bots. Once a submission is saved, an email failure is logged
//   and audited instead of failing the visitor; in email-only mode a failed
//   send falls back to the Inbox so a lead is never dropped. When delivery keeps
//   messages in the Inbox, the same one again within REPEAT_WINDOW_MS is answered,
//   not taken twice.
//
// trackView/trackClick: Retired collectors. Keep explicit errors for old clients;
//   historical analytics remain readable through the protected analytics router.

export const publicRouter = router({
	getPage: publicProcedure.query(async () => {
		const now = new Date();
		const [profiles, pageBlocks, activeSocials, settingRows] = await db.batch([
			db.select({ name: user.name }).from(user).limit(1),
			db
				.select({
					id: block.id,
					type: block.type,
					title: block.title,
					url: block.url,
					icon: block.icon,
					embedType: block.embedType,
					embedUrl: block.embedUrl,
					position: block.position,
					config: block.config,
				})
				.from(block)
				.where(publicBlockWhere(now))
				// Ties (equal positions) need a stable order or they interleave.
				.orderBy(asc(block.position), asc(block.createdAt), asc(block.id)),
			// Active social networks — resolved against the icon catalog for
			// name/hex/svgPath. social.list is a protected procedure, so the public
			// page can't use it; this mirrors it for anonymous visitors (unknown
			// slugs are dropped).
			db
				.select()
				.from(socialNetwork)
				.where(eq(socialNetwork.isActive, true))
				// The static page's order too (freezeSource in ./publication).
				.orderBy(asc(socialNetwork.addedAt), asc(socialNetwork.slug)),
			settingsQuery(PUBLIC_PAGE_SETTING_KEYS),
		]);
		const profile = profiles[0];
		const settings = withoutSettingLogins(toSettingsMap(settingRows));

		const socialNetworks = activeSocials.flatMap((s) => {
			const brand = socialBrandMap.get(s.slug);
			if (!brand) return [];
			return [
				{
					slug: s.slug,
					name: brand.name,
					// Cleaned like a block's address below.
					url: withoutLogin(s.url),
					hex: brand.hex,
					svgPath: brand.svgPath,
				},
			];
		});

		// Hide blocks for disabled features
		const visibleBlocks = pageBlocks
			.filter((b) => isBlockFeatureEnabled(b.type, settings))
			.map((b) => ({
				...b,
				// An address saved before the rule can hold a password.
				url: b.url && withoutLogin(b.url),
				embedUrl: b.embedUrl && withoutLogin(b.embedUrl),
				config: publicBlockConfig(b.type, b.config),
			}));

		// Rows stored before the setting had a shape check may hold anything.
		let theme: z.infer<typeof publicThemeSchema> | null = null;
		try {
			const parsed = publicThemeSchema.safeParse(JSON.parse(settings.theme || "null"));
			if (parsed.success) theme = parsed.data;
		} catch {
			// Not JSON.
		}

		// The footer's contact card button shows only when /api/vcard (no block id)
		// has a card to serve: the first visible card if it has content, else the
		// global card. Same rule as resolvePublicVcard.
		const firstCard = visibleBlocks.find((b) => b.type === "vcard")?.config;
		const vcardDownloadAvailable =
			settings.vcard_enabled === "true" &&
			[firstCard, settings.vcard_data].some((card) => hasVcardContent(safeParseVcardData(card)));

		return {
			profile: profile ? resolvePublicProfile(settings, profile) : null,
			blocks: visibleBlocks,
			socialNetworks,
			theme,
			settings: resolvePublicPageSettings(settings, vcardDownloadAvailable),
		};
	}),

	// Connect With Me form — input limits prevent payload abuse from unauthenticated users.
	// `whereMet` is optional: the block's showWhereMet toggle decides whether
	// the form asks for it.
	submitContact: publicProcedure.input(contactSubmissionSchema).mutation(async ({ input, ctx }) => {
		return submitContact(input, { headers: ctx.headers, expectedOrigin: env.CORS_ORIGIN });
	}),

	trackView: publicProcedure
		.input(z.object({ referrer: z.string().max(2048).optional() }).optional())
		.mutation(() => {
			throw new TRPCError({
				code: "NOT_FOUND",
				message:
					"Profile analytics collection has been retired. Historical reports remain available.",
			});
		}),

	trackClick: publicProcedure
		.input(z.object({ blockId: z.string().max(100), referrer: z.string().max(2048).optional() }))
		.mutation(() => {
			throw new TRPCError({
				code: "NOT_FOUND",
				message:
					"Profile analytics collection has been retired. Historical reports remain available.",
			});
		}),

	hasUsers: publicProcedure.query(async () => {
		const [existingUser] = await db.select({ id: user.id }).from(user).limit(1);
		return { hasUsers: !!existingUser };
	}),

	getSetupStatus: publicProcedure.query(async () => {
		const [existingUser] = await db
			.select({ id: user.id, twoFactorEnabled: user.twoFactorEnabled })
			.from(user)
			.limit(1);

		const s = withoutSettingLogins(await buildSettingsMap(SETUP_STATUS_SETTING_KEYS));
		// Only the boolean is exposed — never the provider, key or sender.
		const emailConfigured = resolveEmailTransport(s) !== null;
		// Only the link or text in use is sent, so an unfinished draft of the other stays private.
		const ppMode: "text" | "url" = s.branding_pp_mode === "text" ? "text" : "url";
		const tosMode: "text" | "url" = s.branding_tos_mode === "text" ? "text" : "url";

		return {
			completed: !!existingUser,
			emailConfigured,
			// The auth layer silently refuses to mail a link while 2FA is on (a
			// link would skip the second factor) or when email can't be sent, so
			// the login page must not offer a button that can only say "check
			// your inbox".
			magicLinkEnabled:
				s.magic_link_enabled === "true" && emailConfigured && !existingUser?.twoFactorEnabled,
			branding: {
				logoUrl: s.branding_logo_url || null,
				siteName: filledText(s.branding_site_name),
				ppUrl: ppMode === "url" ? s.branding_pp_url || null : null,
				tosUrl: tosMode === "url" ? s.branding_tos_url || null : null,
				ppMode,
				ppText: ppMode === "text" ? filledText(s.branding_pp_text) : null,
				tosMode,
				tosText: tosMode === "text" ? filledText(s.branding_tos_text) : null,
			},
		};
	}),
});
