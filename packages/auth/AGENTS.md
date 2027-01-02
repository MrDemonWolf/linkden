# packages/auth agent instructions

Read the [root guidance](../../AGENTS.md) first. This file applies to `packages/auth/` and its descendants.

The single-admin constraint is owned by [the database](../db/AGENTS.md). Login UI and proxy behavior follow [web guidance](../../apps/web/AGENTS.md); ingress limits follow [server guidance](../../apps/server/AGENTS.md).

- **Auth options live in `createAuthOptions`** (`packages/auth/src/auth-options.ts`); never
  configure `betterAuth` inline in `index.ts` (it only wires env, D1, the email
  service and secret validation). Tests build instances from the same factory.
  - `BETTER_AUTH_SECRET` fails closed: empty, or (on any non-loopback `BETTER_AUTH_URL`) under
    32 characters / a placeholder → Better Auth is never built, `/api/auth/*`, `/trpc/*`,
    `/api/upload`, `/api/admin/*` answer 503 and `/api/health` reports `auth: "misconfigured"`.
  - The admin is created with `emailVerified = true` (magic-link verify would otherwise wipe the
    password and sessions; migration 0009 backfills existing installs).
  - 2FA (`twoFactor({ issuer: "LinkDen" })`, table `two_factor`, migration 0008): enabled only
    after the first TOTP code verifies; password sign-in then returns `twoFactorRedirect` and the
    login page asks for the TOTP or a backup code. Never ship a 2FA path without the login step.
    Guessing is capped: Better Auth ends a challenge after 5 wrong codes and `accountLockout`
    (5 consecutive failures → 1h) is set explicitly; a test fails if the lockout is turned off.
  - Magic link: single admin only, refused while 2FA is on, `disableSignUp`, 10-minute expiry,
    enabled-gate in a before-hook (403 before any token is stored), unknown addresses get the same
    `{status:true}` with nothing stored or sent, and a failed send to the admin is logged and
    still answers `{status:true}`. The hook runs the endpoint's own CSRF and body checks for every
    address first, so a malformed request can't single out the admin's either. The server also 403s both
    `/api/auth/sign-in/magic-link` and `/api/auth/magic-link/*` unless `magic_link_enabled` is
    exactly `"true"`.
  - Auth emails are sent after the answer (`runInBackground`, `waitUntil` in the Worker). Never
    await a send in a request a stranger can make: the wait would show which address is the admin's.
  - No new link while four of a kind are live (`countLiveLinks` in `packages/db/src/live-links.ts`): counted
    before the link is stored, never inside `sendResetPassword` or `sendMagicLink`. The answer stays the same.
    Requests at the same moment can pass four. A link whose email fails is deleted (`deleteLink`), so it does not count.
    Every counted link must work for the owner: a reset link always opens `/admin/reset-password`,
    whatever `redirectTo` the request names, and a sign-in link too long to open is refused.
  - `/verify-password` is in `disabledPaths`: over HTTP it would let a session test passwords.
    `danger.resetEverything` calls it through `auth.api`.
  - Password, email and two-factor changes are written to `audit_log` by the `update` hooks in
    `databaseHooks`, by request path (`ACCOUNT_CHANGES`). An address that only starts a change,
    such as `/change-email`, does not belong there.
  - Change email is two-step (confirm from the current address, then verify the new one) and
    returns 400 when email is not set up (`resolveEmailTransport`). The second link changes the
    address whoever opens it and signs nobody in (Better Auth 1.7; `change-email.test.ts` pins it with 2FA on and
    off). `databaseHooks.session.create` stays as a backstop: with 2FA on, `/verify-email` and a
    magic link issued before 2FA cannot create a session. Password reset revokes every session, and a password
    change always revokes every other one (before-hook).
  - There is no session cookie cache, so a revoked session stops working on its next read; a test
    in `cookie-config.test.ts` guards this. Magic-link and password reset tokens are stored hashed.
  - Better Auth's logs go through `logAuthProblem`, which cuts Drizzle's bound values, and
    `onAPIError.throw` hands an unexpected error to the Worker's `app.onError`. Keep both;
    `magic-link.test.ts` guards them. `logger.level` is not needed: without `onAPIError.throw`,
    setting it would make Better Auth's own logger print API error messages past `logAuthProblem`.
  - `DEV_LOGIN` needs `DEV_LOGIN="true"` AND a strict plain-HTTP loopback `BETTER_AUTH_URL`; an explicit non-development runtime mode disables it. Request URL and Host must agree and stay local, as must Origin/Referer and any proxy metadata. Edge/tunnel headers cannot establish trust. Better Auth's first-login CSRF middleware validates Origin/Fetch Metadata even without a session cookie. Never bound by Alchemy; keep local listeners on loopback. The login button and setup test prefill also require a local development page, even when the public feature flag is set.
  - The account dev login makes (`dev@localhost`) has no password and no credential account, and `bun reset:password` refuses its address. To try a password, two-factor or reset flow by hand, make the account on `/admin/setup` of an empty database instead.
