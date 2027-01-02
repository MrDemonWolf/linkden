import { legacyThemePresets } from "./legacy-themes";

export interface ThemePreset {
	name: string;
	label: string;
	description: string;
	cssVars: {
		light: Record<string, string>;
		dark: Record<string, string>;
	};
}

/**
 * The themes an owner can pick, in tile order. `default` stays first: an unknown
 * id falls back to it. An id is saved on pages and in backups, so a rename
 * changes only the label ("blood-moon" is Crimson, "abyssal" is Violet).
 */
export const themePresets: ThemePreset[] = [
	{
		name: "default",
		label: "Classic",
		description: "Navy and cyan on soft gray",
		cssVars: {
			light: {
				"--ld-primary": "#091533",
				"--ld-secondary": "#E4E4E7",
				"--ld-accent": "#0FACED",
				"--ld-background": "#F6F6F7",
				"--ld-foreground": "#18181B",
				"--ld-card": "#FFFFFF",
				"--ld-card-foreground": "#18181B",
				"--ld-border": "#D4D4D8",
				"--ld-muted": "#EEEEF0",
				"--ld-muted-foreground": "#606068",
			},
			dark: {
				"--ld-primary": "#0FACED",
				"--ld-secondary": "#242427",
				"--ld-accent": "#0FACED",
				"--ld-background": "#101012",
				"--ld-foreground": "#F4F4F5",
				"--ld-card": "#18181B",
				"--ld-card-foreground": "#F4F4F5",
				"--ld-border": "#38383F",
				"--ld-muted": "#242427",
				"--ld-muted-foreground": "#A8A8B2",
			},
		},
	},
	{
		name: "minimal",
		label: "Minimal",
		description: "Black, white and gray, so your pictures bring the color",
		cssVars: {
			light: {
				"--ld-primary": "#18181B",
				"--ld-secondary": "#F4F4F5",
				"--ld-accent": "#71717A",
				"--ld-background": "#FFFFFF",
				"--ld-foreground": "#09090B",
				"--ld-card": "#FAFAFA",
				"--ld-card-foreground": "#09090B",
				"--ld-border": "#E4E4E7",
				"--ld-muted": "#F4F4F5",
				"--ld-muted-foreground": "#65656D",
			},
			dark: {
				"--ld-primary": "#E4E4E7",
				"--ld-secondary": "#242427",
				"--ld-accent": "#A1A1AA",
				"--ld-background": "#101012",
				"--ld-foreground": "#F4F4F5",
				"--ld-card": "#18181B",
				"--ld-card-foreground": "#F4F4F5",
				"--ld-border": "#38383F",
				"--ld-muted": "#242427",
				"--ld-muted-foreground": "#A8A8B2",
			},
		},
	},
	{
		name: "ocean-blue",
		label: "Ocean Blue",
		description: "Clear blue on a pale sky page",
		cssVars: {
			light: {
				"--ld-primary": "#0B5CAD",
				"--ld-secondary": "#E0F2FE",
				"--ld-accent": "#0EA5E9",
				"--ld-background": "#F0F9FF",
				"--ld-foreground": "#0C4A6E",
				"--ld-card": "#FFFFFF",
				"--ld-card-foreground": "#0C4A6E",
				"--ld-border": "#BAE6FD",
				"--ld-muted": "#E0F2FE",
				"--ld-muted-foreground": "#0369A1",
			},
			dark: {
				"--ld-primary": "#6B9BFF",
				"--ld-secondary": "#242427",
				"--ld-accent": "#7DD3FC",
				"--ld-background": "#101012",
				"--ld-foreground": "#F4F4F5",
				"--ld-card": "#18181B",
				"--ld-card-foreground": "#F4F4F5",
				"--ld-border": "#38383F",
				"--ld-muted": "#242427",
				"--ld-muted-foreground": "#A8A8B2",
			},
		},
	},
	{
		name: "forest",
		label: "Forest",
		description: "Deep green on a pale mint page",
		cssVars: {
			light: {
				"--ld-primary": "#166534",
				"--ld-secondary": "#DCFCE7",
				"--ld-accent": "#22C55E",
				"--ld-background": "#F0FDF4",
				"--ld-foreground": "#14532D",
				"--ld-card": "#FFFFFF",
				"--ld-card-foreground": "#14532D",
				"--ld-border": "#BBF7D0",
				"--ld-muted": "#F0FDF4",
				"--ld-muted-foreground": "#15803D",
			},
			dark: {
				"--ld-primary": "#4ADE80",
				"--ld-secondary": "#242427",
				"--ld-accent": "#86EFAC",
				"--ld-background": "#101012",
				"--ld-foreground": "#F4F4F5",
				"--ld-card": "#18181B",
				"--ld-card-foreground": "#F4F4F5",
				"--ld-border": "#38383F",
				"--ld-muted": "#242427",
				"--ld-muted-foreground": "#A8A8B2",
			},
		},
	},
	{
		name: "sunset",
		label: "Sunset",
		description: "Warm amber on a cream page",
		cssVars: {
			light: {
				"--ld-primary": "#B45309",
				"--ld-secondary": "#FFF7ED",
				"--ld-accent": "#F97316",
				"--ld-background": "#FFFBF5",
				"--ld-foreground": "#431407",
				"--ld-card": "#FFFFFF",
				"--ld-card-foreground": "#431407",
				"--ld-border": "#FED7AA",
				"--ld-muted": "#FFF7ED",
				"--ld-muted-foreground": "#9A3412",
			},
			dark: {
				"--ld-primary": "#FB923C",
				"--ld-secondary": "#242427",
				"--ld-accent": "#FDBA74",
				"--ld-background": "#101012",
				"--ld-foreground": "#F4F4F5",
				"--ld-card": "#18181B",
				"--ld-card-foreground": "#F4F4F5",
				"--ld-border": "#38383F",
				"--ld-muted": "#242427",
				"--ld-muted-foreground": "#A8A8B2",
			},
		},
	},
	{
		name: "blood-moon",
		label: "Crimson",
		description: "Strong red on a soft rose page",
		cssVars: {
			light: {
				"--ld-primary": "#B91C1C",
				"--ld-secondary": "#FEE2E2",
				"--ld-accent": "#DC2626",
				"--ld-background": "#FDF5F5",
				"--ld-foreground": "#1C0505",
				"--ld-card": "#FFFFFF",
				"--ld-card-foreground": "#1C0505",
				"--ld-border": "#FECACA",
				"--ld-muted": "#FEF2F2",
				"--ld-muted-foreground": "#7F1D1D",
			},
			dark: {
				"--ld-primary": "#EF4444",
				"--ld-secondary": "#242427",
				"--ld-accent": "#F87171",
				"--ld-background": "#101012",
				"--ld-foreground": "#F4F4F5",
				"--ld-card": "#18181B",
				"--ld-card-foreground": "#F4F4F5",
				"--ld-border": "#38383F",
				"--ld-muted": "#242427",
				"--ld-muted-foreground": "#A8A8B2",
			},
		},
	},
	{
		name: "rose",
		label: "Rose",
		description: "Bright pink on a pale blush page",
		cssVars: {
			light: {
				"--ld-primary": "#BE185D",
				"--ld-secondary": "#FCE7F3",
				"--ld-accent": "#EC4899",
				"--ld-background": "#FFF7FB",
				"--ld-foreground": "#4A0A26",
				"--ld-card": "#FFFFFF",
				"--ld-card-foreground": "#4A0A26",
				"--ld-border": "#FBCFE8",
				"--ld-muted": "#FDF2F8",
				"--ld-muted-foreground": "#9D174D",
			},
			dark: {
				"--ld-primary": "#F472B6",
				"--ld-secondary": "#242427",
				"--ld-accent": "#F9A8D4",
				"--ld-background": "#101012",
				"--ld-foreground": "#F4F4F5",
				"--ld-card": "#18181B",
				"--ld-card-foreground": "#F4F4F5",
				"--ld-border": "#38383F",
				"--ld-muted": "#242427",
				"--ld-muted-foreground": "#A8A8B2",
			},
		},
	},
	{
		name: "abyssal",
		label: "Violet",
		description: "Bright violet on a pale lavender page",
		cssVars: {
			light: {
				"--ld-primary": "#7C3AED",
				"--ld-secondary": "#F5F3FF",
				"--ld-accent": "#8B5CF6",
				"--ld-background": "#FAFAFE",
				"--ld-foreground": "#1E1B4B",
				"--ld-card": "#FFFFFF",
				"--ld-card-foreground": "#1E1B4B",
				"--ld-border": "#DDD6FE",
				"--ld-muted": "#F5F3FF",
				"--ld-muted-foreground": "#4C1D95",
			},
			dark: {
				"--ld-primary": "#B46AF8",
				"--ld-secondary": "#242427",
				"--ld-accent": "#C084FC",
				"--ld-background": "#101012",
				"--ld-foreground": "#F4F4F5",
				"--ld-card": "#18181B",
				"--ld-card-foreground": "#F4F4F5",
				"--ld-border": "#38383F",
				"--ld-muted": "#242427",
				"--ld-muted-foreground": "#A8A8B2",
			},
		},
	},
];

/** A saved theme: one of the offered ones, else one that is no longer offered and keeps its colors. */
export function findThemePreset(id: string | null | undefined): ThemePreset | undefined {
	return [...themePresets, ...legacyThemePresets].find((theme) => theme.name === id);
}
