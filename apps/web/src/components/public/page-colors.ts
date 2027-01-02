/**
 * The page's colors by name. The values for both modes sit on `.ld-theme`
 * (page-palette.ts) and CSS picks one, so a mode switch draws nothing again.
 * Place a name whole: a CSS variable can't be calculated with or joined to
 * text, so every tint has its own name here.
 */
export const palette = {
	primary: "var(--pt-primary)",
	secondary: "var(--pt-secondary)",
	accent: "var(--pt-accent)",
	bg: "var(--pt-bg)",
	fg: "var(--pt-fg)",
	card: "var(--pt-card)",
	cardFg: "var(--pt-cardFg)",
	border: "var(--pt-border)",
	muted: "var(--pt-muted)",
	mutedFg: "var(--pt-mutedFg)",
	/** Readable text on `primary`. */
	onPrimary: "var(--pt-onPrimary)",
	/** The 1px edge of a button filled with `primary`: seen only where the fill itself is hard to see. */
	primaryEdge: "var(--pt-primaryEdge)",
	/** Focus outlines: 3:1 on the page, its cards and its muted panels. */
	ring: "var(--pt-ring)",
	/** `primary` where it is read as text on a card. */
	primaryInk: "var(--pt-primaryInk)",
	/** `primary` as a mark on a card: the check beside the name. */
	markInk: "var(--pt-markInk)",
	/** A social icon under the pointer, on its tinted circle. */
	iconHover: "var(--pt-iconHover)",
	/** The round page controls. */
	glass: "var(--pt-glass)",
	/** The inline contact form's card: see-through where every color on it can still be read, else the card. */
	formCard: "var(--pt-formCard)",
	photoRing: "var(--pt-photoRing)",
	photoRingOnBanner: "var(--pt-photoRingOnBanner)",
	initialsRing: "var(--pt-initialsRing)",
	initialsFill: "var(--pt-initialsFill)",
	initialsWash: "var(--pt-initialsWash)",
	initialsInk: "var(--pt-initialsInk)",
	socialDisc: "var(--pt-socialDisc)",
	socialDiscEdge: "var(--pt-socialDiscEdge)",
	pillFill: "var(--pt-pillFill)",
	pillEdge: "var(--pt-pillEdge)",
	/** Text on `pillFill` over the page. */
	pillInk: "var(--pt-pillInk)",
	fieldEdge: "var(--pt-fieldEdge)",
	fieldFocus: "var(--pt-fieldFocus)",
	fieldFill: "var(--pt-fieldFill)",
	errorInk: "var(--pt-errorInk)",
	sentInk: "var(--pt-sentInk)",
	sentFill: "var(--pt-sentFill)",
	bannerFocus: "var(--pt-bannerFocus)",
	bannerCheckFocus: "var(--pt-bannerCheckFocus)",
	choiceEdge: "var(--pt-choiceEdge)",
	choiceFill: "var(--pt-choiceFill)",
	choiceInk: "var(--pt-choiceInk)",
} as const;

export type PaletteName = keyof typeof palette;

/** One CSS value that is `light` in light mode and `dark` in dark mode (index.css, `.ld-theme`). */
export function modePair(light: string, dark: string): string {
	return light === dark ? light : `var(--pt-on-light, ${light}) var(--pt-on-dark, ${dark})`;
}

/** The corner of the page's dialogs. In px: a corner that grows with the text cuts the ring of Close. */
export const DIALOG_RADIUS = 28;

/** Translucent card surface shared by the floating controls (mode, share, admin pill). */
export function glassStyle(): React.CSSProperties {
	return {
		backgroundColor: palette.glass,
		color: palette.cardFg,
		border: `1px solid ${palette.border}`,
		backdropFilter: "blur(12px)",
		WebkitBackdropFilter: "blur(12px)",
		transition: "background-color 0.5s ease, color 0.5s ease, border-color 0.5s ease",
	};
}
