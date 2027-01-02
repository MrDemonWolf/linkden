# LinkDen agent instructions

Shared instructions for every coding agent working in this repository.
LinkDen is a self-hosted link-in-bio application built for Cloudflare.

## Scope and reading order

Read this file first, then the `AGENTS.md` in each directory you change. Child guidance
adds domain-specific rules; this root file remains applicable throughout the repository.
For changes spanning packages, follow the linked owner guidance as well as the local file.
Paths in this guide are relative to the repository root unless otherwise stated.

| Area | Canonical guidance |
| --- | --- |
| Web UI, public rendering, editor, previews and API bridge | [apps/web/AGENTS.md](apps/web/AGENTS.md) |
| API Worker, request limits, uploads, retention and Wallet signing | [apps/server/AGENTS.md](apps/server/AGENTS.md) |
| Static public build, publication, recovery and contact ingress | [apps/public/AGENTS.md](apps/public/AGENTS.md) |
| Landing page, documentation site, share cards and design-system articles | [apps/docs/AGENTS.md](apps/docs/AGENTS.md) |
| tRPC procedures, atomic writes, CAPTCHA and vCard | [packages/api/AGENTS.md](packages/api/AGENTS.md) |
| Authentication, 2FA and local development login | [packages/auth/AGENTS.md](packages/auth/AGENTS.md) |
| Database invariants and integration-test fixtures | [packages/db/AGENTS.md](packages/db/AGENTS.md) |
| Settings registry, validation and public contracts | [packages/validators/AGENTS.md](packages/validators/AGENTS.md) |
| Cloudflare deployment, resources and migration rollout | [packages/infra/AGENTS.md](packages/infra/AGENTS.md) |

Keep each detailed rule in its owner file; link across scopes instead of copying it.
Read [DESIGN.md](DESIGN.md) before UI changes, including changes in `packages/ui`.
The URL-shortening feature has been removed. Profile links remain direct destinations;
do not reintroduce a shortening service, redirect registry or shortening analytics.
Testing is local only. Deployment, DNS, routing, billing and destructive operations need
explicit user approval; documented commands below are not permission to run them.

## Working agreement

- Inspect `git status` first. Preserve all pre-existing changes and untracked files.
- Keep changes scoped to the request. Avoid speculative abstractions, dependencies, and rewrites.
- Reuse existing utilities, schemas, hooks, and `@linkden/ui` components before adding code.
- Prefer deletion and consolidation when two implementations serve the same purpose.
- Keep framework-neutral data and business logic out of UI packages.
- Add or update the smallest useful test for non-trivial behavior.
- Never commit secrets, generated build output, local databases, or `.claude` worktrees.
- `next dev` and `next build` rewrite `next-env.d.ts` in `apps/web` and `apps/docs`. Leave that change out of commits.
- Do not commit, push, deploy, merge, or perform destructive Git operations unless requested.

## Tooling

- Package manager: the Bun version in `package.json`; Node.js version in `.node-version`.
- Run repository scripts with `bun run <script>`.
- Search with `rg` and `rg --files`.
- Format and lint with Biome; do not hand-format around it.
- Update `bun.lock` through Bun, never by hand.
- Preserve the docs app's deliberate dependency pins documented in
  `docs/better-t-stack-drift.md`.

## Verification

Run checks proportional to the change. For repository-wide work, use:

```bash
bun run check-types
bun run lint
bun run format:check
bun run test
bun run build
git diff --check
```

Report each command accurately. If credentials or external services block a check, report the
exact blocker instead of claiming success.

## Maintaining guidance

When adding architecture notes, setup guides, schemas or documented problem solutions,
add their paths to the relevant scoped `AGENTS.md` immediately. Keep shared commands and
the scope index here. Update the design-system guide when changing shared UI rules.
If guidance conflicts with checked-in code or package manifests, verify actual behavior
and update stale documentation in the same change.

- **Version:** single source `version.json` + `compareSemver`
  (`packages/api/src/utils/version.ts`). No hardcoded versions. `version.checkUpdate` is
  admin-only, 5s timeout, per-isolate cache (6h ok / 10min failure; `force: true` skips it but
  reuses an answer under 60s old).

## Project Structure

- `apps/web` — Next.js frontend (public page + admin panel)
- `apps/server` — Hono API on Cloudflare Workers with tRPC
- `apps/docs` — Landing page and Fumadocs documentation site
- `apps/public/build.ts` — Local static build reusing public components; not deployable until manifest gates pass
- `packages/ui` — Custom UI component library (Base UI `@base-ui/react` + CVA + Tailwind; Radix-free), plus the logo masters in `packages/ui/brand/`
- `packages/api` — tRPC router definitions
- `packages/auth` — Better Auth configuration
- `packages/db` — Drizzle ORM schema + D1/SQLite client
- `packages/env` — Shared environment variable validation
- `packages/config` — Shared TypeScript configuration
- `packages/infra` — Alchemy IaC for Cloudflare deployment
- `packages/validators` — Shared Zod validation schemas
- `packages/email` — Email templates (React Email). Email clients do not resolve CSS variables reliably, so the palette is literal constants in the template: update them by hand when the admin's light or dark palette changes (the admin contrast test compares the dark ones)

## Commands

- `bun dev` — Start all apps via `alchemy dev` (web :3001, server :3000, docs :3002). Applies
  migrations automatically, but needs `ALCHEMY_STATE_TOKEN` (the shared `alchemy-state`
  worker) or `LINKDEN_STATE_STORE=local` (state in `packages/infra/.alchemy`). Alchemy loads `apps/web/.env` and `apps/server/.env` only in dev mode; standalone Next also loads its own `.env`/`.env.local`.
- `bun dev:web` — Start Next.js frontend only
- `bun dev:server` — Start the API with `wrangler dev` only (no Alchemy, no state token). Apply
  migrations to its local D1 by hand: see `docs/dev-tunnel-testing.md`.
- `bun dev:docs` — Start docs site only
- `bun run build` — Build all apps and packages
- `bun run check-types` — TypeScript type checking
- `bun run test` — Run Vitest test suite (note: `bun test` uses Bun's own runner, not Vitest)
- `bun run test:watch` — Run tests in watch mode
- `bun run test:coverage` — Run tests with V8 coverage + thresholds
- `bun run test:e2e` — Run Playwright e2e suite (`e2e/*.spec.ts`, split from Vitest; `PW_BASE_URL`
  overrides the web origin, `PW_API_URL` (default `http://127.0.0.1:3000`) the API origin for the
  direct `public.getPage` check). Its local web server runs `next dev` on `127.0.0.1` with the
  public URLs on the web origin and `INTERNAL_SERVER_URL` pointed at the API, so browser calls go
  through the filesystem API bridge. The signed-in specs are skipped unless you run
  `PW_ADMIN_REVIEW=1 PW_BASE_URL=http://localhost:3001 bun run test:e2e` against a loopback stack
  with `DEV_LOGIN=true` and an existing admin. They save nothing: `e2e/editor-api.ts` answers the
  API from the test. Only `e2e/main-job.spec.ts` writes (its own two blocks, deleted at the end),
  and only with `PW_ADMIN_WRITES=1` too. `PW_SEED_ADMIN=1` makes the admin on an empty database.
  `PW_BASE_URL` must match `BETTER_AUTH_URL` and `CORS_ORIGIN`; see `docs/dev-tunnel-testing.md`.
  `e2e/public-page.spec.ts` needs no stack: `e2e/public-page.build.ts` builds its pages with the
  real public components, and the test serves them from the disk.
  `PW_ENGINE=webkit` or `firefox` runs the suite in Safari's or Firefox's engine (default
  `chromium`; Firefox has the desktop project only).
  `.github/workflows/e2e.yml` runs the suite on a throwaway stack for every pull request, then
  builds the web app and runs the smoke and sign-in specs again with `PW_BUILT=1` (`next start`,
  which sends the production security policy), in the desktop project only: both projects in a
  row pass Better Auth's limit, which counts 100 calls until 10 seconds are quiet. `/og` answers
  429 there, because `next start` has no Workers limiter. Between the two runs it also runs
  `e2e/engine-focus.spec.ts`, `e2e/engine-styles.spec.ts` and `e2e/block-editor.spec.ts` in
  Firefox; in Safari's engine these are a local run only. In CI a test that passes only on a
  second try fails the run. It is not part of `CI OK`, so still run it yourself before a UI
  change is done. CI's database is empty: a spec types or fakes what it needs and never relies
  on saved content.
- `bun run test:all` — Vitest then Playwright
- `bun run db:generate` — Generate Drizzle migrations (no credentials needed; contributors only).
  There is no `db:push` script: push/studio bypass the migration ledger and the 0007 trigger.
  `bunx drizzle-kit push|studio` need `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`,
  `CLOUDFLARE_D1_TOKEN` and must only target a throwaway DB. Migrations are applied by Alchemy
  (`bun dev` / `bun ship`).
- `bun db:reset` — Wipe both local dev stores (`.alchemy/miniflare` for `bun dev`,
  `apps/server/.wrangler/state` for `bun dev:server`)
- `bun ship` — Build and deploy to Cloudflare via Alchemy IaC
- `bun run destroy` — Tear down Cloudflare resources. Refuses the `prod` stage unless
  `LINKDEN_CONFIRM_DESTROY_PROD=yes`; prod D1/R2 are kept (`delete: false`) once a deploy has
  recorded it. Staging: `ALCHEMY_STAGE=<stage> bun run destroy`.
- `bun reset:password -- --email <e> [--disable-2fa] [--remote] [--db <name>]` — Reset the admin
  password. The password comes from a hidden prompt, stdin or `LINKDEN_RESET_PASSWORD` (never
  argv), is hashed with Better Auth's scrypt, signs every session out, and fails when no account
  matches. Locally it updates both dev stores; `--remote` targets `--db`, then `LINKDEN_DB_NAME`,
  then `linkden-db` (run from the repo root). `--disable-2fa` also turns two-factor off.
  An unknown or repeated flag stops the script.
- `bun reset:factory -- --confirm [--remote] [--confirm-db <name>]` — Factory-reset all data in
  one atomic batch over every data table (table list read from the DB; migrations ledger kept).
  Remote reads the database first, shows the email of its account, then asks you to type the DB
  name (or pass `--confirm-db` when not on a terminal). An unknown or repeated flag stops the
  script.
- `bun scripts/public-page-js.ts [--report]` — After `bun run build`: measure the JavaScript a
  first visit to the public page downloads. It fails over `LIMIT`, or when a part that loads on
  demand came along. CI runs it. The limit only goes down.
- `bun apps/web/src/lib/lucide-icon-nodes.generate.ts` — Write the icon drawings again after a
  `lucide-react` update. Rules in [web guidance](apps/web/AGENTS.md).

## Dev / Testing Docs

- Logo and icons: masters and usage rules in `packages/ui/brand/README.md`. After editing a master run `bunx --package=tsx tsx scripts/brand-icons.ts` (needs `rsvg-convert` and ImageMagick 7) and commit the output. Never edit a generated icon or `packages/ui/src/brand-mark.generated.ts` by hand.
- Share images: the app's own cards and their fonts (`apps/web/public/og-fonts/README.md`) follow [web guidance](apps/web/AGENTS.md); the docs site's cards (`apps/docs/scripts/share-cards/`) follow [docs guidance](apps/docs/AGENTS.md).
- Tunnel testing (view dev app on phone via cloudflared quick tunnel, single-origin
  rewrites, Playwright split suite): `docs/dev-tunnel-testing.md`. `DEV_LOGIN` cannot work
  through a tunnel, by design.
- Worker-entry route tests: `apps/server/src/__tests__/routes.test.ts` (mocks
  `@linkden/env/server`, `@linkden/db` via `createTestDb` and `@linkden/auth`, calls
  `worker.fetch` with fake RL/R2 bindings, `// @vitest-environment node`).
- Router integration tests for admin routers live in `packages/api/src/routers/__tests__/`.
- Stack drift from the Better-T-Stack template (docs app pins, `@linkden/env/web`):
  `docs/better-t-stack-drift.md`
- Current design-system guide: `DESIGN.md`, with reader-facing foundations, shared components and patterns in `apps/docs/content/docs/design-system/` (`/docs/design-system`). Update these when changing shared UI rules. Every UI change is held to its [Craft](DESIGN.md#craft) section, which includes the real screenshots to take before delivery.
- Den scenes (404, error, offline): `packages/ui/src/den-scene.tsx` and `den-scene.css`, shared by the app and the docs site. Which page uses which scene is in `DESIGN.md`.
- Design-system screenshots: `scripts/design-screenshots/README.md`. Against a disposable worktree stack (API `127.0.0.1:3100` with `DEV_LOGIN=true`, web `127.0.0.1:3101`; never 3000/3001), run `bunx --package=tsx tsx scripts/design-screenshots/seed.ts` (replaces all content) then `bunx --package=tsx tsx scripts/design-screenshots/capture.ts [group...]`; WebP output + `manifest.json` per group in `apps/docs/content/docs/design-system/images/<group>/`. Modules are read-only (saved-state captures go in `stateful`); 250 KB/image, 8 MB total. The landing page's theme images come from `build-themes.ts` then `shoot-themes.ts` in the same folder, with no stack. Docs `source.config.ts` limits meta files to `**/meta.json` so those manifests are not parsed as page meta.
- Stale local previews: development `SwRegister` reuses `retireLegacyPublicWorker` to remove only LinkDen's root worker/cache. `public/sw.js` passes loopback fetches through because development chunk URLs are mutable. Regression tests: `components/__tests__/sw-register.test.tsx`, `lib/__tests__/service-worker-policy.test.ts`, and `components/public/__tests__/retire-service-worker.test.ts` in `apps/web/src/`. See the local-preview section in the troubleshooting guide; an already controlled tab releases its controller on the next navigation.

## Compliance Audits

- GDPR compliance audit (2026-03-31, status updates 2026-10-08 and 2026-12-23): `docs/gdpr-audit.md`
- ISO 27001:2022 gap analysis (2026-03-31, status updates 2026-10-08 and 2026-12-23): `docs/iso27001-gap-analysis.md`

## Release Planning

- Changelog (dual-audience: ✨ user / 🔧 technical): `CHANGELOG.md` (mirrored in
  `apps/docs/content/docs/changelog.mdx`)
- Releases: after CI passes on a `main` commit whose `version.json` has no release yet,
  `.github/workflows/release.yml` tags that commit `vX.Y.Z` and publishes a GitHub release, which
  is what `version.checkUpdate` compares against.

## Tech Stack

- **Frontend:** Next.js 16, React 19, Tailwind CSS v4, Base UI (`@base-ui/react`)
- **Backend:** Hono, tRPC v11, Cloudflare Workers
- **Database:** Drizzle ORM, Cloudflare D1 (SQLite)
- **Auth:** Better Auth (email/password, TOTP 2FA with backup codes, optional magic link)
- **Deployment:** Cloudflare Workers (web via OpenNext + API), deployed only through Alchemy

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
