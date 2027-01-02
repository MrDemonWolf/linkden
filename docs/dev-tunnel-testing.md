# Dev tunnel testing — view a devbox app on any device

Portable recipe for exposing a dev server running on a remote devbox to a
phone/tablet through a Cloudflare **quick tunnel**. Written for LinkDen but the
pattern applies to any project on the box.

## The idea

```
phone ──HTTPS──> xxxx.trycloudflare.com ──> cloudflared (devbox) ──> localhost:PORT
```

- `cloudflared tunnel --url http://localhost:PORT` — no account, no DNS, no
  config. Prints a random `https://<words>.trycloudflare.com` URL.
- URL dies on Ctrl-C and changes every restart. Fine for dev.
- Limits: ~200 concurrent in-flight requests, ~100MB request body, no uptime
  guarantee. Not production.

## The one rule that matters: ONE public origin

If the frontend and API end up on **different** public hostnames, cookie auth
breaks (SameSite=Lax cookies don't cross sites) and CORS fights you. A quick
tunnel forwards a single port, so route everything through one origin:

- **Next.js:** explicit dev-only `beforeFiles` rewrites proxying known API paths
  to the backend (see `apps/web/next.config.ts`, gated on `DEV_API_ORIGIN`).
  They must run before the normal filesystem API bridge, whose URL fallback
  intentionally accepts only local requests.
- **Vite:** `server.proxy` does the same thing out of the box.
- **Anything else:** point the tunnel at whichever process can proxy to the
  other one.

Then set every "public URL" env var to the tunnel origin.

## LinkDen quickstart

```bash
# 1. tunnel first (you need the hostname it prints)
cloudflared tunnel --url http://localhost:3001 --no-autoupdate

# 2. paste https://<host>.trycloudflare.com into:
#    apps/server/.dev.vars  -> BETTER_AUTH_URL, CORS_ORIGIN
#    apps/web/.env.local    -> NEXT_PUBLIC_SERVER_URL, NEXT_PUBLIC_SITE_URL
#    (keep DEV_API_ORIGIN=http://127.0.0.1:3000 and
#     INTERNAL_SERVER_URL=http://127.0.0.1:3000 as-is)

# 3. start/restart both dev servers (env is read at boot)
bun dev:server   # wrangler :3000  — NOT `bun dev` (that's the Alchemy path)
bun dev:web      # next :3001

# 4. open the tunnel URL on the phone
```

First boot on a fresh DB: apply migrations first —

```bash
bun run --cwd apps/server wrangler d1 migrations apply linkden-db --local
```

### Gotchas (Next.js specific, learned the hard way)

- `NEXT_PUBLIC_*` vars are **inlined at compile time even in `next dev`** —
  changing the tunnel URL requires restarting `next dev`, not just re-saving.
- `allowedDevOrigins` in `next.config.ts` must list `*.trycloudflare.com`
  (it also lists `127.0.0.1` for Playwright's local web server) or the HMR
  WebSocket is 403'd and Fast Refresh dies (assets still load, which makes it
  confusing).
- Use `127.0.0.1`, not `localhost`, for proxy destinations — Node may resolve
  `localhost` to `::1` while the backend binds IPv4 only.
- Server-side fetches use a validated bare HTTP loopback `INTERNAL_SERVER_URL`
  when no Cloudflare API binding exists, avoiding an internet round trip. The
  binding takes priority in Cloudflare. Credentials, paths, nonlocal hosts and
  HTTPS are not accepted for this local transport setting.
- Through a tunnel, a test email through Cloudflare says it was sent, but a local
  stack never sends one. On plain `http://localhost` the answer says so.
- Rewrites buffer request bodies (default cap 10MB, 30s proxy timeout) —
  fine for normal uploads, raise `experimental.proxyClientMaxBodySize` /
  `proxyTimeout` if needed.

### Security notes (accepted tradeoffs for dev)

- The URL is unauthenticated — anyone who has it reaches the app. Obscurity
  of the random host is the only gate. Kill the tunnel when done.
- Dev login can't be used through a tunnel, by design: LinkDen registers
  `POST /api/auth/dev-login` only when `DEV_LOGIN="true"` AND `BETTER_AUTH_URL`
  is plain `http://` on a loopback host, and the endpoint 404s for any
  non-loopback `Host`. A tunnel needs an `https://` `BETTER_AUTH_URL`, so sign in
  with a real account instead.
- On a fresh LinkDen DB, complete `/admin/setup` immediately — first account
  becomes the single admin.
- With an `https://` tunnel `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` must be 32+
  characters and not a placeholder, or auth answers 503.
- Want a stable hostname + real auth? Use a **named** tunnel
  (`cloudflared tunnel login` + a domain on Cloudflare): stable host,
  path-based ingress (no rewrites needed), and Cloudflare Access (free email
  OTP gate) in front. Worth it if phone testing becomes routine.

## E2E tests against the tunnel

Playwright is split from the unit suite:

```bash
bun run test          # Vitest unit/integration only (unchanged)
bun run test:e2e      # Playwright (e2e/*.spec.ts, desktop + mobile chromium)
bun run test:all      # both
```

While the app is built against a tunnel origin, the browser must use that same
origin (CORS allows exactly one):

```bash
PW_BASE_URL=https://<host>.trycloudflare.com bun run test:e2e
```

`PW_API_URL` (default `http://127.0.0.1:3000`) is the API origin the smoke test
calls directly for `public.getPage`; override it when the API is not on local
port 3000. `PW_ENGINE=webkit` or `PW_ENGINE=firefox` runs the suite in Safari's or
Firefox's engine instead of Chromium; Firefox has the desktop project only.

Without a tunnel (plain localhost env), `bun run test:e2e` works as-is and
will boot the dev servers itself if they're not already running.

### Signed-in admin specs

The signed-in specs use dev login, so they are skipped by default. `e2e/main-job.spec.ts` also
writes two blocks and deletes them, so it needs `PW_ADMIN_WRITES=1` as well. Run them with:

```bash
PW_ADMIN_REVIEW=1 PW_BASE_URL=http://localhost:3001 bun run test:e2e
```

- `PW_BASE_URL` must be the same origin as `BETTER_AUTH_URL` and `CORS_ORIGIN`.
  Playwright defaults to `http://127.0.0.1:3001`, which the README's `localhost`
  setup rejects with 403 `Invalid origin`.
- The stack must be on a loopback host with `DEV_LOGIN=true` in
  `apps/server/.dev.vars`. They cannot run through a tunnel.
- Use a stack that already has an admin. Dev login creates a session for that
  admin; on an empty database it creates the "Dev Admin" account, which claims
  the single admin slot.
- The specs save no settings or blocks.
- Every local client shares one Better Auth rate-limit bucket: 100 session
  checks, reset after 10 seconds with no admin traffic. Two runs back to back
  can reach it. The admin shell then retries for up to 11 seconds, which the
  layout spec waits for, so expect a slower run, not a failure.
