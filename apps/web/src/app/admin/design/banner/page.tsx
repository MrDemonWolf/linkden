"use client";

import { getBannerPresetsForTheme } from "@linkden/ui/banner-presets";
import { DEFAULT_COLOR_MODE } from "@linkden/validators/public-settings";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef } from "react";
import { BannerSection } from "@/components/admin/appearance/banner-section";
import { DesignForm, DesignLoading } from "@/components/admin/appearance/design-form";
import { usePreviewSlot } from "@/components/admin/preview-slot";
import { usePreviewDark } from "@/hooks/use-preview-dark";
import { useSettingsForm } from "@/hooks/use-settings-form";
import { getThemeColors } from "@/lib/theme-colors";
import { trpc } from "@/utils/trpc";
import { type BannerForm, parse, serialize, withPreset } from "./banner-form";

/** Design → Banner: the strip behind the avatar, presets tinted by the saved theme. */
export default function DesignBannerPage() {
	const root = useRef<HTMLFormElement>(null);
	const form = useSettingsForm<BannerForm>({ parse, serialize, root });
	const settingsQuery = useQuery(trpc.settings.getAll.queryOptions());
	const { state: f, setState } = form;
	const update = (changes: Partial<BannerForm>) =>
		setState((prev) => (prev ? withPreset({ ...prev, ...changes }) : prev));

	// The preview and the preset thumbnails follow the *saved* theme (Design → Theme).
	const saved = settingsQuery.data;
	const [previewDark, setPreviewDark] = usePreviewDark(
		saved && (saved.default_color_mode || DEFAULT_COLOR_MODE),
	);
	const patterns = useMemo(() => {
		const draw = (mode: "light" | "dark") => {
			const colors = getThemeColors(saved?.theme_preset ?? "default", mode, {
				primary: saved?.custom_primary,
				accent: saved?.custom_accent,
				background: saved?.custom_background,
			});
			return {
				presets: getBannerPresetsForTheme(colors.primary, colors.accent, colors.bg),
				bg: colors.bg,
			};
		};
		return { light: draw("light"), dark: draw("dark") };
	}, [saved]);

	usePreviewSlot({
		overrides: f
			? {
					settings: {
						bannerEnabled: f.enabled,
						bannerPreset: f.preset,
						bannerMode: f.mode,
						bannerCustomUrl: f.customUrl,
					},
				}
			: undefined,
		mode: previewDark ? "dark" : "light",
		onModeChange: (m) => setPreviewDark(m === "dark"),
	});

	if (!f) {
		return <DesignLoading name="banner" isError={form.isError} refetch={() => form.refetch()} />;
	}

	return (
		<DesignForm
			root={root}
			bar={{
				isDirty: form.isDirty,
				isSaving: form.isSaving,
				saveError: form.saveError,
				changedElsewhere: form.changedElsewhere,
				onSave: form.save,
				onDiscard: form.discard,
			}}
		>
			<BannerSection
				bannerEnabled={f.enabled}
				bannerMode={f.mode}
				bannerPreset={f.preset}
				bannerCustomUrl={f.customUrl}
				patterns={patterns}
				mode={previewDark ? "dark" : "light"}
				onBannerEnabledChange={(v) => update({ enabled: v })}
				onBannerModeChange={(v) => update({ mode: v })}
				onBannerPresetChange={(v) => update({ preset: v })}
				onBannerCustomUrlChange={(v) => update({ customUrl: v })}
			/>
		</DesignForm>
	);
}
