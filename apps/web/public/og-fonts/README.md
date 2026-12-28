# Share image fonts

Static TrueType fonts for the `/og` share image. The live route reads them through the
Worker's static assets, or from disk in development; the offline renderer
(`apps/public/og-render.ts`) reads the same files from disk. The list is `OG_FONT_FILES` in `apps/web/src/lib/og-template.tsx`.

They are separate from `../fonts` because the image renderer cannot read WOFF2 or variable
fonts, and because the static site build copies everything in `../fonts` to every published
page, which never needs these files.

| Files | Font version | Source |
| --- | --- | --- |
| `sora-latin-700.ttf`, `sora-latin-ext-700.ttf` | Sora 2.000 | Fontsource `sora` 5.3.0, from `cdn.jsdelivr.net/fontsource/fonts/sora@latest/`, fetched 2026-12-24 |
| `dm-sans-latin-400.ttf`, `dm-sans-latin-500.ttf`, `dm-sans-latin-ext-400.ttf`, `dm-sans-latin-ext-500.ttf` | DM Sans 4.004 | Fontsource `dm-sans` 5.3.0, from `cdn.jsdelivr.net/fontsource/fonts/dm-sans@latest/`, fetched 2026-12-24 |
| `geist-400.ttf` | Geist 1.800 | Copied from `next/dist/compiled/@vercel/og` in Next.js 16.5.3. Used only for characters the other files lack |
| `geist-700.ttf` | Geist 1.900 | `Geist-Bold.ttf` from the `geist` 1.10.0 npm package, from `registry.npmjs.org/geist`, fetched 2026-12-24. Used only for letters in names that Sora lacks, such as Vietnamese and Cyrillic |

All three families are under the SIL Open Font License 1.1: see `sora-OFL.txt`,
`dmsans-OFL.txt` and `geist-OFL.txt` (both Geist files). The files are unmodified.
