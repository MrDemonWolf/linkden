# LinkDen mark

Two chain links cross, and where they cross they make a wolf's face. One link is always
Sky Blue. The other is navy on light grounds and Ice on dark ones. The gaps inside the
links are the eyes. At 28 px and up, a thin gap at each crossing shows which link is on top.

Concepts were generated with GPT-6.3 Astra, then redrawn by hand as vectors. The links are
exact lines and arcs. The ears, cheeks and nose are drawn curves.

## Which file to use

| File | Use |
| --- | --- |
| `mark.svg` | 28 px and up on white, Ice or light grey |
| `mark-on-dark.svg` | 28 px and up on navy or near-black |
| `mark-small.svg`, `mark-small-on-dark.svg` | 16 to 27 px. No cheek fur, thicker links, a simpler nose on light grounds, and an open muzzle on dark ones |
| `mark-mono.svg`, `mark-small-mono.svg` | One colour (`currentColor`), so inline it. As an image it is black. The large file shows the crossing with gaps; the small one is a plain shape so it stays clear at 16 px |
| `app-icon.svg` | Apple and maskable icons. Full square, no rounded corners |
| `app-icon-rounded.svg` | Rounded tile, 48 px and up |
| `app-icon-small.svg` | Rounded tile for browser tabs and other uses under 48 px |
| `lockup-light.svg`, `lockup-dark.svg` | Mark with the name, 32 px tall and up. The name is drawn as shapes, so it needs no font |

In the web app use `BrandMark` (`apps/web/src/components/brand-mark.tsx`) at 28 px or larger.
It picks the colours for light and dark mode, and is hidden from screen readers because the
name is always written next to it. If you use a file on its own, with no name beside it, give
it the text alternative "LinkDen".

## Rules

- **Clear space:** keep one eighth of the mark's width clear on every side. The tile files
  already have their own margin.
- **Smallest size:** 16 px. Under 28 px use a small file. On a light ground at 16 px, use the
  tile (`app-icon-small.svg`) where you can: the Sky Blue link is pale there.
- **Don't** recolour, tilt, stretch or outline the mark, or put it straight on a photo. Use
  the tile there.

## Colours

Contrast of each part against the ground behind it:

| Ground | Navy `#0A1633` | Sky Blue `#3AAEE3` | Ice `#EFF7FF` |
| --- | --- | --- | --- |
| White `#FFFFFF` | 17.87 | 2.52 | not used |
| Ice `#EFF7FF` | 16.52 | 2.33 | not used |
| Light grey `#E5E7EB` | 14.43 | 2.03 | not used |
| Navy `#0A1633` | not used | 7.10 | 16.52 |
| Admin sidebar in dark mode `#070F23` | not used | 7.57 | 17.63 |

Sky Blue is under 3:1 on light grounds. Logos are exempt from the WCAG contrast rules, but
the mark still can't be the only sign of anything there, so keep the name beside it. In
the small files the two links touch: contrast there is 7.10 on light grounds and 2.33 on
dark ones.

## Change or replace it

Every icon in the apps is made from these files. Edit a master, or copy a full set of files
with the same names over this folder, then run this from the repository root (it needs
`rsvg-convert` and ImageMagick 7):

```bash
bunx --package=tsx tsx scripts/brand-icons.ts
```

Commit the output. A new drawing needs these things to work with that one command:

- `mark.svg` and `mark-on-dark.svg` hold the same two paths in the same order: the Sky Blue
  one, then the navy one (Ice on dark).
- The mark and the small files use a 64 by 64 viewBox, and `app-icon.svg` and
  `app-icon-rounded.svg` use 1024 by 1024.
- Every `<path>` has a `d` with something in it. `rsvg-convert` leaves out a path without one
  and gives no error.
- The artwork in `app-icon.svg` stays within 409 units of the centre, so Android can crop it
  to a circle.

The script checks these before it makes anything, except in the small marks and the
lockups, which no icon is made from. If a check or a render fails, it stops and changes no file.

The words above and the comment in `BrandMark` describe this drawing, so update them too.
