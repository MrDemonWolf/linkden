# apps/server agent instructions

Read the [root guidance](../../AGENTS.md) first. This file applies to `apps/server/` and its descendants.

Read [auth guidance](../../packages/auth/AGENTS.md) for authentication, [API guidance](../../packages/api/AGENTS.md) for procedures, and [deployment guidance](../../packages/infra/AGENTS.md) for bindings or routing. Public contact publication follows [apps/public](../public/AGENTS.md).

- **Rate limits apply per call, not per URL.** Cloudflare RL bindings: `RL_AUTH` 10/60s,
  `RL_STRICT` 5/60s (`/api/auth/change-password` too, without a shared bucket, which a stranger
  could fill), `RL_UPLOAD` 20/60s, `RL_PUBLIC` 60/60s, `RL_SIGNIN` 30/60s (constant keys
  `global:sign-in` / `global:two-factor` / `global:password-reset`), `RL_OG` 10/60s on the web
  worker. Server and OG share `@linkden/validators/rate-limit`, which collapses IPv6 to /64. A Hono `/trpc/*` middleware parses
  the batch like tRPC does and spends one token per `public.submitContact` (RL_AUTH) /
  `trackView` / `trackClick` (RL_PUBLIC) / `danger.resetEverything` (RL_STRICT, because it checks the
  current password and `auth.api` has no limit of its own) / `settings.sendTestEmail` (RL_STRICT, because every call
  sends an email) call; batches are capped at 20
  (`maxBatchSize`, keep ≥ the web client's `maxItems`) and oversize/undecodable batches get 400. `packages/api` must not add
  a second limiter on the same bindings. Better Auth's own limiter is explicitly on
  (`rateLimit: { enabled: true }`, in-memory per isolate) and stacks on top.

- **Same-origin writes + body limits.** POSTs to `/trpc/*` and `/api/upload` must come from
  `CORS_ORIGIN` or the request's own origin (Sec-Fetch-Site fallback), else 403. Body limits:
  64KB `/api/auth/*`, 1MB `/trpc/*`, 16MB only for a signed-in request whose procedures are all `backup.*`
  (the web client's `splitLink` sends `backup.*` calls as their own request).
  `bodyWithinLimit` (`apps/server/src/lib/body-limit.ts`) counts actual bytes even when
  Content-Length understates them, bounds its buffer, and cancels streamed overflow before parsing
  or side effects. Declared oversized bodies are rejected unread; cancelling them can abort the
  runtime's transport before it sends the 413 response. Uploads and the public contact action use the same counter. Don't add a second
  inline counter in `index.ts`. tRPC `errorFormatter` strips stacks and
  replaces INTERNAL_SERVER_ERROR messages; raw causes are logged server-side.

- **Logging never carries tokens or visitor PII.** The request line is path-only
  (`METHOD path status ms`, reset-password token segment redacted by `redactLogPath`, which
  `logError` also applies to its `path`; no query strings) — never reintroduce `hono/logger`. Workers invocation logs are off (`observability.logs.invocationLogs:
  false` for both API and web in `alchemy.run.ts`, pinned by `deploy-config.test.ts`) because they
  record full URLs; the web worker serves reset-password links and bridges `/api/auth/*`. `logError`
  (`apps/server/src/lib/log.ts`) strips Drizzle bound params from messages and stacks.

- **Uploads:** magic-byte signature check + `Content-Length` precheck. `replaces` is honoured
  only for a same-purpose key that no saved setting or block references (normally an unsaved
  upload from the same edit); a saved/live object is never deleted on replace. Saved-then-replaced
  objects are removed by the daily orphan sweep (24h grace) (`apps/server/src/lib/upload-validation.ts`).

- **Retention cron:** daily `scheduled()` handler first keeps when nightly copies began
  (`keepNightlyStart`; keep it before the cleanup, which can be cut off on Workers Free), then
  prunes analytics (365d)/contacts (365d)/audit (180d)/expired sessions/expired `verification`
  rows in one batch, sweeps orphan R2 images, and last makes the nightly database copy, so the
  copy holds the pruned data (`apps/server/src/lib/nightly-copy.ts`). The first and last steps run
  only when `BACKUPS_BUCKET` is bound. The cleanup is in `apps/server/src/lib/retention-sweep.ts`
  and `packages/db/src/retention.ts`, windows in `@linkden/validators/retention`. Each step runs
  even if an earlier one failed, and each failed step logs a structured line (path `scheduled`,
  step `nightly-copy-start` | `prune` | `orphan-sweep` | `nightly-copy`). A failed
  `nightly-copy-start` is only logged; any other failed step makes the run reject with an
  `AggregateError`, so Cron Events show it failed. `audit_log` IS included in full/factory resets. The five-minute
  job keeps the start of nightly copies too, but only sites with the publishing schedule have it.

- **Nightly database copy:** `runNightlyCopy` (`apps/server/src/lib/nightly-copy.ts`) reads the
  database through the [dump rules](../../packages/db/AGENTS.md) and writes it in 5 MiB parts to
  `BACKUPS_BUCKET` as `d1/YYYY-MM-DD.sql`. The object appears only when it is complete. No account
  means no copy; a dump without a `user` row is refused, and so is a database over
  `MAX_DUMP_BYTES`. Each run writes one `backup.nightly` row to `audit_log` at the start and adds
  its result; the file carries that row's id. `backup.nightlyStatus` calls a run good only when its
  own file is there, running for up to 15 minutes, failed when it has no result after that, and
  missed when no run started within an hour of its time ([states](../../packages/api/AGENTS.md)).
  On a site with no run on record, one `backup.nightly-start` row keeps when nightly copies began,
  so a later deploy does not hide a missed run. Copies made by hand are named `d1/manual-*` and
  never count. The file holds credentials: never log a statement, never serve it from a route.
  libsql allows things D1 refuses, so `apps/server/src/__tests__/nightly-copy-d1.test.ts` copies
  and restores on Wrangler's local D1 and R2 in a temporary folder, without network or account.
  Keep it passing when the dump, a migration or Wrangler changes. Locally the schedule never runs
  by itself, so Settings can say that a copy wasn't made. Opening
  `/cdn-cgi/handler/scheduled?cron=0+3+*+*+*` on `bun dev:server` runs it, and also deletes expired
  rows and unused images from that local store.

## File Storage (R2)

- **Bucket binding:** `IMAGES_BUCKET` (R2Bucket on Cloudflare Workers)
- **Upload endpoint:** `POST /api/upload` — accepts `file` + `purpose` (+ optional `replaces`) form fields, returns `{ publicUrl }` (an origin-relative `/api/images/<purpose>/<id>.<ext>` path)
- **Stored as paths:** image settings and block `thumbnail`/`src` hold that relative path (`UPLOADED_IMAGE_PATH` / `imageUrlSchema` in `@linkden/validators/primitives`, accepted by the `url` setting kind), so images survive an origin change. Migration 0011 rewrote older absolute upload URLs; public renderers use `safeImageSrc` (`lib/safe-url.ts`), which also reduces any leftover absolute upload URL to its path.
- **Serving endpoint:** `GET /api/images/*` — 404s key shapes the app never writes (`<purpose>/<uuid|ms-timestamp>.<ext>`) without reading R2; serves with immutable cache headers + `ETag` and edge-caches via `caches.default` (cache key without the query string). Edge copies are never purged (keys are random and never reused), so an orphan-swept image may linger in a colo cache until evicted.
- **Valid purposes:** `UPLOAD_PURPOSES` in `@linkden/validators/uploads` (`avatar`, `banner`, `og_image`, `wallet_*`, `logo`, `favicon`, `login_*`, `block_thumbnail`, `block_image`)
- **Client component:** `ImageUploadField` — choose, drop or paste a picture, crop it, and it uploads at once. It never sends `replaces`, because the server deletes that object before it answers, so Cancel or a lost answer would leave a dead address. The daily sweep reclaims uploads nothing uses. It accepts only an answer under `/api/images/<purpose>/`.
- **Max file size:** 5MB, images only — `Content-Length` rejected before buffering; magic-byte signature must match the extension (`signatureMatchesExt`)
- **Cleanup:** the server deletes only a `replaces` key nothing references; saved objects superseded by a later save are reclaimed by the daily orphan sweep (24h grace). The sweep only touches keys LinkDen writes (`isAppImageKey` in `retention-sweep.ts`: known purpose or legacy `misc`, then a UUID or 13-digit timestamp and an allowed extension), because an owner may point it at an existing bucket. The account picture (`user.image`) counts as a reference.

## Wallet Pass

- Apple HIG generic pass layout (header → primary + thumbnail → secondary → QR)
- QR generation via `qrcode` library (`QRCode.toDataURL`) — preview only
- Preview component: `WalletPassPreview` renders the pass card directly with system typography, live color/content props, organization label, optional image, and QR; no phone frame.
- Palette picker: `WALLET_PALETTES` in `wallet/color-palette-panel.tsx` — one tap sets bg/fg/label; custom fg/label `ColorField`s below
- **`.pkpass` generator:** `apps/server/src/lib/pkpass.ts` — signed bundle built entirely in the Workers runtime (`node-forge` PKCS#7 detached sig, `fflate` zip, Web Crypto SHA-1, hand-rolled solid-PNG icon fallback). Colors → `rgb()` (Apple requires it, not hex). QR = `barcodes[]` (Wallet renders it; not embedded). Field sections capped with `PASS_FIELD_LIMITS` (via `resolvePassContent`, which `wallet.generatePreview` shares; the builder preview draws the editor's unsaved fields under the same caps and shares only `withProfileFallback`). A wrong passphrase fails with `Unable to load wallet signer key (wrong passphrase?)`.
- **Route:** `GET /api/admin/wallet-pass` in `apps/server/src/index.ts` — admin-only: needs a session (401 otherwise), RL_STRICT, `Cache-Control: private, no-store`; 404 when `wallet_pass_enabled` ("Allow downloads" switch) is off, 503 when signing material is missing. Downloaded from Settings → Wallet pass. There is no public route and no footer button (the public footer offers only vCard). Do not reintroduce a public pass route.
- **Signing certs:** settings (`wallet_signer_cert/key`, `wallet_wwdr_cert`) override env (`WALLET_SIGNER_CERT/KEY`, `WALLET_WWDR_CERT`, `WALLET_TEAM_ID`, `WALLET_PASS_TYPE_ID`); optional `WALLET_SIGNER_KEY_PASSPHRASE` env for encrypted RSA keys. The signer key must belong to the signer certificate; `signManifest` refuses a mismatched pair (generic 503, cause logged). Accepted material: raw PEM, base64-wrapped PEM (unwrapped by `normalizeSigningMaterial`), or base64 DER for `.cer` certs; RSA keys only (no EC, no PKCS#12). `wallet.updateSigningKeys` normalizes and rejects unloadable material with BAD_REQUEST; `getSigningStatus` booleans mean "the signer can use it"; `problem` holds a code per refused item (loading, password, key pair, dates, issuer, IDs) from `checkSigningMaterial` in `pkpass.ts`, which the Worker passes in through `createContext`, and never the material. Each saved key has "Remove" (writes `""` so env applies). Keys and pass design share the page's one save bar: keys are sent first, and both halves use `wallet/use-wallet-part.ts` because `settings.updateBulk` refuses wallet keys.
- **Context-aware relevance:** `relevantDate` + `locations[]` (`{latitude, longitude, relevantText}`, max 10 — `PASS_LOCATION_LIMIT`) → Wallet Lock Screen surfacing. Settings keys `wallet_relevant_date` (UTC ISO or `""`) + `wallet_locations` (JSON). Builder "When to show" tab: native `datetime-local` + repeatable location rows. Date stored UTC ISO, edited as `datetime-local` (see `isoToLocal`/`localToIso`). Schema `passLocationSchema` in validators; written into pass.json by `buildPassJson`. Builder saves are validated with `passFieldSchema`/`passLocationSchema` (`components/admin/wallet/wallet-validation.ts`).
