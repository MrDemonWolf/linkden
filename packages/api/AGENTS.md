# packages/api agent instructions

Read the [root guidance](../../AGENTS.md) first. This file applies to `packages/api/` and its descendants.

Read [validator guidance](../validators/AGENTS.md) for accepted settings and public contracts, [database guidance](../db/AGENTS.md) for writes and tests, and [server guidance](../../apps/server/AGENTS.md) for transport limits. Publication procedures also follow [apps/public](../../apps/public/AGENTS.md).

- **Atomic multi-writes.** Backup import, block reorder/undo-insert, bulk settings, wallet
  config, retention prune, and danger resets run in a single `db.batch([...])` via
  `runBatch`/`settingUpsertStmt` (`packages/api/src/utils/settings.ts`). Never
  reintroduce sequential-await write loops. `danger.resetEverything` derives its table list from
  every `SQLiteTable` in `@linkden/db/schema` (user last), so new tables are wiped automatically.

- **Profile collection is retired.** `public.trackView` and `public.trackClick` reject bounded legacy payloads with NOT_FOUND. The public page and its buttons send no collection calls, and the admin shortcut performs no session probe. Historical tables and protected read queries remain available. `requestMeta` still derives transient security metadata from Cloudflare headers; no new analytics identities or event rows are stored. Better Auth IP header = `cf-connecting-ip`.

- **CAPTCHA** (`packages/api/src/utils/captcha.ts`): provider enum (`turnstile` / `recaptcha` v2
  checkbox / `hcaptcha`), fails closed (empty secret = misconfigured), times out, sends
  `remoteip`, requires hostname === the `CORS_ORIGIN` hostname whenever it is set (fails closed
  if unparseable), always requires action `contact` for Turnstile, and for reCAPTCHA v3 (score
  present) action `contact` + score ≥ 0.5. `getPage` exposes `captchaProvider` + `captchaSiteKey`
  only; the public contact form renders the widget (`components/public/captcha-widget.tsx`) and
  the CSP in `apps/web/next.config.ts` (`contentSecurityPolicy()`) allows the provider origins.

- **Publication preflight and failures.** `freezeSource` refuses content the static renderer would reject (custom CSS; empty vCard block; contact form without CAPTCHA, or in split mode without `PUBLIC_CONTACT_URL`) with specific PRECONDITION_FAILED text before a request is queued; `publication.status` then adds `contentBlocked: true`, which the state pill shows as "Needs changes" instead of "Publishing off". Content failures found only in CI are stored as `content_*` codes; `PUBLICATION_CONTENT_FAILURES` (`@linkden/db/publication`) holds their owner text and `publication.status` returns it as `failureMessage`. Keep the mapping in `apps/public/publish.ts` in step with renderer error messages (tested).

- **Daily contact cap.** `submitContact` logs one `stage: "quota"` line per refused submission and writes no audit row, so anonymous callers cannot grow `audit_log`.

## vCard

- `resolvePublicVcard()` (`packages/api/src/routers/vcard.ts`) is the single source for `GET /api/vcard`: `?block=<id>` → that block's card (vCard block button), else the first visible vCard block in its schedule window, else the global `vcard_data` (Design → Branding). Reads only `vcard_enabled` + `vcard_data`. Output is escaped vCard 3.0 and always has an `N` line.
