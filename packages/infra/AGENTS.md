# packages/infra agent instructions

Read the [root guidance](../../AGENTS.md) first. This file applies to `packages/infra/` and its descendants.

Read [server guidance](../../apps/server/AGENTS.md) for request boundaries, [database guidance](../db/AGENTS.md) for schema invariants, and [publication guidance](../../apps/public/AGENTS.md) for the separate public asset publisher. All cloud changes remain approval-gated.

- **Deployment is Cloudflare-only, through Alchemy** (Docker/Coolify/Railway removed).
  - Legacy: the browser only ever talks to the site origin. With `SITE_DOMAIN`, zone Routes send
    `/api/*` + `/trpc/*` to the API worker; without it (workers.dev, admin included) the web
    worker's filesystem bridge (`app/api/[[...path]]`, `app/trpc/[[...path]]` →
    `lib/api-proxy.ts`) forwards them over the `API` service binding to the fixed
    `https://api.internal` origin. There is no custom web Worker entrypoint: in split mode,
    split ingress (`apps/server/src/lib/split-ingress.ts`) admits only binding traffic addressed
    to `https://api.internal` plus the optional exact `PUBLIC_CONTACT_URL` action, so a
    passthrough entry would 404. Keep the bridge prefixes in step with the Routes.
  - `deploy.yml` deploys only `workflow_run.event == 'push'` from this repo's `main` (fork PRs
    named `main` can't deploy), never cancels a running deploy, runs a preflight that names
    missing secrets/vars, records a D1 Time Travel bookmark before deploying, and smoke-tests web.
    A failed bookmark read stops the deploy; only a database that does not exist yet skips it.
    It refuses a commit when a newer `main` commit has passed CI, so re-running an old CI run cannot
    put old code over a migrated database. "Has passed" counts every attempt of a CI run, so re-running
    the newest commit's CI does not reopen the way for an older one. The check stops the deploy when it
    cannot read the runs or when the commit is not among the 100 newest CI runs on `main`. It cannot
    see a deleted run, so keep the CI runs of `main`. To go back to older code, revert it in a new
    commit on `main`. No deploying workflow restores a cache. The smoke test requires the version in
    `version.json` and the deployed commit (`DEPLOY_SHA`) from `/api/health`, this job's
    build id from the web Worker (`/BUILD_ID`, a file OpenNext adds), and the wrapper that only
    `PublicPage` draws (`class="ld-page`) in the public page. It never looks for words there,
    because the owner's blocks can hold the same ones.
  - `release.yml` and `deploy-docs.yml` use the same `workflow_run` guards and act on the commit CI
    tested. Both also allow a manual run from `main`, which needs a green CI run for that commit. A
    release stops if its tag already exists on another commit. Only the highest version is marked
    latest, so a late CI run for an older version cannot move `releases/latest` back.
    `deploy-docs.yml` also refuses a superseded commit just before it publishes. In these three and
    `publish-public.yml` the concurrency group is on the job, so a run its `if` skips does not take
    the place of a waiting one, and `queue: max` keeps every waiting run (actionlint 1.7.12 does not
    know that key yet). `ci.yml` splits Vitest with the sequencer in `vitest.config.ts`: update its
    times when one shard gets much slower than the others. `scripts/__tests__/workflows.test.ts`
    checks these workflow rules. `e2e.yml` runs Playwright in a workflow of its own, because the
    deploying workflows wait for the whole CI run and a browser job must not hold them up.
  - `alchemy.run.ts` validates the deploy env before touching state (`deployEnvErrors` in
    `packages/infra/deploy-config.ts`: non-empty values, `BETTER_AUTH_SECRET` ≥ 32 chars and not
    Better Auth's default, https URLs, bare-origin `BETTER_AUTH_URL`/`CORS_ORIGIN`/
    `NEXT_PUBLIC_SERVER_URL` (the error never echoes the value), a bare-origin
    `NEXT_PUBLIC_SITE_URL` (one trailing slash allowed), and in legacy mode a bare-hostname
    `SITE_DOMAIN` and all four URLs equal to the site origin: `https://SITE_DOMAIN`, else
    `NEXT_PUBLIC_SITE_URL`'s).
  - `LINKDEN_DB_NAME` / `LINKDEN_IMAGES_BUCKET` overrides apply to the `prod` stage only.
  - `stageErrors` in `deploy-config.ts` refuses a stage before any state or resource is opened, on a
    destroy too: a name that isn't lowercase letters, digits and single hyphens, one that starts with
    `api` or `public` (the web Worker would take another LinkDen Worker's name), or one whose database
    or bucket is the prod stage's. A new fixed Worker name `linkden-<word>` needs its word in that
    rule. `stageHostErrors` refuses a deploy of another stage whose custom address doesn't have the
    stage name in it, and only the prod stage adopts a database, bucket, route or custom domain that
    exists. A first deploy of another stage that stops in its migrations therefore leaves a database
    that blocks the next one: delete `linkden-db-<stage>` by hand, never set `adopt: true`.
  - The state store is `ALCHEMY_STATE_TOKEN` (shared) or `LINKDEN_STATE_STORE=local`
    (`packages/infra/.alchemy`). `usesLocalState` stops on neither, on both, and on local in CI, so no
    run starts with an empty record by accident.
  - `LINKDEN_SERVING_MODE` defaults to `legacy`. Opt-in `split` is an owner-approved routing
    cutover: require separate bare HTTPS `ADMIN_SITE_URL` and `PUBLIC_SITE_URL`, unset
    `SITE_DOMAIN`, point auth/CORS/browser API URLs at admin and `NEXT_PUBLIC_SITE_URL` at public.
    Existing resource identities are preserved; Alchemy owns the admin custom hostname,
    requests disabled workers.dev/preview URLs, and keeps private API access via the
    web service binding. Public API routes stay empty unless an explicit `PUBLIC_CONTACT_URL`
    names one exact HTTPS `/api/contact` action on a custom hostname distinct from admin
    (for example, `https://api.example.com/api/contact`). The route never adopts an unmanaged
    route. The server allows only POST/OPTIONS there and rejects other public ingress before
    auth or storage access; private web transports use the fixed `https://api.internal` binding
    origin. A bounded read-only provider guard checks both fixed workers before
    Alchemy starts: both `enabled` and `previews_enabled` must be explicitly false; only HTTP 404
    for absent first-setup workers is allowed. It checks again after finalization, where 404 also
    fails. Open aliases require explicit owner closure; the guard never changes provider settings.
    Legacy/dev/destroy do not perform these reads. The public native-assets worker remains owned
    by the separate publisher. This is
    source preparation, not proof of Access protection: owner-approved Access policies,
    alternate-URL closure readback (including existing version previews), a dedicated public
    contact ingress, and staged end-to-end proof are required before cutover. Split smoke checks
    use admin for health, the build id and editor OG, and public for home; optional paired `CF_ACCESS_CLIENT_ID` /
    `CF_ACCESS_CLIENT_SECRET` headers go only to admin probes, never public or redirect targets.
    The serving mode is build-hashed and baked into Next; split admin `/` redirects to
    `/admin/links` before profile rendering. Changing a runtime binding alone cannot switch mode.
  - Prod D1/R2 use `delete: false`; a prod destroy needs `LINKDEN_CONFIRM_DESTROY_PROD=yes`.
  - **Nightly database copy.** The API Worker makes it (`BACKUPS_BUCKET`, daily cron; see
    [server guidance](../../apps/server/AGENTS.md)). The bucket is bound to the API Worker only,
    has no public address, and deletes objects about `NIGHTLY_COPY_DAYS` days after they were made.
    Copies made by hand are named `d1/manual-<date>.sql`; keep it that way. The copy holds
    credentials and is not encrypted by LinkDen. It is in the same account as the database, so it
    does not help if the account is lost. `backup-db.yml` is a manual fallback for one release: do
    not give it a schedule again.
  - **Email binding.** `EMAIL` is bound to the API Worker only, without address limits, because the
    sender and the recipient are settings. Never set `remote`: a local stack would send real email.
  - The Workers compatibility date is pinned (`COMPATIBILITY_DATE` in `alchemy.run.ts`,
    2026-04-24); bump it together with `apps/server/wrangler.jsonc`.
  - Migration history is `0000`–`0015` (`0011_relative_image_paths` is a data-only upload-path
    rewrite, `0012` adds `contact_quota`, `0013`–`0015` the publication tables). New migrations
    must be additive (expand/contract) before relying on a code-only `wrangler rollback`.
    `migration-upgrade.test.ts` refuses a new one that drops or renames a table or column, or deletes
    rows; one that removes what no released version reads any more is named in its `REMOVALS`, with
    the reason.
    Historical migrations 0002, 0008 and 0010 remove data or columns, and 0011 rewrites stored
    upload URLs to relative paths; verify old code against the migrated schema, or restore the
    pre-deploy D1 Time Travel bookmark (which also rewinds later data).
  - This package has no tsconfig of its own: `packages/env` type-checks the deploy program through
    the `@linkden/infra/alchemy.run` import in `packages/env/env.d.ts`, so keep that import.
    `scripts/tsconfig.json` covers the root scripts and configs, their tests, this package's tests
    and `e2e/`.
  - CI actions are SHA-pinned with minimal permissions; `/api/health` checks D1 (logs the error
    when degraded) + reports version and auth state.
