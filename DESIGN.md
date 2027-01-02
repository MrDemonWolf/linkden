# LinkDen design system

The current system is documented in the docs app at **[/docs/design-system](/docs/design-system)**, with screenshots of the running app in light and dark. This file is the repository entry point. The app source owns the actual values and behavior.

- [Overview](apps/docs/content/docs/design-system/index.mdx): the admin and public layers side by side, numbered anatomy of the editor and the public page, where each scope applies, breakpoints, the source map, and how the screenshots are made.
- [Foundations](apps/docs/content/docs/design-system/foundations.mdx): tokens, type, spacing, controls, radii, and motion.
- [Shared components](apps/docs/content/docs/design-system/components.mdx): primitives, form sections, navigation, feedback, and confirmations.
- [Layout and interaction patterns](apps/docs/content/docs/design-system/patterns.mdx): editing, saving, previews, Wallet, and public layouts.

Read those pages for exact values, states and captures. The summary below is the short version, with the visual direction and the [craft rules](#craft).

## Source ownership

| Source | Owns |
| --- | --- |
| `apps/web/src/index.css` | Semantic tokens, admin/public scope overrides, sizing, reduced motion |
| `apps/web/src/app/admin/layout.tsx` | Montserrat/Roboto admin font variables |
| `apps/web/src/public-fonts.css` and `apps/web/public/fonts/` | Local Sora/DM Sans fonts shared by Next and static output |
| `apps/web/public/og-fonts/` | Fonts for the generated share images ([README](apps/web/public/og-fonts/README.md)) |
| `packages/ui/brand/` with `scripts/brand-icons.ts` | The LinkDen mark's master files, and the script that makes every icon from them ([README](packages/ui/brand/README.md)) |
| `apps/web/src/components/ui/` | Base UI/Tailwind web primitives |
| `packages/ui/src/` | Shared Checkbox, Switch, Avatar, Tabs, the den scenes, class merging, theme and banner catalogues |
| `apps/docs/src/app/global.css` | The docs and landing page's copy of the palette |
| `apps/web/src/components/admin/` | Shell, pages, forms, navigation, and previews |
| `apps/web/src/components/public/` | Public renderer shared by preview, live page, and static output |
| `packages/validators/src/` | Accepted settings, limits, block configuration, and pass rules |

Reuse these sources. Do not add a parallel token file, component library, renderer, or design-system route in the product app.

## Current visual direction

LinkDen is a dark den with the light on. The frame is navy in light mode and near-black in dark, the work is on calm Ice or near-black ground, and one thing is lit. When two choices both follow the rules in this file, pick the one that fits this table.

| Subject | Direction |
| --- | --- |
| Rank | On Page and Design the owner's page is the richest thing on screen. The work column is at most 760px, beside a preview of 300px, or 390px on wide windows. Editor controls stay flat and matte beside it. |
| Accent | One filled primary button per view, and one more in an open dialog. Selected items use the accent fill with an `accent-foreground` edge, or a 3px bar in list rows. A switch that is on has a primary edge and thumb on the accent fill, never a primary track. |
| Rhythm | 8 to 16px inside a group, 24px between groups. A Heading block starts a visible section. |
| Type | Montserrat 700 at 28, 24 and 18px for page, card, dialog and Heading block titles, and for the owner's initials. The site's name beside the mark is Montserrat 600. The title at the top of the landing page is Montserrat 800. Roboto at 14, 13 and 12px for everything a person reads or presses. JetBrains Mono for exact values. Size carries the rank, not color. |
| Edges | One frame around a group, dividers inside it. No card in a card. |
| Doorway arch | The landing page only: hero, theme picker, closing band. Never in the editor or on sign-in. |
| Den scenes | The 404, error and offline pages only. |
| Empty states | Words and the next action. No scenes and no mascot in the editor. |
| Motion | The editor moves only to explain a change, in 120, 180 or 260ms. The landing hero lights up once. System scenes play once. |

### Color

- The palette comes from the MrDemonWolf brand guide. Values and roles are in [Foundations](apps/docs/content/docs/design-system/foundations.mdx).
- Light: Ice ground `#EFF7FF`, white cards, Brand Navy text `#0A1633`, Deep Blue actions and focus `#0D4D8C`. Sky Blue `#3AAEE3` is only 2.52:1 on white, so in light mode it is never text, a focus outline or a fill under white text.
- Dark: near-black with a hint of blue, in five planes. Each is one step lighter than the one under it: sidebar `#090B10`, ground `#0D1017`, cards `#161A23`, inset `#212631`, dialogs, sheets and menus `#252B38`. Text is `#E9EEF5` and borders are `#323A4A`. On a dialog, sheet or menu the inset takes the card color: a well, like the fields.
- In dark, blue marks what is live, selected or ready to press, and links and neutral facts (`info`): Sky Blue actions `#3AAEE3` with navy text, Frost links and Frost text `#90DDFC` on the selected fill `#16324F` (8.69:1), and the Frost focus outline. The current sidebar item is the exception: a neutral fill `#1B212C` with a Sky Blue bar and icon. Keep the planes at their hint of blue and no bluer. On navy planes that blue had nothing to stand out from.
- The sidebar is dark in both modes: navy `#0A1633` in light, near-black `#090B10` in dark. `.admin-scope [data-slot="sidebar"]` gives the shared roles their on-dark values, and a second rule for dark makes its quiet text and control edges neutral.
- Several tokens share a value. Pick one by what you are drawing, not by its color. The table is in [Foundations](apps/docs/content/docs/design-system/foundations.mdx#pick-a-token-by-its-meaning).
- Only two small marks are filled with `--primary` besides the main button: the 16px switch thumb and the 18px checked checkbox. Everything else that is on or selected uses `--accent` with an `--accent-foreground` edge.
- Hover and pressed come from the `state-layer` utility on the control itself. Never put it on an element that contains another control. There is no background utility for the state tokens.
- Status text sits on its own subtle fill, such as `text-destructive` on `bg-destructive-subtle`. In dark the four fills are quiet tints of their own hue: blue, green, amber and red. Color alone does not replace words or an icon.
- Focus is a 2px outline in `--ring` at full strength, from the `focus-ring` utilities. Do not draw a second one.
- In dark, selected text is white on `#397AB1`: 4.6:1 for the text, and the highlight at least 3:1 against every plane, from the sidebar to a dialog. The two limits leave little room, so change the color only with the test. The browsers' own dark highlight left quiet text under 4.5:1 and showed at 1.9:1 on a dialog. Light mode keeps the browser's highlight.
- `--input-border` marks form controls and outline Buttons. `--input` is a fill only.
- The owner's picture is a circle with a thin ring: Deep Blue on the light header, Sky Blue in the sidebar and in dark mode. With no photo it shows the owner's initials in Ice on a Deep Blue to Navy gradient. `OwnerAvatar` and the `--avatar-*` tokens carry it, and no other part of the editor uses that gradient.
- `admin-palette-contrast.test.ts` checks the pairs in both modes, at rest, hovered and pressed. Keep the tokens it reads as plain `#RRGGBB` values.
- Public pages keep their own theme and saved colors. `.public-scope` restores public type, radii and controls inside the editor's preview. Public color settings never recolor the editor.
- The docs and landing page repeat the editor's palette in `apps/docs/src/app/global.css`. The pairs are listed in Foundations.

### Type and controls

- Never go below 12px in the editor. Instructions are 13px. Controls and body text are 14px, and fields have 16px text on touch and narrow windows.
- Public headings and body use Sora and DM Sans. The Wallet pass uses the system font, because it is a picture of an Apple product.
- With a mouse from 768px, controls are 36px high, compact ones 32px and large ones 44px. On touch and on narrow windows all are 44px. Use the shared components, never a height for one page.
- An error message is a sentence and ends with a full stop: "Enter your email.", "Fill this in." One that ends with an example, such as an address, has none ("Enter a web address, like https://example.com"), so the full stop is not read as part of the example. Labels, buttons, titles and the count in the save bar ("1 field needs fixing") have no full stop.

### Pages outside the editor

- The 404, root error and `/offline` pages use the editor's palette and fonts through `BrandPage`, with a den scene above the message (`DenScene` in `packages/ui`) and no logo. The den's light carries the meaning. Lit, the site is fine and the address is wrong. Dark, the site has a fault. A broken cable means the reader's connection.
- The docs 404 uses the `signpost` scene. Do not use a scene in the editor, on the card shown when an owner's page can't load, or in the static 404. That card (`PageLoadError`) and that page stand in for the owner's site, so they carry no LinkDen name or mark.
- Sign-in, reset and setup share `AuthFrame`: one 420px card with the site's own logo, 960px for the setup step that has a preview. Keep the code and backup-code step, and keep the development sign-in local.

## Craft

These rules hold for every surface. When one has a token or a component, use that and do not write the value again.

- **Radius follows size.** In the editor: 6px for items inside a control or menu (`rounded-sm`), 8px for buttons, fields and tiles (`rounded-md`), 12px for menus, dialogs, toasts, the save bar, alerts, notice strips and the items of the sidebar (`rounded-lg`), 16px for cards (`rounded-xl`). A part that follows its frame's corner has the frame's radius less the gap between them. Parts of one kind share one radius. Only pictures of people, badges, filter chips, dots, switch tracks, the pill behind the current tab of the phone tab bar and the publishing status are fully round. Buttons and fields are not. The public page's dialogs have a 28px corner at every text size (`DIALOG_RADIUS`), so it never cuts the focus ring of Close.
- **Layout spacing has seven steps:** 4, 8, 12, 16, 24, 32 and 48px. Parts of a group are 8 to 16px apart and groups 24px, so the group is visible without a frame. `Card` and `PageShell` carry these. Text never touches an edge, and spare space goes to the outside of the window.
- **Everything lines up.** A heading, its text and its controls share one left edge. A card's icon is 16px, muted, 8px before its title, and has no tile behind it. The parts of a list row are in the same place in every row. A drag handle is 28px wide, 44px on touch.
- **One thing leads.** Each view has one title, one filled button and one place to look first. Weight is for titles and what is current. Secondary text uses `--muted-foreground`, which stays above 4.5:1. Numbers in a list or a count use tabular figures.
- **Color and decoration explain.** No glow and no blur in the editor, and no gradient besides the owner's picture and the picture of a theme or banner. Shadows come from `--shadow-surface`, `--shadow-overlay` and `--shadow-modal`. A state always has words, an icon or a shape besides its color. Put dividers inside one frame before you add a second frame.
- **It looks like LinkDen.** The dark den with one light on, the wolf, the doorway on the landing page and the owner's own page are the identity. Pictures show the real product with the sample profile. Do not write numbers, quotes or features that are not true.
- **Look at it before you call it done.** Open a browser and take real screenshots at a computer, a tablet and a phone size (1440 × 900, 820 × 1180 and 390 × 844), in light and dark. Check radius, spacing, alignment, focus, decoration and overflow in them. Fix what you see and take them again. Reading the code is not a check.

## Layout contracts

- `AdminShell` owns one main landmark, the navigation, a top bar of at least 64px, the shared footer and the preview slot. `PageShell` gives 16px between a page's parts, 24px from `sm`. `DestinationHeader` gives the heading, its description, the actions and the section tabs, all from `NAV_ITEMS`.
- The sidebar is 224px from 1280px, where it can be folded, and an 80px rail with labels from 768px. Below that there are four bottom tabs. Name, version and development details belong in `AdminFooter`, not in the account menu.
- `CardHeader` and `CardContent` own the aligned gutters. `CardTitle` is a native `h2`, or `h3` for a subsection. Do not nest it inside another heading. `FieldGroup columns={2}` splits at its own 480px container width. Theme choices keep their sample colors visible, and layout choices show small diagrams.
- Every settings page has one `StickySaveBar`, also when it holds more than one form. An error never disables Save. A save stores the owner's changes. "Published" needs a verified publish.
- Sections of a destination, Settings among them, are `SubTabs` at every width. There is no second column of navigation.
- Editing pages call `usePreviewSlot`, and the shell draws the same registration in the preview column and in the sheet below 1024px. `PagePreview` draws the real `PublicPage` through `PublicPagePreview`, 390px wide, scaled down to fit and never up. Keep its controls unscaled, add no phone around it, and keep entrance animation off inside the editor. The column is 300px at `lg` and 390px at `xl`. Wallet uses 320px and 425px.
- Settings → Wallet pass previews the pass itself. Shared limits and content rules stay in `packages/validators/src/wallet.ts`. The preview does not prove signing or installation, and downloads are for the signed-in owner only.
- From 1024px (64rem, so later when the browser has larger text) the block editor takes the place of the block list in the work column, and the preview stays beside it. Below that it opens in a sheet with its own Preview button. Its footer has the same words as the save bar.
- A choice tile has an `--input-border` edge when off. When on it has an `--accent-foreground` edge, the accent fill and a check mark.
- A row that is hidden from the page has a muted title. Do not fade the text of a row that can still be edited.
- In the editor, a link or button that stands alone and opens the public page or another site in a new tab has the `ArrowUpRight` icon. A button has it before the words, a text link after them. A link inside a sentence, a link to the LinkDen guide and a link to another admin page have none. The privacy and terms links on the sign-in pages, a toast's button and the public page do not take it. Every link that opens a new tab ends with the hidden words " (opens in new tab)".
- The public page is `PublicPage`, rendered on the server. Six small parts run in the browser: `share-button`, `consent-loader`, `embed-gate`, `contact-form-loader`, `privacy-button` and `shader-banner`. `pagePalette` gives both color modes as CSS variables, so the page needs no script to show the right one.
- Public `page_layout=split` gives a sticky 320px profile column and one list of blocks from a container width of 896px, with a 32px gap. `stacked` puts the profile above the blocks. Narrow pages always stack.
- Public Admin, Share and color mode controls share one row above the content: Admin at the left for the signed-in owner, Share and color mode at the right. They scroll with the page and never cover it.
- Public images default to contain. Cover crops to fill. The same renderer serves the live page, the preview and static output.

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
