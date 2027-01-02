# Go-live checklist

Release notes live in [`CHANGELOG.md`](./CHANGELOG.md).

**One thing at a time. Each box is 15 minutes or less. Stop after each ✅.**

## Today (you, no code)

- [ ] GitHub → repo → Settings → Environments → `production` → add **secrets** (skip any that already exist): `CLOUDFLARE_API_TOKEN` (perms: Workers Scripts:Edit, Workers Routes:Edit, D1:Edit, R2:Edit, Zone:Read, DNS:Edit, SSL and Certificates:Edit), `CLOUDFLARE_ACCOUNT_ID`, `ALCHEMY_PASSWORD`, `ALCHEMY_STATE_TOKEN` (same as wolfathon), `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), and `BETTER_AUTH_URL`, `NEXT_PUBLIC_SERVER_URL` and `CORS_ORIGIN`, all three set to `https://linkden.mrdemonwolf.workers.dev` for now
- [ ] Same page → **variables**: `NEXT_PUBLIC_SITE_URL=https://linkden.mrdemonwolf.workers.dev` for now. While `SITE_DOMAIN` is **empty** the site runs on workers.dev, and the deploy refuses auth, CORS and API URLs that differ from this one
- [ ] Same page → **Deployment branches and tags** → allow only `main`
- [ ] Your email service (Resend, Brevo or Cloudflare): verify your sending domain + create an API key or token (needed for password reset)

## When the redesign PR merges (#76, staging)

- [ ] Close #72–#75; #76 replaces them
- [ ] Watch Actions → Deploy goes green (first time ever 🎉)
- [ ] Open `https://linkden.mrdemonwolf.workers.dev/api/health` → `"status":"ok"`
- [ ] Open `https://linkden.mrdemonwolf.workers.dev` right away and create your account at `/admin/setup`. The first person to create one owns the site, even if they stop before the last step
- [ ] Sign out, sign in again, then turn on two-factor under Settings → Account

## After the first deploy

- [ ] `bun dev:server` + `bun dev:web` → `/admin/setup` locally → create your account, import LinkStack export (Settings → Data → Import)
- [ ] Walk `/admin/links` on your phone through a tunnel ([`docs/dev-tunnel-testing.md`](./docs/dev-tunnel-testing.md)). Add a Featured link, a Header, an Image block
- [ ] Settings → Email → choose your email service → paste its key (and the account ID for Cloudflare) → set the from address → save → **Send a test email** to prove it

## Cutover day (15 min, reversible)

- [ ] Cloudflare DNS → `mrdemonwolf.com` zone → **delete** the existing `l` record (Custom Domain can't be created over a CNAME)
- [ ] GitHub → `production` variables → set `SITE_DOMAIN=l.mrdemonwolf.com` and `NEXT_PUBLIC_SITE_URL=https://l.mrdemonwolf.com`
- [ ] GitHub → `production` secrets → set `BETTER_AUTH_URL`, `NEXT_PUBLIC_SERVER_URL` and `CORS_ORIGIN` to `https://l.mrdemonwolf.com` (the deploy checks that all of them match)
- [ ] Actions → Deploy → open the newest run with a green check mark → **Re-run jobs** → **Re-run all jobs** → wait green. A skipped run is skipped again. If a newer run failed, or the green one is more than 30 days old, push a commit to `main` instead (Deploy has no Run workflow button; it starts after CI passes on `main`)
- [ ] `https://l.mrdemonwolf.com/api/health` → ok; `https://l.mrdemonwolf.com/admin` → login works, no loop
- [ ] Sign in with the account from staging (same database) → Settings → Data → **Import** your LinkStack export → Profile page → Blocks → **Apply new**
- [ ] Phone: open site, Share → "Add to Home Screen" works
- [ ] Make one copy by hand. The GitHub workflow sends the whole database, with its secrets, through a GitHub computer. To avoid that, use the commands under "Make a full copy yourself" in [the guide](./apps/docs/content/docs/self-hosting/nightly-copies.mdx) and skip the rest of this box. To use the workflow: Actions → **Copy the database by hand (fallback)** → Run workflow → check that `linkden-backups` has `d1/manual-<date>.sql` (the date is in UTC, so in the evening it can be tomorrow's)
- [ ] The next day: Settings → Data → **Nightly copy** shows a last copy with a time, a size and a file name, and no warning
- [ ] Restore **that** file, not the one from GitHub, into a new separate database. Do steps 1 to 3 of "Restore a nightly copy" in [the guide](./apps/docs/content/docs/self-hosting/nightly-copies.mdx), with every check in step 2, not only the counts. In step 3, delete the new database (its name starts with `linkden-restored-`) and **stop there**: the later steps move your live site to the copy. This is the first proof that a copy from your real site can be restored
- [ ] Only after both: delete `.github/workflows/backup-db.yml` in the next release. If the nightly copy fails or is missed for a week, keep the file and look at the CPU limit in the guide
- [ ] Bump `version.json` on `main` when you are ready; `release.yml` tags it and publishes the GitHub release

## Rollback (if anything's wrong)

- [ ] Cloudflare DNS → re-create the old `l` record → old site is back in about a minute. Nothing else to undo.
