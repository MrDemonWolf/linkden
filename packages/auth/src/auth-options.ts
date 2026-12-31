// Env-free Better Auth configuration. index.ts builds the production instance
// from `createAuthOptions` with the D1 binding and the Worker env; the tests
// build theirs from the same factory with an in-memory libsql database, so the
// plugins, hooks and email flows they exercise are the ones production runs
// (index.ts pulls in cloudflare:workers + a live D1 binding, so it can't be
// imported there).

import { countLiveLinks, deleteLink } from "@linkden/db/live-links";
import { auditLog } from "@linkden/db/schema/audit-log";
import * as authSchema from "@linkden/db/schema/auth";
import { type AnySqliteDb, readSettings } from "@linkden/db/settings-read";
import { type ActionEmailProps, renderActionEmail, singleLine } from "@linkden/email";
import type { BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, formCsrfMiddleware } from "better-auth/api";
import { magicLink, twoFactor } from "better-auth/plugins";
// Type-only: Better Auth's plugin types expose zod schemas, so the declaration
// emit of createAuthOptions (and anything inferred from it) must be able to name
// `zod/v4/core` through this package's own dependency (TS2883 otherwise).
import type {} from "zod/v4/core";
import { devLoginPlugin, isDevLoginEnabled } from "./dev-login";
import { localHttpURL } from "./local-url";

/**
 * Web and API share one origin in production (API is routed under the site
 * domain), so host-only cookies are enough. A split-origin deploy would need
 * crossSubDomainCookies with a shared parent domain.
 */
export function cookieAttributes(baseURL: string | undefined) {
	return {
		sameSite: "lax",
		secure: !!baseURL?.startsWith("https"),
		httpOnly: true,
	} as const;
}

export const MIN_AUTH_SECRET_LENGTH = 32;

/**
 * Better Auth's built-in fallback secret. It is public (in Better Auth's
 * source), so it must never sign anything. Mirrored by
 * BETTER_AUTH_DEFAULT_SECRET in packages/infra/deploy-config.ts.
 */
export const BETTER_AUTH_DEFAULT_SECRET = "better-auth-secret-12345678901234567890";

// Values that must never sign production cookies: Better Auth's built-in
// fallback and the placeholders from our own docs/CI.
const PLACEHOLDER_SECRETS = new Set([
	BETTER_AUTH_DEFAULT_SECRET,
	"your-secret-key-here",
	"your-secret-here",
	"your-generated-secret",
	"ci-placeholder-secret-for-build",
]);

/**
 * Why BETTER_AUTH_SECRET can't be used, or null when it can. Pure (never
 * throws). Better Auth silently falls back to its public default secret when
 * the value is empty and only refuses that when NODE_ENV === "production"
 * (never true on Workers), so this check is ours. A plain-http loopback base
 * URL (`bun dev`) only needs a non-empty value, so the .env.example
 * placeholder still works locally.
 */
export function authSecretProblem(
	secret: string | undefined,
	baseURL: string | undefined,
): string | null {
	const value = secret?.trim() ?? "";
	if (!value) {
		return "BETTER_AUTH_SECRET is not set. Generate one with `openssl rand -base64 32`.";
	}
	if (localHttpURL(baseURL)) return null;
	if (value.length < MIN_AUTH_SECRET_LENGTH || PLACEHOLDER_SECRETS.has(value)) {
		return `BETTER_AUTH_SECRET must be a random value of at least ${MIN_AUTH_SECRET_LENGTH} characters (not a placeholder). Generate one with \`openssl rand -base64 32\`.`;
	}
	return null;
}

/**
 * The trimmed secret, or throws with authSecretProblem's reason. For callers
 * that must fail closed on the spot (tests, scripts); the Worker instead
 * leaves `auth` unconstructed (see index.ts) so /api/health stays up.
 */
export function resolveAuthSecret(secret: string | undefined, baseURL: string | undefined): string {
	const problem = authSecretProblem(secret, baseURL);
	if (problem) throw new Error(problem);
	return secret?.trim() ?? "";
}

/** Magic links live this long; the email copy quotes it. */
export const MAGIC_LINK_EXPIRES_IN_SECONDS = 10 * 60;

/** Password reset links live this long; the email copy quotes it. */
export const PASSWORD_RESET_EXPIRES_IN_SECONDS = 60 * 60;

/**
 * No further link of a kind is made while this many still work, so a stranger who knows the admin's
 * address can't flood the mailbox. It does not protect the mail allowance, which contact notices
 * share: up to 96 reset links and 576 sign-in links a day still go out. Counting links that ran out
 * would, but it could leave the admin without a link that works.
 */
const MAX_LIVE_LINKS = 4;

/** Room for the return addresses in a sign-in link, as encoded there. Ours need under 300. */
const MAX_RETURN_ADDRESS_LENGTH = 2000;

/** A link's lifetime in words: 600 is "10 minutes", 3600 is "1 hour". */
function lifetime(seconds: number): string {
	const minutes = seconds / 60;
	const [count, unit] = minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
	return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** What the activity log calls a changed account, by the request that changed it. */
const ACCOUNT_CHANGES = new Map([
	["/change-password", "account.password-change"],
	["/reset-password", "account.password-reset"],
	["/verify-email", "account.email-change"],
	["/two-factor/verify-totp", "account.two-factor-on"],
	["/two-factor/disable", "account.two-factor-off"],
]);

export const EMAIL_NOT_CONFIGURED_MESSAGE =
	"Email isn't set up yet. Add a Resend API key under Settings, Email.";

export type AuthEmail = { to: string; subject: string; html: string; text: string };

type EndpointContext = NonNullable<Parameters<Parameters<typeof magicLink>[0]["sendMagicLink"]>[1]>;

export interface AuthOptionsDeps {
	/** Drizzle instance: D1 in the Worker, in-memory libsql in tests. */
	db: AnySqliteDb;
	/** Already validated with `resolveAuthSecret`. */
	secret: string;
	baseURL: string;
	trustedOrigins?: string[];
	/** Raw DEV_LOGIN binding; see `isDevLoginEnabled`. */
	devLogin?: string;
	/** Optional runtime mode; a present non-development value disables dev login. */
	nodeEnv?: string;
	/**
	 * Deliver an auth email. Throws when it is not sent, also when email is not set up: the
	 * unsent link is then taken back. Password reset and magic link answer the same either way.
	 */
	sendEmail: (email: AuthEmail) => Promise<void>;
	/** Whether auth email can be delivered at all (Resend provider, API key and sender set). */
	isEmailConfigured: () => Promise<boolean>;
	/**
	 * Keep work going after the answer (waitUntil on Workers). Without it auth emails are awaited,
	 * and the wait tells a stranger which address is the admin's.
	 */
	runInBackground?: (work: Promise<unknown>) => void;
}

/**
 * The new address's link, landing on the page that says the change is done. Better
 * Auth copies the first link's return address, `/admin/login?email-change=next`.
 */
function lastStepURL(url: string): string {
	const link = new URL(url);
	const callback = link.searchParams.get("callbackURL");
	if (callback) {
		link.searchParams.set(
			"callbackURL",
			callback.replace(/([?&]email-change=)next(?=&|#|$)/, "$1done"),
		);
	}
	return link.toString();
}

/**
 * Who may receive a magic link: the single admin, and only while 2FA is off.
 * A magic link is a complete sign-in on its own (Better Auth's 2FA hook only
 * guards password sign-in), so with 2FA on it would skip the second factor.
 */
async function isMagicLinkRecipient(ctx: EndpointContext, email: string): Promise<boolean> {
	const found = await ctx.context.internalAdapter.findUserByEmail(email.toLowerCase());
	if (!found) return false;
	return !(found.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled;
}

/**
 * Magic link is off unless `magic_link_enabled` is exactly "true" (the same
 * predicate as the server's route gate and the login page).
 */
async function assertMagicLinkEnabled(db: AnySqliteDb): Promise<void> {
	const { magic_link_enabled } = await readSettings(db, ["magic_link_enabled"]);
	if (magic_link_enabled !== "true") {
		throw new APIError("FORBIDDEN", { message: "Email sign-in links are off" });
	}
}

/** How Better Auth hashes what it stores. A test fails if that ever changes. */
async function storedHash(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return btoa(String.fromCharCode(...new Uint8Array(digest)))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");
}

const withoutValues = (text: string) => text.split("\nparams:")[0];

/**
 * Drizzle's error message repeats the bound values (tokens, IP addresses, emails), and Better
 * Auth prints errors whole. One JSON line without them, like the Worker's own `logError`.
 */
function logAuthProblem(level: string, message: unknown, ...details: unknown[]) {
	const error = [message, ...details].find((value) => value instanceof Error);
	const line = JSON.stringify({
		level,
		path: "better-auth",
		note: typeof message === "string" ? withoutValues(message) : undefined,
		message: error && withoutValues(error.message),
		cause: error?.cause instanceof Error ? withoutValues(error.cause.message) : undefined,
	});
	if (level === "error") console.error(line);
	else console.warn(line);
}

export function createAuthOptions(deps: AuthOptionsDeps) {
	const { db } = deps;
	/** Whether the email was sent. */
	const sendActionEmail = async (to: string, subject: string, content: ActionEmailProps) => {
		try {
			await deps.sendEmail({ to, subject, ...(await renderActionEmail(content)) });
			return true;
		} catch (error) {
			// Only the admin's address gets this far, so a failed send must not change the
			// answer: log it and say what everyone hears. The provider's reason may repeat an
			// address, so addresses and the link are cut from it.
			const reason = (error instanceof Error ? error.message : "unknown error")
				.replaceAll(content.url, "[link]")
				.replace(/[^\s@<>()"',;]+@[^\s@<>()"',;]+/g, "[address]");
			console.error(`Auth email "${subject}" not sent: ${reason}`);
			return false;
		}
	};
	/**
	 * Mails a counted link. One that was not sent is taken back, or four failed sends would keep
	 * the owner without a link until they run out. After a timeout the email may still arrive with
	 * a dead link: the owner can ask again at once.
	 */
	const sendCountedLink = async (
		identifier: string,
		...email: Parameters<typeof sendActionEmail>
	) => {
		if (await sendActionEmail(...email)) return;
		await deleteLink(db, identifier).catch(() =>
			console.warn("An unsent link was not removed and counts until it runs out"),
		);
	};
	/**
	 * Ask before the link is stored, never after: a stored link that was not mailed would count
	 * too, and a stranger could keep the admin without a link. A failed count holds nothing back.
	 * shortcut: requests at the same moment can each count before the others store, so a burst may
	 * pass four (RL_SIGNIN caps it); count inside the insert if that ever matters.
	 */
	const enoughLinks = async (kind: Parameters<typeof countLiveLinks>[1]) => {
		const live = await countLiveLinks(db, kind).catch(() => 0);
		if (live < MAX_LIVE_LINKS) return false;
		console.warn(`Auth email not sent: ${live} earlier links still work`);
		return true;
	};
	const magicLinkPlugin = magicLink({
		// Single admin: never create an account from a magic link.
		disableSignUp: true,
		// A copy of the database holds no link that works.
		storeToken: "hashed",
		expiresIn: MAGIC_LINK_EXPIRES_IN_SECONDS,
		sendMagicLink: async ({ email, url, token }, ctx) => {
			// Belt and braces: the before-hook already refused a disabled feature
			// and answered for anyone else.
			await assertMagicLinkEnabled(db);
			if (!ctx || !(await isMagicLinkRecipient(ctx, email))) return;
			const identifier = `magic-link:${await storedHash(token)}`;
			const sending = sendCountedLink(identifier, email, "Your LinkDen sign-in link", {
				heading: "Sign in to LinkDen",
				body: `This link works once, for ${lifetime(MAGIC_LINK_EXPIRES_IN_SECONDS)}.`,
				actionLabel: "Sign in",
				url,
				note: "Didn't ask for this? You can ignore it. Don't share this link. Anyone who has it can sign in.",
			});
			// The plugin awaits this function, so the send is handed over here.
			if (deps.runInBackground) deps.runInBackground(sending);
			else await sending;
		},
	});

	/** Runs after the user or the password was written. No address in it; a failed entry stops nothing. */
	const logAccountChange = async (path: string | undefined) => {
		const action = ACCOUNT_CHANGES.get(path ?? "");
		if (!action) return;
		try {
			await db
				.insert(auditLog)
				.values({ id: crypto.randomUUID(), action, resourceType: "account" });
		} catch {
			console.warn("[audit] Failed to write audit log for action:", action);
		}
	};

	return {
		database: drizzleAdapter(db, {
			provider: "sqlite",
			schema: authSchema,
		}),
		trustedOrigins: deps.trustedOrigins,
		emailAndPassword: {
			enabled: true,
			// A reset is what the owner does after suspecting compromise: end
			// every existing session, not only future ones.
			revokeSessionsOnPasswordReset: true,
			resetPasswordTokenExpiresIn: PASSWORD_RESET_EXPIRES_IN_SECONDS,
			sendResetPassword: async ({ user, url, token }) => {
				// Unconfigured email stays silent here: the endpoint must answer the
				// same for known and unknown addresses (no account enumeration).
				const identifier = await storedHash(`reset-password:${token}`);
				await sendCountedLink(identifier, user.email, "Reset your LinkDen password", {
					heading: "Set a new password",
					body: `This link works once, for ${lifetime(PASSWORD_RESET_EXPIRES_IN_SECONDS)}. Setting a new password signs you out everywhere.`,
					actionLabel: "Set a new password",
					url,
					note: "Didn't ask for this? Ignore it and your password stays the same.",
				});
			},
		},
		// Only the change-email flow reaches this: sign-up/sign-in never send
		// verification mail (sendOnSignUp / requireEmailVerification are off) and
		// the admin is created verified (databaseHooks below). Step 2 of 2: the
		// link that actually switches the address goes to the NEW mailbox.
		emailVerification: {
			sendVerificationEmail: async ({ user, url }) => {
				await sendActionEmail(user.email, "Finish changing your LinkDen email", {
					heading: "Confirm your new sign-in email",
					body: "This is the last step. After it, you sign in to LinkDen with this address.",
					actionLabel: "Use this email",
					url: lastStepURL(url),
					note: "Don't know what this is? Ignore it and nothing changes.",
				});
			},
		},
		user: {
			changeEmail: {
				enabled: true,
				// Step 1 of 2: confirm from the CURRENT address, so a hijacked session
				// alone cannot move the account to an attacker's mailbox.
				sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
					await sendActionEmail(user.email, "Did you ask to change your LinkDen email?", {
						heading: "Is this change yours?",
						body: `Someone using your LinkDen account asked to change the sign-in email to ${singleLine(newEmail)}. If that was you, send a second link to that address. Your email changes only when you open the second link.`,
						actionLabel: "Send the second link",
						url,
						note: "Wasn't you? Don't use this link. Sign in and change your password now.",
						noteFirst: true,
					});
				},
			},
		},
		databaseHooks: {
			account: { update: { after: (_account, ctx) => logAccountChange(ctx?.path) } },
			user: {
				update: { after: (_user, ctx) => logAccountChange(ctx?.path) },
				create: {
					// The single admin signs up through the setup wizard with no
					// verification email. Left unverified, Better Auth's magic-link
					// verify would treat the account as unproven and delete its password
					// and sessions on first use. Sign-up is closed after the first user
					// (server middleware + the 0007 DB trigger), so this only ever
					// applies to the admin.
					before: async (user) => ({ data: { ...user, emailVerified: true } }),
				},
			},
			verification: {
				create: {
					// Better Auth answers a refused reset link like an unknown address.
					before: async (link, ctx) => {
						if (ctx?.path !== "/request-password-reset") return;
						if (await enoughLinks({ resetFor: link.value })) return false;
					},
				},
			},
			session: {
				create: {
					// Backstop for magic links issued before 2FA was turned on and
					// signed-out change-email links: neither may skip the second factor.
					before: async (session, ctx) => {
						if (ctx?.path !== "/magic-link/verify" && ctx?.path !== "/verify-email") return;
						const found = await ctx.context.internalAdapter.findUserById(session.userId);
						if ((found as { twoFactorEnabled?: boolean | null } | null)?.twoFactorEnabled) {
							return false;
						}
					},
				},
			},
		},
		// Reset tokens are stored hashed too. Only those: magicLink already hashes its own.
		verification: {
			storeIdentifier: { default: "plain", overrides: { "reset-password:": "hashed" } },
		},
		// No `session.cookieCache`: every read checks the session table, so a revoked
		// session stops working at once.
		secret: deps.secret,
		baseURL: deps.baseURL,
		// Better Auth only turns its limiter on when NODE_ENV === "production",
		// which Workers never set. Enable it explicitly: it adds per-route limits
		// (2FA verify, sign-in, change-email) on top of the Cloudflare RL bindings.
		rateLimit: { enabled: true },
		// It tells whoever holds a session whether a password is right. Only danger.resetEverything
		// needs it, through auth.api, which this list does not touch.
		disabledPaths: ["/verify-password"],
		// No `level` needed: without `onAPIError.throw`, one would make Better Auth's own logger print API error messages.
		logger: { log: logAuthProblem },
		// The Worker's error handler logs what is thrown, without values. Better Auth's router
		// would print the whole error.
		onAPIError: { throw: true },
		advanced: {
			// Better Auth sends the reset and change-email messages through this, after the answer.
			...(deps.runInBackground && { backgroundTasks: { handler: deps.runInBackground } }),
			// On Cloudflare Workers the real client IP is in cf-connecting-ip; the
			// default x-forwarded-for is client-spoofable. Point Better Auth's IP
			// resolution (used for rate-limit / security features) at the trusted header.
			ipAddress: {
				ipAddressHeaders: ["cf-connecting-ip"],
			},
			defaultCookieAttributes: cookieAttributes(deps.baseURL),
		},
		hooks: {
			before: createAuthMiddleware(async (ctx) => {
				// Better Auth runs the change-email senders as background tasks and
				// swallows their errors, so an unconfigured mailer would still answer
				// "sent". The admin started this flow (no enumeration risk): say so.
				if (ctx.path === "/change-email") {
					if (!(await deps.isEmailConfigured())) {
						throw new APIError("BAD_REQUEST", { message: EMAIL_NOT_CONFIGURED_MESSAGE });
					}
					return;
				}
				// A password change always signs every other device out, whatever the
				// request asks for.
				if (ctx.path === "/change-password" && ctx.body && typeof ctx.body === "object") {
					return { context: { body: { ...ctx.body, revokeOtherSessions: true } } };
				}
				// Whoever asks picks the return address, so ours replaces it: four mailed links that
				// lead nowhere would use up MAX_LIVE_LINKS and keep the owner out.
				if (ctx.path === "/request-password-reset" && ctx.body && typeof ctx.body === "object") {
					const page = new URL("/admin/reset-password", deps.trustedOrigins?.[0] || deps.baseURL);
					return { context: { body: { ...ctx.body, redirectTo: page.href } } };
				}
				// Runs before the magic-link endpoint stores a verification token, so a
				// disabled feature or a stranger's address never creates a row or an
				// email (the endpoint would otherwise mail any address it is given).
				if (ctx.path !== "/sign-in/magic-link") return;
				await assertMagicLinkEnabled(db);
				// Depends only on configuration, so it reveals nothing about accounts.
				// Without it the flag-on, key-removed case would answer "link sent".
				if (!(await deps.isEmailConfigured())) {
					throw new APIError("BAD_REQUEST", { message: EMAIL_NOT_CONFIGURED_MESSAGE });
				}
				// The endpoint's own request checks, run here for every address: a stranger
				// is answered below without reaching the endpoint, so a check that only ran
				// there would reject the admin's address alone.
				await formCsrfMiddleware(ctx);
				const body = magicLinkPlugin.endpoints.signInMagicLink.options.body.safeParse(ctx.body);
				// A link too long to open would still count toward MAX_LIVE_LINKS.
				const returnAddresses = new URLSearchParams({
					callbackURL: body.data?.callbackURL ?? "",
					newUserCallbackURL: body.data?.newUserCallbackURL ?? "",
					errorCallbackURL: body.data?.errorCallbackURL ?? "",
				}).toString();
				if (!body.success || returnAddresses.length > MAX_RETURN_ADDRESS_LENGTH) {
					throw new APIError("BAD_REQUEST", {
						message: "Check the email address and try again.",
						code: "VALIDATION_ERROR",
					});
				}
				if (
					!(await isMagicLinkRecipient(ctx, body.data.email)) ||
					(await enoughLinks("magic-link"))
				) {
					// Same answer as a real send: don't reveal which address is the admin's.
					return ctx.json({ status: true });
				}
			}),
		},
		plugins: [
			// DEV ONLY: the bypass-login endpoint (POST /api/auth/dev-login) exists only
			// when DEV_LOGIN === "true" AND the base URL is local http. Otherwise the
			// plugin is unregistered and the route 404s.
			...(isDevLoginEnabled(deps.devLogin, deps.baseURL, deps.nodeEnv) ? [devLoginPlugin()] : []),
			// Enabling stores an unverified secret; `twoFactorEnabled` only flips
			// after the first TOTP code verifies, so a half-finished setup can't
			// lock the admin out. The login page answers `twoFactorRedirect` with
			// the TOTP / backup-code step. Guessing is capped twice: Better Auth
			// ends a sign-in challenge after 5 wrong codes, and the lockout below
			// refuses every challenge for an hour after 5 consecutive failures, so
			// a stolen password buys ~120 TOTP guesses a day, not thousands.
			twoFactor({
				issuer: "LinkDen",
				accountLockout: { enabled: true, maxFailedAttempts: 5, durationSeconds: 3600 },
			}),
			magicLinkPlugin,
		],
	} satisfies BetterAuthOptions;
}
