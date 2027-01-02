# packages/api agent instructions

Read the [root guidance](../../AGENTS.md) first. This file applies to `packages/api/` and its descendants.

Read [validator guidance](../validators/AGENTS.md) for accepted settings and public contracts, [database guidance](../db/AGENTS.md) for writes and tests, and [server guidance](../../apps/server/AGENTS.md) for transport limits. Publication procedures also follow [apps/public](../../apps/public/AGENTS.md).

- **Atomic multi-writes.** Backup import, block undo-insert, bulk settings, wallet config,
  retention prune, and danger resets each run in a single `db.batch([...])`, most of them via
  `runBatch`/`settingUpsertStmt` (`packages/api/src/utils/settings.ts`). Never reintroduce
  sequential-await write loops. `danger.resetEverything` derives its table list from every
  `SQLiteTable` in `@linkden/db/schema` (user last), so new tables are wiped automatically.
  Both danger mutations run their one batch through `runForOwner` in `danger.ts`: every write
  there needs `ownerExists`, so a request signed in before a reset can't wipe the next site.
  `resetEverything` also takes the current password and checks it before any write, because a
  reset opens setup to whoever is there. A wrong password answers `BAD_REQUEST`, never
  `UNAUTHORIZED`, which the browser reads as signed out.

- **Block reorder refuses an old list.** `blocks.reorder` is one `UPDATE` that moves every listed
  block that still exists, or none. It answers `CONFLICT` when a block outside the list holds one
  of the new positions, when a listed block no longer stands at its `from` (the position the
  sender saw), or when none of the listed blocks exists any more. The editor always sends `from`;
  without it a block is not checked for that. Keep the checks in the `WHERE` of the write, never
  in a read before it.

- **Delete page content and saved copies.** `danger.deleteAllContent` first clears the publication
  pointers, then, in the same batch, deletes every `publication_revision` row that no
  `publication_state` column names, except a `publishing` row that started within the last day.
  That keeps the last good copy, one being recovered and one a runner may still hold (a run ends
  after 20 minutes). [Recovery](../../apps/public/AGENTS.md) needs those rows. Keep that order,
  and use `NOT EXISTS`: the columns are nullable, so `NOT IN` would delete nothing.
  `requestPublication` stores its copy only if `publication_state.generation` is still what it was
  before it read the page. Everything that deletes content must raise `generation` or delete that
  row, or a slow publish puts the deleted page back. Deleting the row is only safe because
  `requestPublication` creates a new one at a random generation. Never create it at a fixed
  number: a request from before a reset would then match the new row.

- **Profile collection is retired.** `public.trackView` and `public.trackClick` reject bounded legacy payloads with NOT_FOUND. The public page and its buttons send no collection calls, and the admin shortcut performs no session probe. Historical tables and protected read queries remain available. `requestMeta` reads only the IP address Cloudflare sets, for CAPTCHA; no new analytics identities or event rows are stored. Better Auth IP header = `cf-connecting-ip`.

- **CAPTCHA** (`packages/api/src/utils/captcha.ts`): provider enum (`turnstile` / `recaptcha` v2
  checkbox / `hcaptcha`), fails closed (empty secret = misconfigured), times out, sends
  `remoteip`, requires hostname === the `CORS_ORIGIN` hostname whenever it is set (fails closed
  if unparseable), always requires action `contact` for Turnstile, and for reCAPTCHA v3 (score
  present) action `contact` + score ≥ 0.5. `getPage` exposes `captchaProvider` + `captchaSiteKey`
  only; the public contact form renders the widget (`components/public/captcha-widget.tsx`) and
  the CSP in `apps/web/next.config.ts` (`contentSecurityPolicy()`) allows the provider origins.

- **CAPTCHA keys are stored as one** (`packages/api/src/utils/captcha-write.ts`).
  `captcha_provider`, `captcha_site_key` and `captcha_secret_key` belong together.
  `settings.updateBulk` accepts a write of any of them only when it brings the provider and the
  site key, each with `was` (the stored value the writer read), or all three keys, or only turns
  the provider off. `settings.update` can only turn it off. With `was`, `captchaGuard` runs as the
  first statement of the batch and rolls everything back with `CONFLICT` when the stored provider
  or site key differs. A new writer must go through `captchaRead` and `captchaGuard`, or
  `captchaForRestore` in a restore.

- **Publication preflight and failures.** `freezeSource` refuses content the static renderer would reject (custom CSS; empty vCard block; contact form without a CAPTCHA service, site key and stored secret key, or in split mode without `PUBLIC_CONTACT_URL`; the secret is only checked for being there and never enters the snapshot) with specific PRECONDITION_FAILED text before a request is queued; `publication.status` then adds `contentBlocked: true`, which the state pill shows as "Can't publish yet" instead of "Publishing not set up". Content failures found only in CI are stored as `content_*` codes; `PUBLICATION_CONTENT_FAILURES` (`@linkden/db/publication`) holds their owner text and `publication.status` returns it as `failureMessage`. Keep the mapping in `apps/public/publish.ts` in step with renderer error messages (tested).

- **Pasted links.** `backup.importLinks` takes titles and addresses the owner pasted (see
  [web guidance](../../apps/web/AGENTS.md)) and logs `source: "paste"`. It refuses the whole call when one address breaks the
  one rule (`httpUrlSchema`, then `webAddressProblem`), because the browser shows that before it
  sends. Never add a procedure that fetches a page or profile of another service: their terms forbid
  automated collection. It and `importLinkStack` share `addedBlocks`, which holds the page limit.

- **Daily contact cap.** `submitContact` logs one `stage: "quota"` line per refused submission and writes no audit row, so anonymous callers cannot grow `audit_log`.

- **Plain-text stripping** (`packages/api/src/utils/sanitize.ts`). `stripHtml` runs on anonymous
  contact messages before the daily cap. It first turns control characters, except tabs and line
  breaks, into spaces, because the nightly copy counts a text that holds one six times. Search
  only up to the last `>`, or unclosed tags make one message take seconds. Do not change the
  attribute part of `TAG_RE` to `[^<>]*`: a tag with `<` in an attribute would stay in the text.

- **A message needs a visible form.** On the live page `submitContact` answers `FORBIDDEN` when the contact form block the message names is not visible (`publicBlockWhere`), or, when it names none that exists, when no form is visible. The static page's `POST /api/contact` skips that check, because a published page can be older than the blocks. The form's ID and name are read from the block; the `blockTitle` a browser sends is accepted and not used.

- **Email goes through `createEmailService(resolveEmailTransport(settings), env.EMAIL)`**
  (`packages/email/src/service.ts` and `transport.ts`), after a check for `null`, which means
  email is not set up. Read the settings with `EMAIL_TRANSPORT_SETTING_KEYS`, never a list typed
  by hand: a missing key name stops email without a word. `transport.ts` stays free of imports,
  because the browser loads it. Every request carries `User-Agent: LinkDen`, which Resend
  requires. Cloudflare has no key: the API Worker's `EMAIL` binding sends, and a missing binding is
  a failed send, not "not set up". Brevo fills in `{{…}}` in every email, so its request breaks up template openers;
  keep that for any new text field. The reason in an `EmailSendError` holds no key, address or
  raw answer: only a machine code is read, in a fixed form, from Resend's `name`, Brevo's `code` and
  Cloudflare's `code` (`E_…`), never a `message` or a status text. Brevo's documented codes
  that are plain words pass only from the exact list in `BREVO_CODE`. An answer over 500 bytes gives no
  reason, and reading stops at the chunk that passes the limit.

- **Test email.** `settings.sendTestEmail` (`utils/test-email.ts`) takes no input and sends only
  to the signed-in account's address. A failure answers a fixed sentence per service and status or code,
  never the service's own words; the safe reason goes to the audit log as
  `settings.test_email_failed`. On a local stack the binding only pretends to send, so the answer
  there is a failure that says so.

- **Repeated contact message.** When delivery keeps messages in the Inbox (`database` or `both`), `submitContact` answers success after the spam check without storing, emailing or counting if the Inbox holds the same sender, name, text, `whereMet` and `blockId` from the last 15 minutes. With `both`, that includes a message whose email failed. Email-only delivery skips the check: a stored row there means its email failed, so a repeat is tried again. A failed lookup lets the message through.

- **Nightly copy status.** `utils/nightly-copy.ts` holds the object key, the audit actions, the too-large reason and `readNightlyCopyStatus`. The states are `off`, `waiting`, `running`, `ok`, `failed`, `too-large`, `missed` and `gone`. Keep them in step with `components/admin/settings/nightly-copy.tsx`, which shows them. The run itself is in [server guidance](../../apps/server/AGENTS.md).

## vCard

- `resolvePublicVcard()` (`packages/api/src/routers/vcard.ts`) is the single source for `GET /api/vcard`: `?block=<id>` → that block's card (vCard block button), else the first visible vCard block in its schedule window, else the global `vcard_data` (Design → Branding). Reads only `vcard_enabled` + `vcard_data`. Output is escaped vCard 3.0 and always has an `N` and an `FN` line.
