# packages/validators agent instructions

Read the [root guidance](../../AGENTS.md) first. This file applies to `packages/validators/` and its descendants.

Keep framework-neutral contracts here. Consumers in [API procedures](../api/AGENTS.md), [web rendering](../../apps/web/AGENTS.md) and [static publication](../../apps/public/AGENTS.md) must share these contracts rather than maintaining parallel key lists.

- **Canonical settings registry.** `packages/validators/src/settings-registry.ts`
  is the single source for each key's sanitizer kind (`text`/`url`/`color`/`css`/
  `timezone`/`emailFrom`/`apiKey`/`boolean`/`enum` + `values`/`opaque`), max length,
  secret/mask, and backup policy. Every text/opaque key declares a `maxLength`;
  `*_enabled` flags are `boolean` (only `"true"`/`"false"`); preset/mode keys are
  `enum` with exported value lists (`THEME_PRESET_NAMES`, `BANNER_PRESET_IDS`,
  `CAPTCHA_PROVIDERS`, …) that parity tests pin to the UI catalogues. Opaque keys may declare
  `validate` (theme, vcard_data, consent_categories, wallet field/location JSON, relevant date, signing
  material). `sanitizeSetting` (`packages/api/src/utils/sanitize-setting.ts`) rejects with `BAD_REQUEST`. Settings/wallet/vcard/backup routers
  all write through it — don't add drifting key lists. Public reads use
  `PUBLIC_PAGE_SETTING_KEYS` (never secret rows); packages that can't import the api utils use
  `readSettings` from `@linkden/db/settings-read`.
  Explicit magic-link enablement uses `assertMagicLinkAllowed` in the shared API settings
  utility for scalar/bulk saves and backup imports. It checks the resulting email transport
  and 2FA state; a replace restore keeps the secrets and
  `email_provider`, and removes `email_from` when the file has none. A rejected
  enablement is skipped during restore, while a database failure aborts the operation.
  `assertEmailSwitchAllowed` (same file, scalar and bulk saves) refuses a change to a service
  whose key (Cloudflare has none) or from address is missing after the save. A save that names Resend needs its
  `email_api_key` in the same save, also when Resend is saved already: the stored one can be an older
  service's, and another save can change the service after any read. Keep that check free of reads. A restore does not run it: a
  service named in the file wins, so email can stop until its key is added, and a file that names
  Resend makes an old `email_api_key` count as a Resend key.

- **CAPTCHA origins.** `src/captcha-origins.ts` lists each provider's CSP origins for both the Next policy (`apps/web/next.config.ts`) and the static policy (`apps/public/security.ts`). Keep it free of zod and other imports: the Next config loads it.

- **Files without imports.** `src/upload-path.ts` holds `UPLOADED_IMAGE_PATH`, the shape of a stored upload, and the public page loads it in the browser (`primitives.ts` exports it again for code that already uses zod). `src/retention.ts` holds the retention windows, `NIGHTLY_COPY_DAYS` and `DAILY_JOB_HOUR_UTC`, and `packages/infra` loads it under Node type stripping. Keep both free of imports.

- **zod does not ask for eval.** `src/zod-config.ts` sets zod's `jitless`. Unasked, zod tries `new Function("")` once, when the first object schema is built, and a Content-Security-Policy without `unsafe-eval` reports the refusal on every editor page. Every file that builds an object schema imports it, or a file that does (`primitives.ts`, `consent-schema.ts`): `src/__tests__/zod-config.test.ts` holds that, and `e2e/smoke.spec.ts` the sign-in page of the built app.

- **One rule for a block's web address.** `webAddressProblem` and `WEB_ADDRESS_TEXT` in `src/primitives.ts` say why an address typed now can't be a block's link; `withoutLogin` gives the address visitors may see, also in the contact card file. Never put the rule in a schema: stored rows, backups and readiness read through `httpUrlSchema`, and a stricter one would drop saved links.

## Settings Key Groups

All settings stored as key-value in `site_settings` table. Per-key metadata (whitelist, sanitizer kind, max length, secret/mask, backup policy) is centralized in `packages/validators/src/settings-registry.ts` — the settings/wallet/vcard/backup routers all derive from it. Add new keys there, not in ad-hoc lists.
- **Profile:** `profile_name`, `bio`, `avatar_url`, `verified_badge`
- **Appearance:** `page_layout`, `theme_preset`, `theme`, `custom_primary/secondary/accent/background`, `custom_css`, `banner_*`, `social_icon_shape`. `theme_preset` takes the offered themes and, under "legacy", the ids of themes no longer offered: saved pages and backups still name them, so never remove one (the parity test compares both lists with `packages/ui`)
- **SEO:** `seo_title` (max 100), `seo_description` (max 250), `seo_og_image`, `seo_og_mode`, `seo_og_template`, `site_language`. Defaults for an unset mode and template come from `resolveOgImageSettings`, title and description fallbacks from `resolvePageMetadata` (both in `public-settings.ts`)
- **Branding:** `branding_enabled`, `branding_text`, `branding_link`, `branding_logo_url`, `branding_favicon_url`, `branding_site_name`, `branding_pp_url`, `branding_tos_url`, `admin_branding_enabled`
- **Features:** `wallet_pass_enabled`, `vcard_enabled`, `vcard_data`, `contact_form_enabled`, `mapkit_enabled`, `mapkit_token`
- **Auth/CAPTCHA:** `magic_link_enabled` (can't be turned on without email or while 2FA is on; the settings router rejects it too), `captcha_provider`, `captcha_site_key`, `captcha_secret_key`
- **Email:** `email_provider` (`resend`, `brevo` or `cloudflare`; unset = Resend; `sendgrid`, `mailgun`, `smtp` and `none` stay valid for old rows and never send), `email_api_key` (the Resend key), `brevo_api_key`, `email_from`, `contact_delivery` (`database` / `email` / `both`; a failed or unconfigured email send falls back to the Inbox and is audited as `contact.email_failed`). One key name per service (`EMAIL_KEY_SETTINGS` in `packages/email/src/transport.ts`): a key is never read for another service, and Cloudflare has none. `sanitizeSetting` trims every `apiKey` value, so a key of only spaces is no key. Sending follows [API guidance](../api/AGENTS.md).
- **System:** `default_color_mode`, `timezone` (historical analytics API day buckets; unset = UTC; Inbox timestamps use the same preference), `consent_banner_enabled`, `consent_banner_text`, `consent_categories`
