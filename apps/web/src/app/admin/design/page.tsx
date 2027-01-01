"use client";

import { findThemePreset, themePresets } from "@linkden/ui/themes";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { VerifiedBadgeSection } from "@/components/admin/appearance/branding-section";
import {
	ColorModeSection,
	CustomColorFields,
	type PresetColors,
} from "@/components/admin/appearance/colors-section";
import { CustomCssSection } from "@/components/admin/appearance/custom-css-section";
import { DesignForm, DesignLoading } from "@/components/admin/appearance/design-form";
import { PageLayoutSection } from "@/components/admin/appearance/page-layout-section";
import { SocialIconShapeSection } from "@/components/admin/appearance/social-icon-shape-section";
import {
	CUSTOM_TILE,
	ThemePresetsSection,
} from "@/components/admin/appearance/theme-presets-section";
import { usePreviewSlot } from "@/components/admin/preview-slot";
import { usePreviewDark } from "@/hooks/use-preview-dark";
import { prefersReducedMotion } from "@/hooks/use-reduced-motion";
import { useSettingsForm } from "@/hooks/use-settings-form";
import { getThemeColors } from "@/lib/theme-colors";
import { normalizeHex } from "@/lib/validate";
import {
	COLOR_FIELDS,
	COLOR_LABELS,
	clearCustomColors,
	hasCustomColors,
	isCustomTheme,
	normalize,
	parse,
	serialize,
	startCustom,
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
	const vars = findThemePreset(theme)?.cssVars[mode];
	if (!vars) return undefined;
	return {
		primary: vars["--ld-primary"] ?? "",
		secondary: vars["--ld-secondary"] ?? "",
		accent: vars["--ld-accent"] ?? "",
		background: vars["--ld-background"] ?? "",
		text: vars["--ld-foreground"] ?? "",
	};
}

/** A saved theme that has no tile any more. An unknown id shows Classic, so it says nothing. */
function oldThemeLabel(theme: string): string | undefined {
	const preset = findThemePreset(theme);
	return preset && !themePresets.includes(preset) ? preset.label : undefined;
}

/** A color for the preview: half-typed text shows the theme's own instead. */
const previewColor = (value: string) => normalizeHex(value) ?? "";

/**
 * The press that opens the color fields also brings up the save bar, which can lie on them.
 * index.css gives the field the scroll margin that clears it.
 */
function showMainColor() {
	const field = document.getElementById("color-primary");
	if (!field) return;
	const { left, width, top, bottom } = field.getBoundingClientRect();
	// Both edges: the field can stick out under the bar.
	const isSeen = [top + 1, bottom - 1].every(
		(y) => document.elementFromPoint?.(left + width / 2, y) === field,
	);
	if (isSeen) return;
	field.scrollIntoView?.({
		block: "nearest",
		behavior: prefersReducedMotion() ? "auto" : "smooth",
	});
}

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
	/** The theme and colours before each pick that cleared a colour or left an old theme. */
	const [undoSteps, setUndoSteps] = useState<ThemeColors[]>([]);
	const cleared = undoSteps.at(-1);

	const set = <K extends keyof ThemeForm>(key: K, value: ThemeForm[K]) => {
		// A typed color ends the Undo, except to an old theme: that one has no tile to go back to.
		if ((COLOR_FIELDS as readonly string[]).includes(key)) {
			setUndoSteps((steps) => steps.filter((step) => oldThemeLabel(step.theme)));
		}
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

	const isCustom = isCustomTheme(f);
	const label = findThemePreset(f.theme)?.label ?? themePresets[0]?.label;
	const oldTheme = oldThemeLabel(f.theme);

	// Picking a preset adopts its full light + dark palette, so any custom
	// overrides are cleared rather than replaced with the preset's light values.
	const handleThemeSelect = (name: string) => {
		if (hasCustomColors(f) || oldTheme) setUndoSteps((steps) => [...steps, themeColors(f)]);
		if (name !== CUSTOM_TILE) {
			setState((prev) => prev && clearCustomColors(prev, name));
			return;
		}
		// The fields come back empty, so an error from before the pick is not theirs.
		for (const key of COLOR_FIELDS) form.forget(key);
		// The fields and the save bar have to be there first.
		flushSync(() => setState((prev) => prev && startCustom(prev)));
		showMainColor();
	};
	const undoThemeSelect = () => {
		// An error still showing from a refused save would keep its field out of the status line.
		flushSync(() => {
			for (const key of COLOR_FIELDS) form.forget(key);
		});
		setState((prev) => (prev ? { ...prev, ...cleared } : prev));
		setUndoSteps((steps) => steps.slice(0, -1));
		// Custom may have forgotten them, and a wrong color must not come back without its error.
		const wrong = validate({ ...f, ...cleared });
		// The status line says the one touched last, so the first in the form goes last.
		for (const key of [...COLOR_FIELDS].reverse()) if (wrong[key]) touch(key, COLOR_LABELS[key]);
	};

	/** What the last pick took away, for the line beside Undo. */
	const undoText = () => {
		if (!cleared) return "";
		const old = oldThemeLabel(cleared.theme);
		if (old && (isCustom || !COLOR_FIELDS.some((key) => cleared[key] !== ""))) {
			return `${old} is no longer offered. Undo brings it back.`;
		}
		return isCustom
			? "Your custom colors are cleared."
			: `Custom colors cleared so you can see ${label} as designed.`;
	};

	const ownColors = {
		primary: previewColor(f.primaryColor),
		secondary: previewColor(f.secondaryColor),
		accent: previewColor(f.accentColor),
		background: previewColor(f.bgColor),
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
					const atPress = undoSteps;
					const isSaved = await form.save();
					// Only a save that worked ends the Undo: the colors it holds were never saved.
					if (isSaved) setUndoSteps((now) => (now === atPress ? [] : now));
					return isSaved;
				},
				onDiscard: () => {
					setUndoSteps([]);
					form.discard();
				},
			}}
		>
			<ThemePresetsSection
				selected={isCustom ? CUSTOM_TILE : f.theme}
				onSelect={handleThemeSelect}
				note={
					oldTheme && !isCustom
						? `Your page uses ${oldTheme}, a theme that is no longer offered. It stays as it is until you pick another.`
						: undefined
				}
				customPicture={
					hasCustomColors(f)
						? {
								light: getThemeColors(f.theme, "light", ownColors),
								dark: getThemeColors(f.theme, "dark", ownColors),
							}
						: undefined
				}
				undo={cleared ? { text: undoText(), run: undoThemeSelect } : undefined}
			>
				{isCustom && (
					<CustomColorFields
						primaryColor={f.primaryColor}
						secondaryColor={f.secondaryColor}
						accentColor={f.accentColor}
						bgColor={f.bgColor}
						baseLine={`Blank colors come from ${label}${oldTheme ? ", a theme that is no longer offered" : ""}.`}
						presetColors={previewDark ? dark : light}
						presetBackgrounds={
							light && dark ? { light: light.background, dark: dark.background } : undefined
						}
						presetText={light && dark ? { light: light.text, dark: dark.text } : undefined}
						presetPrimary={light && dark ? { light: light.primary, dark: dark.primary } : undefined}
						errors={errors}
						touch={touch}
						onPrimaryChange={(v) => set("primaryColor", v)}
						onSecondaryChange={(v) => set("secondaryColor", v)}
						onAccentChange={(v) => set("accentColor", v)}
						onBgChange={(v) => set("bgColor", v)}
					/>
				)}
			</ThemePresetsSection>

			<PageLayoutSection value={f.pageLayout} onChange={(value) => set("pageLayout", value)} />

			<ColorModeSection colorMode={f.colorMode} onColorModeChange={(v) => set("colorMode", v)} />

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
