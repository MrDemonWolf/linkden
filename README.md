# LinkDen - Self-Hosted Link-in-Bio Platform

LinkDen is an open-source page for your links that you host yourself
on Cloudflare. You edit it in a private editor with one account, and
your content stays in your own Cloudflare account: a database (D1) for
your text and settings, and file storage (R2) for your images and
nightly copies of the database. Visitors get one page with your links,
contact form and contact card.

![The LinkDen editor with its list of blocks, beside the fields of one link](apps/docs/content/docs/design-system/images/patterns/block-editor-xl-light.webp)

[See a sample page in all 8 themes](https://mrdemonwolf.github.io/linkden/#themes).

## Features

- **Blocks** - Nine types: links, headings, text, images, embeds,
  dividers, contact forms, contact cards and locations. Drag to
  reorder, hide without deleting, and schedule start and end times.
- **Live preview** - The editor draws your page with the same
  components visitors get, including changes you haven't saved.
- **Design** - 8 themes with light and dark colors, or your own colors,
  banners, custom CSS, your own branding, and a side by side or stacked
  layout on wide screens. Phones always get one column.
- **Share images** - Five templates that draw your name, bio and
  main color for link previews, or upload your own image.
- **Social links** - More than 50 networks, shown as circles or
  rounded squares.
- **Inbox** - Messages from your contact form, with optional email
  alerts through Resend, Brevo or Cloudflare and an optional CAPTCHA
  from Turnstile, reCAPTCHA or hCaptcha.
- **Contact card and Apple Wallet** - Visitors can save your details to
  their phone. With your own Apple signing keys, you can also download a
  signed Wallet pass from the editor and share it yourself.
- **Account security** - One account, two-factor sign-in with backup
  codes, a lockout after repeated wrong codes, and rate limits.
- **Privacy** - LinkDen doesn't record visits or clicks. Embeds wait for
  the visitor's consent by default.
- **Backups and import** - Download and restore your content as JSON,
  import from LinkStack, or paste links copied from another service.
  Backups list your uploaded images but do not contain the files.
- **Static publishing (optional)** - Serve your page as ready-made
  files and publish when you choose. This is off by default and needs
  its own setup.

## Getting Started

To put your page online, follow
[Deploy your page](https://mrdemonwolf.github.io/linkden/docs/self-hosting/deploy).
For updates, costs, backups and static publishing, read the
[Cloudflare guide](https://mrdemonwolf.github.io/linkden/docs/self-hosting/cloudflare).
All settings are in the
[environment variable list](https://mrdemonwolf.github.io/linkden/docs/self-hosting/environment-variables).
The other guides are in the
[documentation](https://mrdemonwolf.github.io/linkden/docs). Its source is in `apps/docs/content/docs`.

To try LinkDen on your computer:

1. Clone the repository and install its dependencies.
2. Add the local environment files from [Setup](#setup).
3. Apply the database migrations.
4. Start the API and the web app.
5. Open `http://localhost:3001` and create your account.

## Usage

| Local service | Address                       |
| ------------- | ----------------------------- |
| Your page     | `http://localhost:3001`       |
| Editor        | `http://localhost:3001/admin` |
| API           | `http://localhost:3000`       |
| Website, docs | `http://localhost:3002`       |

Until the site has an account, the home page redirects to
`/admin/setup`. The first person to create an account owns the site, so
create yours right after your first deploy. Then turn on two-factor
sign-in under **Settings → Account**.

The editor has four areas:

- **Page** - Blocks, profile and social links.
- **Design** - Theme, banner, branding and sharing.
- **Inbox** - Messages from your contact form.
- **Settings** - Account, email, spam protection, Wallet pass and data.

### Deployment

`bun run deploy` creates or updates the Cloudflare resources and
applies pending migrations. It changes a live account, so check the
account, state store and environment values first. To keep the Alchemy
state on your own computer, set `LINKDEN_STATE_STORE=local`.

A custom domain is optional. Without one, the page and editor both run
on the web Worker's `workers.dev` address.

By default, the web Worker builds your page on each visit, so saved
changes show right away. Static publishing is separate and optional.
`bun run build:public` only writes local files and does not deploy them.
The publishing workflow is pinned to `MrDemonWolf/linkden`, so forks
need to adapt it.

## Tech Stack

| Layer        | Technology                                               |
| ------------ | -------------------------------------------------------- |
| Frontend     | Next.js 16.5, React 19.3, Tailwind CSS 4.3, Base UI 1.10 |
| API          | Hono 4.13, tRPC 11, Zod 4                                |
| Auth         | Better Auth 1.7                                          |
| Database     | Drizzle ORM 0.45, Cloudflare D1                          |
| File storage | Cloudflare R2                                            |
| Email        | React Email templates, Resend, Brevo or Cloudflare       |
| Docs         | Fumadocs 16                                              |
| Hosting      | Cloudflare Workers, OpenNext, Alchemy                    |
| Tooling      | Bun 1.3.14, Turborepo 2, TypeScript 6, Biome 2           |
| Testing      | Vitest 4, Playwright 1.66                                |

## Development

### Prerequisites

- Bun 1.3.14, the version pinned in `package.json`
- Node.js 24, the version in `.node-version`
- OpenSSL, or another way to generate a random secret
- A Mac or Linux terminal. On Windows, use [WSL](https://learn.microsoft.com/windows/wsl/install)

The setup below does not need a Cloudflare account.

### Setup

1. Clone the repository and install dependencies.

```bash
git clone https://github.com/MrDemonWolf/linkden.git &&
  cd linkden &&
  bun install --frozen-lockfile
```

2. Generate a secret with `openssl rand -base64 32`, then create
   `apps/server/.dev.vars`. Never commit this file.

```bash
BETTER_AUTH_SECRET=replace-with-your-generated-value
BETTER_AUTH_URL=http://localhost:3001
CORS_ORIGIN=http://localhost:3001
```

3. Create `apps/web/.env.local`.

```bash
NEXT_PUBLIC_SERVER_URL=http://localhost:3001
NEXT_PUBLIC_SITE_URL=http://localhost:3001
INTERNAL_SERVER_URL=http://127.0.0.1:3000
```

4. Apply the migrations to your local database. If you are upgrading an
   existing one, export it first.

```bash
bun run --cwd apps/server wrangler d1 migrations apply linkden-db --local
```

5. Start the API.

```bash
bun run dev:server
```

6. Open a second terminal in the same folder and start the web app.

```bash
bun run dev:web
```

Open the app at `localhost`, matching the addresses above, so sign-in
works.

### Development Scripts

- `bun run dev` - Start every app through Alchemy. This needs
  `LINKDEN_STATE_STORE=local` or an `ALCHEMY_STATE_TOKEN`.
- `bun run dev:web` - Start the web app.
- `bun run dev:server` - Start the API with Wrangler.
- `bun run dev:docs` - Start the landing page and docs site.
- `bun run build` - Build all apps and packages.
- `bun run build:public <input.json> <out>` - Build static public
  files on your machine.
- `bun run db:generate` - Generate a migration from schema changes.
- `bun run db:reset` - Delete the local databases and uploaded images of
  both `bun run dev` and `bun run dev:server`.
- `bun run deploy` - Deploy to Cloudflare.
- `bunx --package=tsx tsx scripts/brand-icons.ts` - Rebuild every icon
  after editing the logo files in
  [`packages/ui/brand`](./packages/ui/brand/README.md). It needs
  `rsvg-convert` and ImageMagick 7.

Password recovery and factory reset are covered in
[troubleshooting](https://mrdemonwolf.github.io/linkden/docs/self-hosting/troubleshooting).
There is no `db:push` script, because it would skip the migration
history.

### Code Quality

- `bun run check-types` - Check TypeScript in strict mode.
- `bun run lint` - Lint with Biome.
- `bun run format:check` - Check formatting with Biome.
- `bun run test` - Run the Vitest suite. `bun test` starts a different
  runner.
- `bun run test:coverage` - Run Vitest with coverage thresholds.
- `bun run test:e2e` - Run the Playwright suite. The signed-in editor
  tests need `PW_ADMIN_REVIEW=1`; see
  [`docs/dev-tunnel-testing.md`](./docs/dev-tunnel-testing.md).

GitHub Actions is set up to run the type check, coverage, lint, format
check and build on every pull request. Read [`AGENTS.md`](./AGENTS.md)
and [`DESIGN.md`](./DESIGN.md) before changing code or UI. Changes are
recorded in [`CHANGELOG.md`](./CHANGELOG.md).

## Project Structure

```text
linkden/
├── apps/
│   ├── web/          # Next.js public page and editor
│   ├── server/       # Hono API Worker
│   ├── public/       # Static public build and publisher
│   └── docs/         # Landing page and Fumadocs documentation
├── packages/
│   ├── api/          # tRPC routers
│   ├── auth/         # Better Auth configuration
│   ├── config/       # Shared TypeScript configuration
│   ├── db/           # Drizzle schema and migrations
│   ├── email/        # React Email templates
│   ├── env/          # Environment variable validation
│   ├── infra/        # Alchemy deployment
│   ├── ui/           # Shared UI components, themes and logo files
│   └── validators/   # Zod schemas and the settings registry
├── docs/             # Contributor and compliance notes
├── e2e/              # Playwright tests
├── scripts/          # Recovery, build, icon and screenshot scripts
└── version.json      # Current version
```

## License

![GitHub license](https://img.shields.io/github/license/MrDemonWolf/linkden.svg?style=for-the-badge&logo=github)

LinkDen is available under the [MIT License](./LICENSE).

## Contact

Questions or feedback?

- Discord: [Join my server](https://mrdwolf.net/discord)
- Bugs: [Open an issue](https://github.com/MrDemonWolf/linkden/issues)

Made with love by [MrDemonWolf, Inc.](https://www.mrdemonwolf.com)
