# apps/docs agent instructions

Read the [root guidance](../../AGENTS.md) first. This file applies to `apps/docs/` and its descendants.

Keep the design-system articles aligned with [DESIGN.md](../../DESIGN.md) and the [web implementation](../web/AGENTS.md). Screenshot setup and capture instructions are indexed in the root guide.

## Documentation site

`apps/docs` uses the installed Fumadocs Notebook layout with a top bar, one page-tree sidebar and a table of contents. Its brand palette lives in `src/app/global.css` (`--ld-smoke` to `--ld-frost`), and its color roles equal the editor's in `apps/web/src/index.css`; `src/app/__tests__/palette-parity.test.ts` compares them, so change both together; Montserrat/Roboto/JetBrains Mono match the admin's type roles, and the mono variable is still named `--font-geist-mono`. Keep the existing deliberate dependency pins. Articles supply their title through frontmatter, so body content starts at `##` rather than repeating an H1. In `.mdx`, a name in braces outside backticks is code: the page then answers 500, and neither Vitest nor `tsc` notices. Open every page you changed.

Search is a static English Orama index exported by `src/app/api/search/route.ts`. The dialog loads `${NEXT_PUBLIC_BASE_PATH}/api/search`; the shared base path also prefixes plain logo/favicon URLs for the `/linkden` GitHub Pages build. Next links handle the configured base path. No dynamic search service is required. The dialog and the index load only when search opens (`src/components/provider.tsx`). Until then `SearchLoading` stands in with the same field in the same place, and `typed` hands its text to the dialog: change the header row of both together. `src/lib/search-index.ts` decides what is indexed: only titles, descriptions and headings of the design system, the changelog and the API reference, and no table cells that hold only code, except on the Environment variables page. It also keeps the word list of `page_id` out of the export: search groups by that field but never looks for words in it. `searchTerms` in `src/lib/search-rank.ts` leaves out common words and endings before the search, in the dialog and in `scripts/search/check.ts`. The same file orders the results in the browser (`LIST_PAGE` names the pages whose headings are separate subjects; add a new page of that kind there), and `src/lib/search-short.ts` cuts them to two short hits per page. `bun run build` runs `scripts/search/check.ts` after `next build` and stops when the index is over 300,000 bytes with gzip or a common word finds the wrong guide first. Verify both root and `/linkden` static exports, and test search results in the browser after docs/navigation changes.

The root layout starts with a "Skip to main content" link. Every page type must put `id="main-content"` and `tabIndex={-1}` on its content. `src/app/not-found.tsx` is exported as `404.html`, which GitHub Pages serves for every missing address. Each page sends a `theme-color` for a light device and one for a dark device: navy and near-black on the landing page, Ice and near-black everywhere else. Once the page runs, `src/components/theme-color.tsx` writes the one of the site's own theme into both, so the browser bar follows the theme switch. Without JavaScript it follows the device. Safari on iPhone ignores `theme-color` and takes its bar colors from the page itself; see Color mode in [web guidance](../web/AGENTS.md).

A control that needs JavaScript carries `data-ld-needs-js`, and a `<noscript>` style in the root layout hides it. On phones a plain Docs link stands in for the menu button. From 768px `DocsSidebarTop` lists every page in place of the page list, whose folders can't open.

`check-types` runs `next typegen`, then `fumadocs-mdx`, then `tsc`, in that order. Loading `next.config.mjs` starts a rewrite of `.source/` that `next typegen` does not wait for, so it can exit with `.source/server.ts` left empty, and `tsc` then fails with "is not a module" (seen in CI on 2026-12-29). `fumadocs-mdx` must be the last to write those files.

`turbo.json` caches the export (`out/**`). The build reads files outside this app: list each one under `inputs` there, or a change to it will not rebuild the site.

## Email services

- The Email page in the editor links to `#set-up-resend`, `#set-up-brevo` and `#set-up-cloudflare` in `content/docs/guide/contact-form.mdx`. Keep those anchors. That page is the one place for setup steps and free plan limits; other pages link to it.
- The table under "Email doesn't send or arrive" in `content/docs/self-hosting/troubleshooting.mdx` quotes the sentences of `packages/api/src/utils/test-email.ts`. Change both together.
- `content/docs/guide/appearance.mdx` quotes the email line of the privacy policy template, which is built from `apps/web/src/app/admin/settings/email/email-services.ts`. When a service's facts change, update that page, the service's part of `content/docs/guide/contact-form.mdx`, `content/docs/privacy-policy.mdx` and the processor register in `docs/gdpr-audit.md` too.

## Landing page

- `src/app/(home)/page.tsx` is the page. Its header is `src/components/home/site-header.tsx`, drawn by `HomeFrame` in `src/lib/layout.shared.tsx`, which the 404 page shares. The docs pages use `docsOptions()` from the same file. Lists and setup commands are in `src/components/home/content.tsx`; commands for two terminals never share a block. `HomeFrame` renders `<main>` beside the header, so the page itself must not. In light mode the navy bands and the home nav hold the old navy palette, in the one rule whose selectors start with `html:not(.dark)` in `global.css`. In dark mode they have no palette of their own and take `.dark`, which is near-black: the hosting band, the closing band and the command blocks stand on the darkest plane.
- Every image is listed in `src/components/home/captures.ts`. Most are design-system captures, so recapturing them updates this page: keep their names and sizes, and check the `--ld-crop-*` values in `global.css` if the admin's sidebar or top bar changes size.
- The 16 images in `src/components/home/themes/` show the static page builder's output. Regenerate them after a theme or public page change (section 4 of the [screenshot README](../../scripts/design-screenshots/README.md)). Theme order, names and primary colors in `captures.ts` are copied by hand from `packages/ui/src/themes.ts`; update both together.

## Search and link previews

- `src/lib/site.ts` holds the site address, title, description and home card text. The path of `siteUrl` must match `NEXT_PUBLIC_BASE_PATH` in `.github/workflows/deploy-docs.yml`; a test checks this. Keep `homeCard` in step with the landing page's headline.
- `src/components/seo/metadata.ts` builds each docs page's canonical link and share tags and the sitemap entries; `json-ld.tsx` holds the structured data. State nothing there the repository cannot prove, such as ratings or edit dates.
- There is no robots file on purpose: crawlers read `robots.txt` only at the root of the host, which this repository does not publish. Submit `sitemap.xml` in the search engines' own tools.
- Share cards: `bun run build` runs `scripts/share-cards/generate.ts` after `next build`. It writes `out/og/home.png`, `out/og/docs.png` and `out/og/docs/<slug>.png`, which are not committed, so `next dev` has none. Preview them with `bun scripts/share-cards/generate.ts <folder>` from `apps/docs`.
- Cards use the MDX `title` and `description`, the folder's `meta.json` title, the mark in `packages/ui/brand` and the fonts in `scripts/share-cards/fonts` ([sources](scripts/share-cards/fonts/README.md)). Keep both frontmatter values on one line. The build fails on a page without a card, or on a character in the title, section or description that those Latin fonts lack; the error names the card.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
