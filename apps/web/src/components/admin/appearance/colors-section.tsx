"use client";

import { getContrastRatio, getReadableTextColor } from "@linkden/ui/color-contrast";
import { Monitor, Moon, Paintbrush, Sun } from "lucide-react";
import { SectionCard, SectionLabel } from "@/components/admin/section-header";
import { FormField } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { normalizeHex } from "@/lib/validate";
import { ColorField } from "../color-field";
import { FieldGroup } from "../settings/field-group";

export type ColorModeSetting = "light" | "dark" | "system";

const COLOR_MODE_OPTIONS = [
	{ value: "light", label: "Light", icon: Sun },
	{ value: "dark", label: "Dark", icon: Moon },
	{ value: "system", label: "System", icon: Monitor },
] as const;

export interface PresetColors {
	primary: string;
	secondary: string;
	accent: string;
	background: string;
}

/** The page changes text that is under 4.5:1 on a background of one's own (lib/theme-colors.ts). */
function textSwapLine(background: string | null, text?: { light: string; dark: string }) {
	if (!background || !text) return null;
	const isHard = (hex: string) => getContrastRatio(hex, background) < 4.5;
	const [light, dark] = [isHard(text.light), isHard(text.dark)];
	if (!light && !dark) return null;
	const swap = getReadableTextColor(background) === "#000000" ? "black" : "white";
	const end = `text is hard to read on this background, so text on it is ${swap} instead.`;
	if (light && dark) return `The theme's ${end}`;
	return `In ${light ? "light" : "dark"} mode, the theme's ${end}`;
}

/** A blank Primary keeps the theme's own, which a background of one's own can hide (WCAG 1.4.11, 3:1). */
function hiddenButtonsLine(background: string | null, primary?: { light: string; dark: string }) {
	if (!background || !primary) return null;
	const isHidden = (hex: string) => getContrastRatio(hex, background) < 3;
	const [light, dark] = [isHidden(primary.light), isHidden(primary.dark)];
	if (!light && !dark) return null;
	const end = "buttons are hard to see on this background. Pick a Primary color to fix that.";
	if (light && dark) return `The theme's ${end}`;
	return `In ${light ? "light" : "dark"} mode, the theme's ${end}`;
}

export function ColorsSection({
	colorMode,
	primaryColor,
	secondaryColor,
	accentColor,
	bgColor,
	presetColors,
	presetBackgrounds,
	presetText,
	presetPrimary,
	errors = {},
	touch,
	onColorModeChange,
	onPrimaryChange,
	onSecondaryChange,
	onAccentChange,
	onBgChange,
}: {
	colorMode: ColorModeSetting;
	primaryColor: string;
	secondaryColor: string;
	accentColor: string;
	bgColor: string;
	/**
	 * The active preset's palette for the mode being previewed. An empty field
	 * means "inherit the preset", so its swatch shows these.
	 */
	presetColors?: PresetColors;
	/** The preset's page background in each mode, for the contrast help. */
	presetBackgrounds?: { light: string; dark: string };
	/** The preset's text color in each mode, to say when a background makes the page replace it. */
	presetText?: { light: string; dark: string };
	/** The preset's primary in each mode, to say when a background hides the theme's buttons. */
	presetPrimary?: { light: string; dark: string };
	/** The messages to show now, by form field. */
	errors?: Partial<Record<string, string>>;
	touch?: (name: string, label: string) => void;
	onColorModeChange: (value: ColorModeSetting) => void;
	onPrimaryChange: (value: string) => void;
	onSecondaryChange: (value: string) => void;
	onAccentChange: (value: string) => void;
	onBgChange: (value: string) => void;
}) {
	// A background of one's own is the same in both modes, so it is checked once.
	const ownBackground = normalizeHex(bgColor);
	const backgrounds = ownBackground
		? [{ hex: ownBackground, label: "your background" }]
		: presetBackgrounds
			? [
					{ hex: presetBackgrounds.light, label: "your light background" },
					{ hex: presetBackgrounds.dark, label: "your dark background" },
				]
			: [];
	const swapLine = textSwapLine(ownBackground, presetText);
	const buttonsLine = primaryColor.trim() ? null : hiddenButtonsLine(ownBackground, presetPrimary);

	return (
		<SectionCard
			icon={Paintbrush}
			title="Colors"
			description="Light or dark for new visitors, and colors of your own."
		>
			<div className="space-y-6">
				<FormField
					id="color-mode"
					label="Color mode for new visitors"
					hint="System follows each visitor's device."
					group
				>
					{(control) => (
						<SegmentedControl
							{...control}
							value={colorMode}
							onValueChange={onColorModeChange}
							options={COLOR_MODE_OPTIONS}
						/>
					)}
				</FormField>

				<div className="space-y-4">
					<div className="space-y-1">
						<SectionLabel>Custom colors</SectionLabel>
						<p className="text-helper text-muted-foreground">
							Used in light and dark mode. Leave one blank to keep the theme's color.
						</p>
					</div>
					<FieldGroup columns={2}>
						<ColorField
							id="color-primary"
							label="Primary"
							hint="Buttons, highlighted links and the check mark."
							value={primaryColor}
							presetValue={presetColors?.primary}
							onChange={onPrimaryChange}
							error={errors.primaryColor}
							onBlur={() => touch?.("primaryColor", "Primary")}
							contrastChecks={backgrounds}
							contrastFor="fill"
						/>
						{/* No contrast check: secondary is a surface tint, never text on the
						    background. The light presets keep it close to the background by design. */}
						<ColorField
							id="color-secondary"
							label="Secondary"
							hint="The far end of the short line under your name."
							value={secondaryColor}
							presetValue={presetColors?.secondary}
							onChange={onSecondaryChange}
							error={errors.secondaryColor}
							onBlur={() => touch?.("secondaryColor", "Secondary")}
						/>
						<ColorField
							id="color-accent"
							label="Accent"
							hint="The second color in the stripe on links and headings."
							value={accentColor}
							presetValue={presetColors?.accent}
							onChange={onAccentChange}
							error={errors.accentColor}
							onBlur={() => touch?.("accentColor", "Accent")}
						/>
						<ColorField
							id="color-bg"
							label="Background"
							hint={
								<>
									The page behind everything.
									{swapLine && <span className="mt-1 block text-foreground">{swapLine}</span>}
									{buttonsLine && <span className="mt-1 block text-foreground">{buttonsLine}</span>}
								</>
							}
							value={bgColor}
							presetValue={presetColors?.background}
							onChange={onBgChange}
							error={errors.bgColor}
							onBlur={() => touch?.("bgColor", "Background")}
						/>
					</FieldGroup>
				</div>
			</div>
		</SectionCard>
	);
}
