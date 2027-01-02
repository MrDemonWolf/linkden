# packages/db agent instructions

Read the [root guidance](../../AGENTS.md) first. This file applies to `packages/db/` and its descendants.

Migration rollout and rollback rules live in [infra guidance](../infra/AGENTS.md). Atomic writes follow [API guidance](../api/AGENTS.md); authentication uses [auth guidance](../auth/AGENTS.md). Do not apply migrations to an existing database merely because source migrations changed.

- **Single admin, enforced in the DB.** A `BEFORE INSERT` trigger on `user`
  (`packages/db/src/migrations/0007_single_admin_trigger.sql`) aborts a second
  insert; middleware 403 is just a nicer message. Not middleware-only. First run
  is WordPress-style on purpose: no setup token, whoever creates the first
  account at `/admin/setup` owns the site, so the owner does it right after deploying.

- **Test DB:** integration tests use the in-memory libsql helper
  `@linkden/db/testing` (`createTestDb`). Coverage floors (per glob: api utils, routers,
  validators, server lib, upload-validation, retention, infra deploy-config, scripts/lib) are
  enforced in `vitest.config.ts`; Vitest excludes `.claude/**` worktrees. Run `bun run test` /
  `bun run test:coverage` (NOT `bun test`). CI runs `test:coverage` in four shards with the floors off, then enforces them on the merged report.

- **Nightly copy.** `src/database-dump.ts` writes the whole database as SQL: tables, rows, then indexes and triggers. Every row is read in one D1 batch, so the copy holds one moment; never read a table in pages, because a click could then arrive without its block. The rows must fit in the Worker's memory, so a database over `MAX_DUMP_BYTES` is refused, not cut short: the size is checked first and again in the batch that reads the rows, counted the same way both times (text with control characters counts six times). D1 refuses an expression more than 100 levels deep, so long sums are nested in halves. The dump reads the schema from `sqlite_master`, so a new table is copied without a change here, but its round-trip test fails until the table has a row in the fixture. D1 refuses a statement over 100,000 bytes, so long text is appended in pieces. A row whose binary values pass 30,000 characters as hex stops the copy: do not store large blobs in D1. Never call a pragma function (`pragma_table_info`, `pragma_foreign_key_list`) on a `_cf_` table: D1 keeps its own there and fails the whole query with SQLITE_AUTH. Leave them out in the SQL, because libsql in the tests does not refuse them. The run, the bucket and the status are described in [server guidance](../../apps/server/AGENTS.md).
