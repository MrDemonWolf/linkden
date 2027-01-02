# GDPR Audit Report — LinkDen

**Application:** LinkDen (self-hosted link-in-bio on Cloudflare Workers)
**Audit Date:** 2026-03-31
**Audit Scope:** Full codebase — data collection, processing, storage, third-party flows, and rights mechanisms

> **⚠️ Legal Advice Disclaimer**: This guidance is informational and based on the GDPR text and established regulatory guidance. It does not constitute legal advice. For matters involving significant compliance risk, supervisory authority interaction, or complex cross-border scenarios, consult a qualified data protection lawyer or your DPO.

---

## Status update (2026-12-23)

This update records what changed for the current release, checked against the source tree. Where it differs from the 2026-10-08 update, this one applies. It is a code review, not legal advice, and it says nothing about how a particular instance is configured. Static publication is opt-in and has not been deployed; the default is still the dynamic page (`LINKDEN_SERVING_MODE=legacy`, `packages/infra/deploy-config.ts`).

### What changed

| Topic | Current state | Evidence |
|-------|---------------|----------|
| Profile analytics (findings 2, 15) | Collection is retired. The public page sends no view or click events, and the old `public.trackView` and `public.trackClick` calls return `NOT_FOUND` without writing. Rows collected earlier stay readable by the signed-in admin until the daily job deletes them at 365 days. They hold a referrer and a country; the table also has a user-agent column that older rows may have filled. | `packages/api/src/routers/public.ts`, `packages/api/src/routers/analytics.ts`, `packages/db/src/schema/analytics.ts`, `packages/db/src/retention.ts` |
| Consent banner (finding 16) | The banner now gates embedded media only, and that category is on by default, so Accept allows embeds to load. The banner and the "Cookie settings" link appear only when the page has at least one visible embed; without one, nothing on the page waits for consent. If the owner disables every category, the banner is not shown and each embed stays click-to-load. `CONSENT_VERSION` is 3 because what the banner gates changed; choices saved under version 2 are asked again. 🟡 If the owner turns the whole banner off, embeds load without asking. | `packages/validators/src/consent.ts`, `apps/web/src/components/public/consent-banner.tsx`, `apps/web/src/components/public/embed-block.tsx` |
| GitHub as a processor (finding 7) | Revised 2026-12-24: GitHub is out of the nightly backup. The API Worker makes the copy and writes it to the owner's private R2 bucket. The API Worker can now read the copies in that bucket as well as write them; no route serves them. GitHub sees a full database copy only when someone starts the manual fallback workflow, which is kept for one release. The opt-in publication workflow still builds on GitHub and keeps the public files as an artifact for 30 days. See §5. | `apps/server/src/lib/nightly-copy.ts`, `.github/workflows/backup-db.yml`, `.github/workflows/publish-public.yml` |
| Secrets in backups (finding 10) | 🔴 Open. The JSON export leaves stored secrets out. Revised 2026-12-24: the nightly copy is a full SQL copy: password hash, session tokens, two-factor records, saved email and CAPTCHA keys, saved Wallet signing keys and all messages. LinkDen does not encrypt it. It relies on Cloudflare's storage encryption and on who can open the bucket. The owner decided on 2026-12-24 against a separate key, because losing it would make every copy unreadable. | `packages/api/src/routers/backup.ts`, `packages/validators/src/settings-registry.ts`, `packages/db/src/database-dump.ts` |
| Email service (finding 7) | Revised 2027-01-01: the owner chooses one of three services: Resend, Brevo or Cloudflare Email Sending. Resend and Brevo each have their own saved key, and a key is read only for its own service. Cloudflare needs none: the API Worker sends through its own `EMAIL` binding. 🟡 One exception: a key saved earlier for a service LinkDen no longer supports stays in the Resend setting (`email_api_key`). If a restored backup names Resend or has an empty `email_provider`, that old key is sent to Resend. In the editor and the API, a switch to Resend from another service needs a new key in the same save. Only the chosen service receives email. Which processor applies, where it keeps data and for how long depend on that choice. See §5. 🟡 A switch does not change a saved privacy policy; the Email page reminds the owner to update it. | `packages/email/src/transport.ts`, `packages/email/src/service.ts`, `apps/web/src/app/admin/settings/email/email-services.ts` |
| Static publication (new) | Adds frozen copies of the profile in D1, public files outside the database and an optional public contact endpoint. See "Publication data" below. | `packages/db/src/schema/publication.ts`, `apps/web/src/lib/static-public-page.ts`, `apps/server/src/index.ts` |
| "Delete page content" (finding 5) | Revised 2026-12-24: "Delete page content" deletes blocks, legacy analytics rows, contact submissions and the `publication_revision` rows publishing no longer needs, in one batch. A publish request that copied the page before the delete, or before a reset, is refused. 🟡 It keeps the copy of the last version LinkDen checked and found live, a copy being recovered, and an unfinished copy whose publishing started no more than a day ago. If the delete interrupts a publish and that last version has another target or address, or there is none, recovery can't finish and that copy stays until a reset. The first kept copy can hold scheduled content that was never public. Apart from a manual prune, only "Reset LinkDen" removes every copy. Neither action withdraws files already published. | `packages/api/src/routers/danger.ts`, `packages/api/src/routers/publication.ts` |
| Rectification (Art. 16) | 🔴 Not implemented. The 2026-03-31 table said the admin can edit contact submissions. The admin can only mark them read or unread and delete them. | `packages/api/src/routers/contacts.ts` |
| Contact cap | Contact submissions share one site-wide limit of 100 per UTC day, and reaching it is logged for the operator. The counter is a single row with a day and a number, with no visitor data. | `packages/api/src/utils/contact-quota.ts`, `packages/db/src/schema/contact-quota.ts` |

### Contact form data

The form collects first name, last name, email, an optional message and, when the block asks for it, an optional "where did we meet" answer. It also requires the consent checkbox and, when CAPTCHA is configured, a CAPTCHA token (`packages/validators/src/blocks.ts`).

- **Stored in D1** (delivery set to database, the default, or both; with email-only delivery, only when the email cannot be sent): name, email, message, the "where did we meet" answer, the form's block ID and title, a read flag and timestamps (`packages/api/src/utils/contact-delivery.ts`, `packages/api/src/routers/public.ts`, `packages/db/src/schema/contacts.ts`).
- **Not collected:** phone and company. Those columns, with subject, rating, attendance and guest count, remain in the table and may be filled in older or imported rows.
- **Not stored:** 🟡 the consent choice. A submission is refused without it, but no consent record is kept with the message.
- **CAPTCHA:** the visitor's IP address is sent to the configured provider for verification and is not saved with the message (`packages/api/src/utils/captcha.ts`).
- **Email delivery:** when enabled, the name, email, message, "where did we meet" answer and form title are sent to the admin through the chosen email service (Resend, Brevo or Cloudflare). Those copies, at the service and in the admin mailbox, are outside the 365-day deletion job.

### Publication data

These flows exist only when the owner enables static publication.

| Copy | Personal data | Removed by |
|------|---------------|------------|
| `publication_revision` in D1 (`packages/db/src/schema/publication.ts`) | A frozen public snapshot and a private approved source: name, bio, image URL, social links, legal text, blocks and vCard contact details. The approved source also holds scheduled content that is not public yet. | Revised 2026-12-24: "Delete page content" (all but the last version LinkDen checked and found live, one being recovered and an unfinished one whose publishing started no more than a day ago), "Reset LinkDen" (all), or a manual prune. No automatic expiry. New requests stop at 100 stored revisions (`packages/db/src/migrations/0015_publication_approvals.sql`). |
| Published static files on Cloudflare (`apps/web/src/lib/static-public-page.ts`, `apps/public/build.ts`) | The public page, its images and `.vcf` contact files | The operator, by publishing a replacement or withdrawing the site. Deleting data in LinkDen does not remove them. Earlier versions can remain with the provider. |
| GitHub Actions artifact (`.github/workflows/publish-public.yml`) | The same public files, including failed candidates | GitHub, after 30 days |
| Nightly copies in R2 (`packages/infra/alchemy.run.ts`, `apps/server/src/lib/nightly-copy.ts`) | All stored publication revisions, with the rest of the database | Revised 2026-12-24: R2 lifecycle, after about 30 days |

`POST /api/contact` lets the static page submit the contact form. It accepts the same fields as the form above, only from the configured public origin, requires CAPTCHA and rejects requests that carry cookies or an authorization header. Without a configured public origin it accepts nothing (`apps/server/src/index.ts`).

### Cookies and browser storage

This is the full first-party list found in the source. No entry is used for analytics or advertising. Cookie names from Better Auth carry the prefix `better-auth.` on local HTTP and `__Secure-better-auth.` on HTTPS.

| Where | Name | Type | Purpose | Lifetime | Source |
|-------|------|------|---------|----------|--------|
| Public page | `linkden-color-mode` | Cookie | The visitor's light or dark choice, set when they use the toggle | 1 year | `apps/web/src/components/public/color-mode-script.tsx` |
| Public page | `linkden-consent` | Local storage | The embedded-media choice, its version and date | Asked again after 12 months or a version change; the entry stays until overwritten or cleared | `apps/web/src/components/public/consent-store.ts` |
| Public page and admin | `linkden-<cache version>-<app version>`, and the same name with `-offline` | Service-worker cache | Offline copies of the home page, the offline page and static files; never admin pages or API data | Until the next release replaces it | `apps/web/public/sw.js`, `apps/web/src/components/sw-register.tsx` |
| Admin | `session_token` | Cookie | Keeps the admin signed in | 7 days, or the browser session without "Remember me" | `packages/auth/src/auth-options.ts` (Better Auth default) |
| Admin | `dont_remember` | Cookie | Records a sign-in without "Remember me" | Browser session | `apps/web/src/app/admin/login/password-view.tsx` (Better Auth default) |
| Admin | `two_factor` | Cookie | Links the password step to the code step | 10 minutes | `packages/auth/src/auth-options.ts` (Better Auth default) |
| Admin | `trust_device` | Cookie | Skips the code on a device the admin chose to trust | 30 days | `apps/web/src/app/admin/login/code-view.tsx` (Better Auth default) |
| Admin | `sidebar_state` | Cookie | Sidebar open or closed | 7 days | `apps/web/src/components/ui/sidebar.tsx` |
| Admin | `admin.preview.collapsed` | Local storage | Preview column open or closed | Until cleared | `apps/web/src/components/admin/preview-column.tsx` |
| Admin | `theme` | Local storage | Admin light, dark or system theme (next-themes default key) | Until cleared | `apps/web/src/components/theme-provider.tsx` |
| Admin | `better-auth.message` | Local storage | Tells other open tabs that the session changed; holds an event name, a random ID and a time | Until cleared | `apps/web/src/lib/auth-client.ts` (Better Auth default) |
| Setup wizard | `linkden_setup_progress` | Local storage | The step, name, display name, bio, the first link's title, address and ID, theme, and whether the page text is saved yet; never the email or password | Until the last step (Look) is finished or skipped; if setup is left before that, until cleared | `apps/web/src/app/admin/setup/progress.ts` |

The static public page uses the first two entries and removes LinkDen's older service worker and cache instead of installing one (`apps/web/src/components/public/static-client.tsx`, `apps/web/src/components/public/retire-service-worker.ts`). CAPTCHA and embed providers can set their own cookies or storage when their content loads; LinkDen does not control or list those.

### Current processing records

These replace the matching data and retention lines of the §8 template. The lawful basis is still the controller's decision.

- **Entry 2, visitor analytics:** no new collection. Legacy rows only, deleted after 365 days.
- **Entry 3, contact form:** data as listed under "Contact form data", kept 365 days when stored in D1. With email-only delivery the message normally exists only at the chosen email service and in the admin mailbox, where LinkDen applies no retention. Recipients: Cloudflare, the chosen email service (Resend, Brevo or Cloudflare Email Sending) when email delivery is on, and the CAPTCHA provider when configured. Revised 2026-12-24: GitHub only if the manual fallback is used.
- **New entry, static publication (if enabled):** publishing the owner's profile. Data and retention as listed under "Publication data". Recipients: Cloudflare, GitHub and the public.

### Still not implemented

- Visitor access, rectification, erasure and restriction requests: a documented manual process, no self-service (finding 5, §4). Steps: `apps/docs/content/docs/guide/connections.mdx`, "When someone asks about their data". Rectification needs a database command.
- A mandatory privacy notice (finding 3)
- Encryption of stored secrets, and of the nightly copy (finding 10)
- A documented breach procedure (finding 12)
- Automatic expiry for publication revisions

---

## Status update (2026-10-08)

The findings below are the original 2026-03-31 audit and are kept as written. This table records where each one stands in the code as of 2026-10-08. It is a code review, not legal advice. Entries marked "Revised 2026-12-23" were wrong or out of date and have been corrected.

| # | Status | Evidence |
|---|--------|----------|
| 1 | ✅ Resolved (mechanism) | Contact form has a required consent checkbox (`contactSubmissionSchema.consent: z.literal(true)`, `packages/validators/src/blocks.ts`) linked to the privacy notice. The operator still has to state the lawful basis in their notice. |
| 2 | ✅ Resolved (collection retired) | Revised 2026-12-23: profile analytics are no longer collected, with the banner on or off. `public.trackView` and `public.trackClick` return `NOT_FOUND` (`packages/api/src/routers/public.ts`). Legacy rows are deleted at 365 days. |
| 3 | 🟡 Partial | The consent banner and contact form link the privacy notice (`branding_pp_url`, URL or in-app text), but configuring a notice is still optional. The Inbox warns while a live contact form has no privacy policy. Revised 2026-12-24: Design, Branding offers an editable privacy policy template and counts the parts the owner still has to finish, and it asks before a save that would show them. A written policy can be read without JavaScript. It is not legal advice, it does not make a notice mandatory, and it does not check that the text is right. |
| 4 | ✅ Resolved | `public.getPage` reads only `user.name` and `PUBLIC_PAGE_SETTING_KEYS`; no email and no account image. |
| 5 | 🔴 Open | No visitor self-service erasure; deletion is admin-only (single, bulk, or full reset). Document an out-of-band process in the notice. |
| 6 | ✅ Resolved | Daily retention cron: analytics 365d, contacts 365d, audit log 180d, expired sessions and verification tokens deleted (`packages/db/src/retention.ts`, `packages/validators/src/retention.ts`). Values differ from §7's recommendations; see the "Implemented" column there. Revised 2026-12-23: publication revisions have no automatic expiry. |
| 7 | 🟡 Operator task | DPAs are executed by each operator; see the updated processor register (§5). |
| 8 | 🟡 Operator task | CAPTCHA (Turnstile, reCAPTCHA v2, hCaptcha) now renders on the contact form and the server sends `remoteip`. The shipped privacy page lists the providers; the operator's notice must too. |
| 9 | 🟡 Partial | `backup.export` gives the admin a JSON export of their data. |
| 10 | 🔴 Open | Revised 2026-12-23: secrets in `site_settings` are masked in API responses and left out of the JSON export (`backup.export`), but they are stored in plaintext in D1 and are therefore in the nightly copies in R2 (`packages/db/src/database-dump.ts`). |
| 11 | ✅ Resolved | `audit_log` table + `logAudit` for settings, imports, exports, deletes, "Delete page content", publish requests, nightly copies, wallet changes and `contact.email_failed`, and since 2026-12-30 changes of the password, the sign-in email and two-factor sign-in; no IP or UA stored. A full reset empties the log and leaves no entry. |
| 12 | 🟡 Partial | Structured JSON error logs (PII-redacted, `apps/server/src/lib/log.ts`), `/api/health`, and failing cron runs are visible in Workers observability. No breach procedure is documented. |
| 13 | ✅ Resolved | Birthday is optional. The editor asks for it with a date field, and the server limits it to 10 characters. |
| 14 | ✅ Resolved | "Where did we meet?" is asked only when the block enables `showWhereMet` or uses the `connect` preset (`shouldAskWhereMet`). |
| 15 | ✅ Resolved (collection retired) | Revised 2026-12-23: nothing is collected; see #2. |
| 16 | ✅ Resolved | Footer "Cookie settings" link (shown when the page has a visible embed) reopens the consent preferences (`apps/web/src/components/public/consent-loader.tsx`); choices expire after 12 months or on a consent-version bump. |

Data flows added since the audit: third-party embed providers (YouTube, Spotify, SoundCloud, custom; while the banner is on, loaded only after the visitor accepts embedded media or presses Load on that embed), CAPTCHA providers and a server-side GitHub update check (no personal data). Revised 2026-12-24: GitHub also runs the opt-in publication workflow and, only when started by hand, a full database copy (§5). The Gravatar lookup (an MD5 hash of the admin email, admin panel only) is removed; the editor shows the owner's initials until a photo is uploaded. Location blocks contact no map provider (outbound link only).

---

## 1. Personal Data Identified

| Data Type | Location | Classification | Art. 4(1) Category |
|-----------|----------|----------------|---------------------|
| Name, email, profile image | `packages/db/src/schema/auth.ts` — `user` table | Direct identifier | Personal data |
| Session IP address, user agent, token | `auth.ts` — `session` table | Device/network identifier | Personal data (Recital 30) |
| Contact form: name, email, phone, company, message, whereMet | `contacts.ts` — `contact_submission` table | Direct identifier + communications content | Personal data |
| Analytics: userAgent, referrer, country | `analytics.ts` — `page_view` + `link_click` tables | Behavioural/device identifier | Personal data (Recital 30) |
| vCard: fullName, birthday, email, phone, address, org, title | `packages/api/src/routers/vcard.ts` | Direct identifier + date of birth | Personal data (birthday = potentially sensitive) |
| Account access/refresh tokens, password hash | `auth.ts` — `account` table | Credential data | Personal data |
| Email verification identifier | `auth.ts` — `verification` table | Direct identifier | Personal data |

**Special category data (Art. 9):** Birthday stored in vCard — not strictly special category under Art. 9, but date of birth can contribute to age inference. No Art. 9 special category data identified.

---

## 2. Lawful Basis Assessment (Art. 6)

| Processing Activity | Data Involved | Current Basis | Assessment |
|--------------------|---------------|---------------|------------|
| Admin account creation & authentication | name, email, password hash, session IP/UA | **Contract (Art. 6(1)(b))** — admin operates the service | ✅ Adequate |
| Session management | session token, IP, userAgent | **Contract (Art. 6(1)(b))** | ✅ Adequate for admin sessions |
| Contact form collection | name, email, phone, company, message | **Unclear** — no stated lawful basis, no consent | 🔴 Gap |
| Analytics tracking (page views, link clicks) | userAgent, referrer, country | **Unclear** — no consent, no LIA documented | 🔴 Gap |
| vCard data display | personal contact details | **Legitimate interests (Art. 6(1)(f))** — publicly published by admin | 🟡 LIA should be documented |
| Email delivery via Resend. Revised 2027-01-01: via the chosen email service | email address | **Contract (Art. 6(1)(b))** for auth emails; **unclear** for contact notifications | 🟡 Partial gap |
| CAPTCHA verification | visitor IP/behaviour data sent to Turnstile/reCAPTCHA | **Legitimate interests** possible, but undisclosed | 🟡 Gap — requires disclosure |
| Backup export of contact PII | all contact submission fields | Inherits basis of original processing | 🟡 Depends on resolution of contact form basis |

---

## 3. Findings

| # | Severity | Article | Issue | Recommendation |
|---|----------|---------|-------|----------------|
| 1 | 🔴 High | Art. 6(1), Art. 13 | **No lawful basis documented or implemented for contact form processing.** Visitors submit name, email, phone, and message with no privacy notice, no consent checkbox, and no stated lawful basis. | Add a consent checkbox linked to a privacy notice on the contact form (`apps/web` contact component). Alternatively, rely on legitimate interests (Art. 6(1)(f)) and conduct a Legitimate Interests Assessment (LIA) — but consent is safer given the sensitivity of the collected data. |
| 2 | 🔴 High | Art. 6(1), Art. 5(1)(a), Recital 30 | **Analytics tracking (page views, link clicks) collects device identifiers (userAgent, country) from all visitors without consent or disclosed lawful basis.** Even without IP address, userAgent + country + referrer can be used to fingerprint visitors. | Either (a) obtain cookie/analytics consent before tracking, or (b) anonymise analytics at collection time (drop userAgent, store only generalised country), or (c) document a robust LIA. A cookie banner implementing (a) is the most defensible approach. |
| 3 | 🔴 High | Art. 13, Art. 12(1) | **No privacy notice presented to visitors at any point.** The `branding_pp_url` is an optional admin-configured link — it is not surfaced to visitors by default and contains no guaranteed GDPR-mandated content. Art. 13 requires controllers to provide notice at the time of collection. | Require the admin to configure a privacy policy URL during setup. Surface it prominently on the public page and contact form. Provide a GDPR-compliant privacy notice template (see §7 below). |
| 4 | 🔴 High | Art. 4(1), Art. 25(1) | **User email is exposed publicly** via the `getPage` tRPC endpoint (`packages/api/src/routers/public.ts`). The admin's email address is returned to all unauthenticated visitors. | Remove `email` from the `getPage` public response. Display name and avatar are sufficient for a link-in-bio page. Email is not needed publicly. |
| 5 | 🔴 High | Art. 17 | **No right-to-erasure mechanism for contact form submitters.** Public visitors who submitted contact data have no way to request deletion through the application. Only admin can delete submissions manually. | Implement a self-service erasure request endpoint (e.g., `POST /api/erasure-request` requiring email verification) or clearly document an out-of-band process (email contact) in the privacy notice. |
| 6 | 🟡 Medium | Art. 5(1)(e) | **No data retention policy or automated deletion.** Analytics data, session records, and contact submissions accumulate indefinitely. | Define retention periods: e.g., analytics → 90 days, sessions → 30 days post-expiry, contact submissions → 2 years. Implement automated purge jobs (Cloudflare CRON Trigger or scheduled Worker). |
| 7 | 🟡 Medium | Art. 28(3) | **No Data Processing Agreements (DPAs) documented for third-party processors.** Resend (email), Cloudflare (infrastructure, CAPTCHA), and Apple (Wallet, optional) process personal data without documented DPAs in the codebase or README. | Execute DPAs with Resend and confirm Cloudflare's DPA covers D1, R2, and Workers. Document these in a processor register. (Note: Cloudflare's standard DPA is available; Resend offers DPA on request.) Revised 2027-01-01: this applies to the chosen email service: Resend, Brevo or Cloudflare Email Sending. See §5. |
| 8 | 🟡 Medium | Art. 13(1)(e), Art. 44 | **CAPTCHA providers (Cloudflare Turnstile, Google reCAPTCHA) receive visitor IP/behavioural data.** No disclosure to visitors. Google reCAPTCHA involves a US transfer; Cloudflare Turnstile is more privacy-preserving but still a third-party disclosure. | Disclose CAPTCHA processor(s) in the privacy notice. For reCAPTCHA, document the Art. 46 transfer mechanism (Standard Contractual Clauses). Consider making Turnstile the default (more privacy-friendly). |
| 9 | 🟡 Medium | Art. 20 | **No data portability mechanism for the admin user.** The backup export covers operational data but is not designed as a data subject access/portability tool. | The backup export (`backup.export`) could be repurposed to serve Art. 20 portability for the admin. Document this in the privacy notice. |
| 10 | 🟡 Medium | Art. 32(1)(a) | **API keys (Resend, CAPTCHA) stored as plaintext in the `site_settings` database table.** Only masked at the API response layer; plaintext accessible to anyone with D1 database access. Revised 2027-01-01: this also covers the Brevo API key. No key is stored for Cloudflare Email Sending. | Encrypt application-level secrets stored in the database, or migrate them to Cloudflare Workers Secrets (environment-level) rather than database-level storage. |
| 11 | 🟡 Medium | Art. 5(2), Art. 24 | **No audit logging of admin actions.** There is no record of when settings were changed, data was deleted, or backups were imported. This undermines the accountability principle. | Implement an audit log table capturing admin action type, timestamp, and affected resource. Even a lightweight append-only log satisfies Art. 5(2). |
| 12 | 🟡 Medium | Art. 33–34 | **No breach detection or notification procedure.** There is no monitoring, no error tracking, and no documented breach response process. | Integrate an error monitoring service (e.g., Sentry). Document a breach response procedure covering the 72-hour notification window (Art. 33(1)). |
| 13 | 🟢 Low | Art. 5(1)(c) | **vCard birthday field may be unnecessary for most use cases.** Date of birth is collected but has no demonstrated necessity for link-in-bio functionality. | Make birthday optional (it may already be) and add UI guidance that it is not required. |
| 14 | 🟢 Low | Art. 5(1)(c) | **`whereMet` field in contact form has unclear purpose.** Collecting where the admin met the contact visitor is unusual for a public contact form and may not be necessary. | Remove `whereMet` from the public contact form or document its specific, necessary purpose. |
| 15 | 🟢 Low | Art. 25(2) | **Analytics tracking is on by default** with no mechanism for visitors to opt out. Privacy by Default (Art. 25(2)) requires the most privacy-protective settings to be applied by default. | Default analytics to disabled and require explicit admin opt-in, or implement visitor opt-out. |
| 16 | 🟢 Low | Art. 7(3) | **No consent withdrawal mechanism.** If consent is used as a lawful basis for any processing, withdrawal must be as easy as giving it. | Ensure any future consent mechanism includes a withdrawal option (e.g., clear opt-out link in contact confirmation emails). |

---

## 4. Data Subject Rights Gap Analysis (Art. 15–22)

| Right | Article | Status | Gap | Current state (2026-12-23) |
|-------|---------|--------|-----|----------------------------|
| Right of access | Art. 15 | 🔴 Not implemented | No subject access request mechanism. Admin must manually query D1. | 🔴 Not implemented. The admin can read messages in the Inbox and include them in the JSON export, and the guide has steps for a request (`apps/docs/content/docs/guide/connections.mdx`). There is no self-service. |
| Right to rectification | Art. 16 | 🟡 Partial | Admin can edit contact submissions; no self-service for visitors. | 🔴 Not implemented. Contact submissions cannot be edited in the app; the admin can delete one and ask the visitor to submit again. |
| Right to erasure | Art. 17 | 🔴 Not implemented | Admin-only delete. No self-service for public visitors. | 🔴 No self-service. The admin can delete messages; copies in email are not recalled. Revised 2027-01-01: the chosen email service can also hold the message in its logs. For an erasure request, the admin must have it deleted there too, or wait until that copy has expired, also at a service used before. Revised 2026-12-24: a message deleted in the editor can stay in the nightly copies until Cloudflare deletes them, about 30 days after each was made (R2 can take a day longer). Both delete dialogs say so. |
| Right to restriction | Art. 18 | 🔴 Not implemented | No mechanism to flag or restrict processing of specific records. | 🔴 Not implemented. |
| Right to portability | Art. 20 | 🟡 Partial | Backup export exists but not designed for data subject portability. | 🟡 Partial. `backup.export` gives the admin a JSON file covering blocks, settings, social links and messages. |
| Right to object | Art. 21 | 🔴 Not implemented | No opt-out mechanism for analytics or any processing. | 🔴 No request process. Analytics collection, the main subject of the original gap, is retired. |
| Rights re: automated decisions | Art. 22 | ✅ Not applicable | No automated decision-making identified. | ✅ Not applicable |

---

## 5. Third-Party Processor Register

| Processor | Purpose | Data Shared | Transfer Basis | DPA Status |
|-----------|---------|-------------|----------------|------------|
| **Cloudflare** (D1, R2, Workers, Pages) | Infrastructure, database, file storage | All personal data in D1 + R2 | EU Standard Contractual Clauses (available) | ✅ Available — must be executed |
| **Cloudflare Turnstile** | CAPTCHA verification | Visitor IP, behavioural signals | EU SCCs | ✅ Covered under Cloudflare DPA |
| **Resend** (api.resend.com) | Transactional email delivery | Admin email address. Revised 2026-12-23: with contact email delivery on, also the visitor's name, email, message, "where did we meet" answer and the form title | EU SCCs available. Revised 2027-01-01: stored in the United States, whichever sending region is chosen; SCCs in the DPA, and the EU-U.S. Data Privacy Framework with the UK Extension | 🟡 DPA must be requested. Revised 2027-01-01: Resend says its standard DPA applies to every account; the operator must confirm. Visitor messages are in its logs for 30 days on the Free, Pro and Scale plans and must be deleted there for an erasure request |
| **Brevo** (api.brevo.com; optional, added 2027-01) | Transactional email delivery, when chosen in place of Resend | Admin email address. With contact email delivery on, also the visitor's name, email, message, "where did we meet" answer and the form title. Brevo also records opens and can rewrite links to count clicks; every LinkDen email goes to the admin, so this tracking is about the admin | Hosted in the EU. Its DPA says processing outside the EEA may be needed at times, under SCCs and possibly the EU-US Data Privacy Framework | 🟡 Operator must review the DPA in its terms. Its help pages, seen only in search summaries, say logs and email previews are kept with no time limit unless the operator sets a retention rule, and that previews can be turned off. The choice about previews covers only emails sent after it is saved, so make it before the test email. The operator must confirm this in the account and set a limit. The log can show the visitor's name, which is in the subject of a message alert. Visitor messages are in its logs or previews and must be deleted there for an erasure request |
| **Cloudflare Email Sending** (the `send_email` binding of the API Worker; beta, optional, added 2027-01) | Transactional email delivery, when chosen in place of Resend | The same data as for Brevo, without the tracking. A full copy of each sent email is kept for about seven days (email preview, on for new sending domains; the operator can turn it off). The activity log shows events for up to 30 days | Region not stated in the documentation read | 🟡 Operator must confirm that Cloudflare's DPA covers this beta product, and where data is kept. Visitor messages are in the preview for about seven days. The documentation read describes no way to delete one sooner, so for an erasure request the operator must wait until it has expired. Turning the preview off stops copies of later emails. The operator must also check what the activity log still shows, for up to 30 days |
| **Google reCAPTCHA** (optional) | CAPTCHA verification | Visitor IP, browser fingerprint | EU SCCs | 🟡 Google's DPA covers this; must be verified |
| **Apple** (Wallet, optional) | Wallet pass signing | Pass metadata only | US company — SCCs required | 🟡 Document if Wallet feature is enabled |
| **hCaptcha** (optional, added 2026-10) | CAPTCHA verification | Visitor IP, browser signals | EU SCCs | 🟡 Operator must review the provider DPA |
| **Embed providers** (YouTube, Spotify, SoundCloud, custom; optional, added 2026-10) | Media embeds on the public page | Visitor IP and browser data (loaded directly by the visitor's browser; while the consent banner is on, only after the visitor accepts embedded media or presses Load; without asking when the banner is off) | Provider-specific | 🟡 Disclose in the operator's notice |
| **GitHub** (Microsoft; added 2026-10, revised 2026-12-24) | Update check; opt-in static publication (`publish-public.yml`); manual database copy (`backup-db.yml`, one release) | Update check: none. Manual copy (`d1/manual-<date>.sql`): the full database passes through a GitHub-hosted runner and is not kept as an artifact. Publication: the frozen public profile, images and vCard files, kept as a workflow artifact for 30 days | Provider-specific | 🟡 Operator must review the provider DPA |

---

## 6. Consent Mechanism Gaps

This table is from the 2026-03-31 audit. The current cookie and storage list and consent behaviour are in the 2026-12-23 update.

| Area | Current State | Required | Gap |
|------|---------------|----------|-----|
| Session cookie | Set on first auth request, no prior consent | Strictly necessary for auth — consent may not be required | 🟢 Acceptable for auth-only cookies, but must be disclosed |
| Analytics cookies/tracking | Active on all page loads, no consent | Consent required (Art. 6(1)(a)) unless anonymised | 🔴 Implement consent banner or anonymise |
| Contact form | Submitted without privacy notice link or consent checkbox | Art. 13 notice required at collection; consent or LIA needed | 🔴 Add privacy notice link + consent checkbox or document LIA |
| CAPTCHA | Active on contact form and auth, no disclosure | Disclosure required (Art. 13(1)(e)) | 🟡 Add to privacy notice |

---

## 7. Data Retention Recommendations

| Data Category | Recommended Retention | Implemented (2026-12-23) | Justification |
|--------------|----------------------|--------------------------|---------------|
| Session records | 30 days after session expiry | Deleted daily once expired | Sessions have no ongoing value after expiry |
| Auth tokens (magic link, verification) | Delete immediately on use or 24h expiry | Magic links expire in 10 min; expired verification rows deleted daily | Already time-limited; purge expired records |
| Analytics (page views, link clicks) | 90 days rolling | 365 days (legacy rows only; no new collection) | Provides sufficient trend analysis; minimises retention |
| Contact form submissions | 2 years | 365 days in D1; emailed copies are not covered | Reasonable for business contact management |
| Audit log | — | 180 days | Accountability (Art. 5(2)) |
| User account data | Duration of service + 30 days after deletion request | Until a factory reset | Art. 17 compliance |
| Backup exports | Per admin discretion, but document in privacy policy | Revised 2026-12-24: nightly copies kept about 30 days in R2, so a message deleted in the editor can stay in them that long; downloaded JSON exports are not covered | Backups are controller responsibility |
| Publication revisions (opt-in) | — | Revised 2026-12-24: no expiry; at most 100. Older copies go with "Delete page content", all copies with "Reset LinkDen", or a manual prune | Rollback and recovery |
| Published static files (opt-in) | — | Until the operator replaces or withdraws them | Public page delivery |
| Publication workflow artifacts (opt-in) | — | 30 days on GitHub | Diagnosis and recovery |

---

## 8. Record of Processing Activities (RoPA) — Art. 30 Template

The following RoPA entries should be documented. The entries are the 2026-03-31 template; see "Current processing records" in the 2026-12-23 update for the current data and retention.

**Entry 1: Admin Account Management**
- Controller: [Site owner]
- Purpose: Authentication and account management
- Data: name, email, password hash, session data
- Lawful basis: Art. 6(1)(b) — contract
- Recipients: Cloudflare (infrastructure), Resend (email). Revised 2027-01-01: the chosen email service in place of Resend
- Retention: Duration of service
- Transfer safeguard: EU SCCs with Cloudflare and Resend. Revised 2027-01-01: for email, the safeguard depends on the chosen service; see §5

**Entry 2: Visitor Analytics**
- Controller: [Site owner]
- Purpose: Understanding visitor behaviour
- Data: userAgent, country, referrer
- Lawful basis: To be determined — consent (Art. 6(1)(a)) or documented LIA (Art. 6(1)(f))
- Recipients: Cloudflare D1
- Retention: 90 days (recommended)

**Entry 3: Contact Form Processing**
- Controller: [Site owner]
- Purpose: Responding to visitor enquiries
- Data: name, email, phone, company, message
- Lawful basis: Consent (Art. 6(1)(a)) — preferred; or LIA (Art. 6(1)(f))
- Recipients: Cloudflare D1, Resend (notification email). Revised 2027-01-01: the chosen email service in place of Resend
- Retention: 2 years (recommended)

---

## 9. Summary & Priority Actions

### Overall Compliance Posture
LinkDen has solid technical security foundations (rate limiting, httpOnly cookies, input sanitisation, auth protection) but significant GDPR gaps in transparency, consent, and data subject rights — particularly for **public visitors** who interact with the contact form and are tracked via analytics.

As a self-hosted single-user application, the admin is the **data controller** under GDPR, not Anthropic or the LinkDen developers. The controller is responsible for ensuring compliance.

### Priority Actions (Ordered by Severity)

> **Open items as of 2026-12-23** (see the status update at the top): #3 notice reachability (make a privacy notice mandatory), #5 visitor erasure, #10 secrets at rest and in the nightly copies, #12 breach procedure, visitor rectification (Art. 16), expiry of publication revisions, plus the operator tasks #7/#8 (DPAs, disclosure). Items struck through below are done.

**Immediate (🔴 High — address before going live with visitor data):**
1. ~~**Remove email from `getPage` response**~~ — resolved
2. **Add privacy notice to contact form** — partial: linked when configured, not yet mandatory
3. ~~**Add consent checkbox to contact form**~~ — resolved
4. ~~**Implement analytics opt-out or anonymisation**~~ — resolved (collection retired)
5. **Draft and publish a GDPR-compliant privacy notice** — operator task

**Short-term (🟡 Medium — within 30 days):**
6. **Implement data erasure request flow** for contact form submitters — open
7. **Execute DPAs** with Cloudflare and the chosen email service (Resend, Brevo or Cloudflare Email Sending, and any optional processor in §5) — operator task
8. ~~**Define and implement data retention policies**~~ — resolved (daily cron)
9. **Encrypt or migrate application secrets** out of the `site_settings` DB table — open
10. ~~**Implement audit logging** for admin actions~~ — resolved
11. **Document breach response procedure** — open

**Ongoing (🟢 Low — best practice improvements):**
12. ~~Review `whereMet` field necessity~~ — resolved (opt-in per form)
13. ~~Make birthday optional with clearer UI guidance~~ — resolved
14. ~~Default analytics to disabled~~ — resolved (collection retired)
15. Complete RoPA documentation for all processing activities — operator task (use "Current processing records" in the 2026-12-23 update for Entries 2 and 3)
