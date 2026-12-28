# LinkDen design system

The current system is documented in the docs app at **[/docs/design-system](/docs/design-system)**, with screenshots of the running app in light and dark. This file is the repository entry point; the app source owns the actual values and behavior.

- [Overview](apps/docs/content/docs/design-system/index.mdx): the admin and public layers side by side, numbered anatomy of the editor and the public page, where each scope applies, breakpoints, the source map, and how the screenshots are made.
- [Foundations](apps/docs/content/docs/design-system/foundations.mdx): tokens, type, spacing, controls, radii, and motion.
- [Shared components](apps/docs/content/docs/design-system/components.mdx): primitives, form sections, navigation, feedback, and confirmations.
- [Layout and interaction patterns](apps/docs/content/docs/design-system/patterns.mdx): editing, saving, previews, Wallet, and public layouts.

Read those pages for exact values, states, and captures; the summary below is the short version.

## Source ownership

| Source | Owns |
| --- | --- |
| `apps/web/src/index.css` | Semantic tokens, admin/public scope overrides, sizing, reduced motion |
| `apps/web/src/app/admin/layout.tsx` | Montserrat/Roboto admin font variables |
| `apps/web/src/public-fonts.css` and `apps/web/public/fonts/` | Local Sora/DM Sans fonts shared by Next and static output |
| `apps/web/public/og-fonts/` | Fonts for the generated share images ([README](apps/web/public/og-fonts/README.md)) |
| `packages/ui/brand/` with `scripts/brand-icons.ts` | The LinkDen mark's master files, and the script that makes every icon from them ([README](packages/ui/brand/README.md)) |
| `apps/web/src/components/ui/` | Base UI/Tailwind web primitives |
| `packages/ui/src/` | Shared Checkbox, Switch, Avatar, Tabs, class merging, theme and banner catalogues |
| `apps/web/src/components/admin/` | Shell, pages, forms, navigation, and previews |
| `apps/web/src/components/public/` | Public renderer shared by preview, live page, and static output |
| `packages/validators/src/` | Accepted settings, limits, block configuration, and pass rules |

Reuse these sources. Do not add a parallel token file, component library, renderer, or design-system route in the product app.

## Current visual direction

- "Lights on": the den is navy, and blue light marks what is live, selected or ready to press. The palette comes from the MrDemonWolf brand guide.
- Admin light: Ice ground `#EFF7FF`, white cards, Brand Navy text `#0A1633`, Deep Blue actions and focus ring `#0D4D8C`. Sky Blue `#3AAEE3` is only 2.52:1 on white, so in light mode it is never text, a ring or a fill under white text.
- Admin dark: Brand Navy ground `#0A1633`, cards `#112446`, inset `#1A3158`, Ice text `#EFF7FF`, Sky Blue actions `#3AAEE3` with navy text, Frost focus ring `#90DDFC`. The cards are Wolf Smoke (`#0D2A56`) pulled toward neutral so they do not outweigh the page preview.
- The sidebar is navy in both modes (`#0A1633` light, `#070F23` dark). `.admin-scope [data-slot="sidebar"]` swaps the shared text, border, primary and ring roles for on-navy values. An on Switch has a Frost thumb in light and a navy thumb in dark (`--switch-thumb-on`).
- The 404, root error and `/offline` pages use the admin palette and fonts through `BrandPage` (`apps/web/src/components/brand-page.tsx`), with the mark above the message. The base palette keeps neutral surfaces with the same primary and ring colors. It is what the card shown when an owner's page cannot load (`page-load-error.tsx`) uses: that card stands in for the owner's page, so it carries no LinkDen mark.
- Draw keyboard focus with `--ring` at full strength; a half-strength ring falls below 3:1 on light surfaces. The filled primary Button adds a 2px gap, because in light the ring is the same Deep Blue as the fill.
- Use `--accent-foreground` for text on a primary tint (Frost in dark, the same as primary in light). Sky Blue text on its own 10% tint drops below 4.5:1 on inset and popover surfaces.
- The destructive Button is a red tint: 10% in light and 15% in dark, or 15% and 22% on hover. The hover tints are near the limit: much stronger ones take the red text below 4.5:1.
- A hidden block's row fades only its icon and mutes its title. Do not fade the text of a row that can still be edited.
- `admin-palette-contrast.test.ts` checks the contrast pairs in both modes, including these tints and rings. Keep the tokens it reads as plain `#RRGGBB` values.
- Public pages keep their selected theme and saved color overrides. `.public-scope` restores public typography, radii, and control fallbacks within the editor preview. Public theme controls do not recolor the admin.
- Admin titles of 18px and up use Montserrat: 700 for the page title, 600 for section headings. Everything smaller, including `h3` labels, uses Roboto, except the 14px site name in the sidebar, which is Montserrat. Instruction paragraphs are 13px; counters and small labels keep the 12px floor. The 404, root error and offline pages use the admin fonts. Public headings/body use Sora/DM Sans. Counts, addresses and codes use JetBrains Mono. The Wallet pass card uses the system/SF font stack.
- Standard desktop fine-pointer controls are 36px, compact controls 32px, and narrow/coarse-pointer controls at least 44px. Inputs and selects use 16px text on touch layouts. The Textarea minimum fits three lines (80px, or 90px at the 16px size), and on touch it grows with its text up to 320px. Confirmation dialog titles use the shared 14px medium default. Use the shared components instead of per-page height overrides.
- `--input-border` identifies form controls and outline Buttons; `--input` is fill only. Preserve visible keyboard focus and label/error associations. Color alone does not replace state text.
- Admin cards are matte, bordered surfaces. Keep decorative entrance animations off admin pages, charts, and forms. Real pending indicators and functional transitions remain; honor reduced motion in both CSS and JavaScript.

## Layout contracts

- `AdminShell` owns one main landmark, navigation, a 64px top bar, shared footer, and the preview slot. `PageShell` supplies 16px vertical rhythm, increasing to 24px from `sm`; `PageHeader` supplies the page heading and actions.
- The 224px sidebar uses 6px item gaps; path-based sub-tabs use 4px gaps. `NAV_ITEMS` is the common destination source. Branding/version/development metadata belongs in `AdminFooter`, not the account menu.
- `CardHeader` and `CardContent` own aligned gutters. Form-section headings use a muted 16px icon without an icon tile or a separate header band. Theme selections keep their sample colors visible; layout choices show miniature diagrams. Empty custom CSS starts collapsed; validation opens it and preserves the current text while editor chunks load. `CardTitle` renders a native `h2`, or `h3` for a subsection; do not nest it inside another heading. `FieldGroup columns={2}` splits at its own 480px container width.
- Settings pages share `useSettingsForm`, `useUnsavedChanges`, and one `StickySaveBar`. Save changes authoring data; verified publication status requires a publication receipt.
- Settings navigation uses a side column only when its own content area is at least 760px wide; below that it uses scrolling tabs, including beside the Wallet preview.
- Editing pages call `usePreviewSlot`; the shell renders the same registration in its desktop rail and mobile sheet. `PagePreview` uses the real `PublicPage`. Its plain document viewport renders at 390px, fits the available width, and caps scrolling at 570px, less in the rail when the window is low. Keep the toolbar unscaled and omit phone chrome and outer preview cards. Disable public entrance animations inside the editor. The rail is 300px at lg and 390px at xl; Wallet uses 320px/425px.
- Settings → Wallet previews the pass card itself. Shared pass limits and content resolution stay in `packages/validators/src/wallet.ts`. The preview does not prove signing or installation; downloads remain authenticated admin actions.
- The block editor opens in the rail from 1024px and in a bottom sheet below it. The sheet has its own Show preview and Back to editor action, and the footer with Save Changes stays pinned.
- Choice tiles (layout, icon shape, banner, social image) use `border-border` when off and `border-primary bg-primary/5` when on.
- Public `page_layout=split` gives a sticky 320px profile column and one full-width block stack from a 896px container width. `stacked` puts profile above blocks. Narrow pages always stack. Sections use vertical lists, including saved legacy grid/carousel settings.
- Public Admin, Share and theme controls share an in-flow toolbar within the centered page container, above the content: Admin at the left (signed-in owner only), Share and theme at the right. They never float over the profile or blocks.
- Public images default to contain; explicit cover crops to fill. The same renderer and theme projection serve Next, inline preview, and static output.
- Login/reset-password stay compact with ordinary site branding. Dedicated login-logo/background controls are removed, with legacy records preserved for backups. Keep the TOTP/backup-code step and local-only development-login safeguards.

## Screenshots

Every image in the design-system docs is a capture of the real app with synthetic sample content (Rowan Ellis of Ellis Studio, `example.com` links, generated images). The workflow lives in `scripts/design-screenshots/` and its [README](scripts/design-screenshots/README.md):

1. Start a disposable stack from a separate worktree (API on `127.0.0.1:3100` with `DEV_LOGIN=true`, web on `127.0.0.1:3101`). Never use your normal `bun dev` stack on 3000/3001.
2. `bunx --package=tsx tsx scripts/design-screenshots/seed.ts` resets that stack to the sample state. It replaces all content.
3. `bunx --package=tsx tsx scripts/design-screenshots/capture.ts [group...]` writes WebP files to `apps/docs/content/docs/design-system/images/<group>/` (`overview`, `foundations`, `components`, `patterns`, `stateful`) and records each in the group's `manifest.json`.

Captures are read-only (open, type, discard; never save or toggle instant-save switches); anything that needs saved state belongs to the `stateful` group. Budgets: 250 KB per image and 8 MB for the images folder. Look at every changed image before committing it. Embed captures with `<Screenshot light dark alt caption>` and `<ScreenshotGrid>` (`apps/docs/src/components/screenshot.tsx`); the overview page's Screenshots section has the details.

## Change and verify

Update source first, then the relevant docs page, then recapture the affected screenshot group. Reuse validators for accepted values and limits. Check light/dark, desktop/touch, focus and error states, actual public output, and reduced motion for affected surfaces. A screenshot or local preview is not proof of publication, pass signing, or a live integration.

## Editor references

The November 2026 layout pass uses [Linktree's edit, preview and publish flow](https://linktr.ee/help/articles/af29e4df-preview-publish-changes), [Carrd's canvas and contextual properties panel](https://carrd.com/docs/building/overview), and [Bio Sites section organization](https://mobbin.com/screens/8e402b26-17d8-47ca-954b-cd5b0be88ca3) as workflow references. Keep LinkDen's existing Wallet, Inbox, embed and publication contracts. The primary editing action belongs above the content list; detailed controls stay beside their subject.
