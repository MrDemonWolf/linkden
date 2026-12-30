"use client";

import { themePresets } from "@linkden/ui/themes";
import { useRef, useState } from "react";
import { VerifiedBadgeSection } from "@/components/admin/appearance/branding-section";
import { ColorsSection, type PresetColors } from "@/components/admin/appearance/colors-section";
import { CustomCssSection } from "@/components/admin/appearance/custom-css-section";
import { DesignForm, DesignLoading } from "@/components/admin/appearance/design-form";
import { PageLayoutSection } from "@/components/admin/appearance/page-layout-section";
import { SocialIconShapeSection } from "@/components/admin/appearance/social-icon-shape-section";
import { ThemePresetsSection } from "@/components/admin/appearance/theme-presets-section";
import { usePreviewSlot } from "@/components/admin/preview-slot";
import { usePreviewDark } from "@/hooks/use-preview-dark";
import { useSettingsForm } from "@/hooks/use-settings-form";
import { normalizeHex } from "@/lib/validate";
import {
	COLOR_FIELDS,
	clearCustomColors,
	hasCustomColors,
	normalize,
	parse,
	serialize,
	type ThemeColors,
	type ThemeForm,
	themeColors,
	validate,
} from "./theme-form";

/** The preset's own palette for a mode: what an empty custom-colour field inherits, and its text. */
function presetColorsFor(
	theme: string,
	mode: "light" | "dark",
): (PresetColors & { text: string }) | undefined {
	const vars = themePresets.find((t) => t.name === theme)?.cssVars[mode];
	if (!vars) return undefined;
	return {
		primary: vars["--ld-primary"] ?? "",
		secondary: vars["--ld-secondary"] ?? "",
		accent: vars["--ld-accent"] ?? "",
		background: vars["--ld-background"] ?? "",
		text: vars["--ld-foreground"] ?? "",
	};
}

/** A color for the preview: half-typed text shows the theme's own instead. */
const previewColor = (value: string) => normalizeHex(value) ?? "";

/** Design → Theme: presets, page layout, colours, icon shape, check mark, custom CSS. */
export default function DesignThemePage() {
	const root = useRef<HTMLFormElement>(null);
	/** Undefined until something other than its own text decides. */
	const [isCssOpen, setIsCssOpen] = useState<boolean>();
	const form = useSettingsForm<ThemeForm>({
		parse,
		serialize,
		validate,
		normalize,
		root,
		reveal: (name) => {
			if (name === "customCss") setIsCssOpen(true);
		},
	});
	const { state: f, setState, touch, visibleErrors: errors } = form;
	/** The theme and colours before the first pick that cleared a colour. */
	const [cleared, setCleared] = useState<ThemeColors | null>(null);

	const set = <K extends keyof ThemeForm>(key: K, value: ThemeForm[K]) => {
		if ((COLOR_FIELDS as readonly string[]).includes(key)) setCleared(null);
		setState((prev) => (prev ? { ...prev, [key]: value } : prev));
	};

	// Preview follows the default colour mode until the admin flips it manually.
	const [previewDark, setPreviewDark] = usePreviewDark(f?.colorMode);

	// Unsaved edits in `public.getPage` shape — PublicPage resolves the theme
	// from these exactly as the live page does.
	usePreviewSlot({
		overrides: f
			? {
					profile: { isVerified: f.verifiedBadge },
					settings: {
						pageLayout: f.pageLayout,
						themePreset: f.theme,
						customPrimary: previewColor(f.primaryColor),
						customSecondary: previewColor(f.secondaryColor),
						customAccent: previewColor(f.accentColor),
						customBackground: previewColor(f.bgColor),
						customCss: f.customCss,
						socialIconShape: f.socialIconShape,
					},
				}
			: undefined,
		mode: previewDark ? "dark" : "light",
		onModeChange: (m) => setPreviewDark(m === "dark"),
	});

	if (!f) {
		return (
			<DesignLoading name="theme" cards={3} isError={form.isError} refetch={() => form.refetch()} />
		);
	}

	// Picking a preset adopts its full light + dark palette, so any custom
	// overrides are cleared rather than replaced with the preset's light values.
	const handleThemeSelect = (name: string) => {
		if (hasCustomColors(f)) setCleared((earlier) => earlier ?? themeColors(f));
		setState((prev) => (prev ? clearCustomColors(prev, name) : prev));
	};
	const undoThemeSelect = () => {
		setState((prev) => (prev ? { ...prev, ...cleared } : prev));
		setCleared(null);
	};

	const light = presetColorsFor(f.theme, "light");
	const dark = presetColorsFor(f.theme, "dark");

	return (
		<DesignForm
			root={root}
			bar={{
				isDirty: form.isDirty,
				isSaving: form.isSaving,
				errorCount: form.errorCount,
				saveError: form.saveError,
				changedElsewhere: form.changedElsewhere,
				announce: form.blurError,
				onSave: async () => {
					const atPress = cleared;
					const isSaved = await form.save();
					// Only a save that worked ends the Undo: the colors it holds were never saved.
					if (isSaved) setCleared((now) => (now === atPress ? null : now));
					return isSaved;
				},
				onDiscard: () => {
					setCleared(null);
					form.discard();
				},
			}}
		>
			<ThemePresetsSection
				selectedTheme={f.theme}
				onThemeSelect={handleThemeSelect}
				onUndo={cleared ? undoThemeSelect : undefined}
			/>

			<PageLayoutSection value={f.pageLayout} onChange={(value) => set("pageLayout", value)} />

			<ColorsSection
				colorMode={f.colorMode}
				primaryColor={f.primaryColor}
				secondaryColor={f.secondaryColor}
				accentColor={f.accentColor}
				bgColor={f.bgColor}
				presetColors={previewDark ? dark : light}
				presetBackgrounds={
					light && dark ? { light: light.background, dark: dark.background } : undefined
				}
				presetText={light && dark ? { light: light.text, dark: dark.text } : undefined}
				presetPrimary={light && dark ? { light: light.primary, dark: dark.primary } : undefined}
				errors={errors}
				touch={touch}
				onColorModeChange={(v) => set("colorMode", v)}
				onPrimaryChange={(v) => set("primaryColor", v)}
				onSecondaryChange={(v) => set("secondaryColor", v)}
				onAccentChange={(v) => set("accentColor", v)}
				onBgChange={(v) => set("bgColor", v)}
			/>

			<SocialIconShapeSection
				shape={f.socialIconShape}
				onShapeChange={(v) => set("socialIconShape", v)}
			/>

			<VerifiedBadgeSection
				verifiedBadge={f.verifiedBadge}
				onVerifiedBadgeChange={(v) => set("verifiedBadge", v)}
			/>

			<CustomCssSection
				customCss={f.customCss}
				onCustomCssChange={(v) => set("customCss", v)}
				onBlur={() => touch("customCss", "Custom CSS")}
				error={errors.customCss}
				open={isCssOpen}
				onOpenChange={setIsCssOpen}
			/>
		</DesignForm>
	);
}
