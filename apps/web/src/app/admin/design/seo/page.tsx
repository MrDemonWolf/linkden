"use client";

import { env } from "@linkden/env/web";
import { resolveOgImageSettings, resolvePageMetadata } from "@linkden/validators/public-settings";
import type { SettingKey } from "@linkden/validators/settings";
import { useQuery } from "@tanstack/react-query";
import { Languages } from "lucide-react";
import { useRef } from "react";
import { DesignForm, DesignLoading } from "@/components/admin/appearance/design-form";
import { usePreviewSlot } from "@/components/admin/preview-slot";
import { SectionCard } from "@/components/admin/section-header";
import { OgPreviewCard } from "@/components/admin/settings/og-preview-card";
import {
	ogTemplatePreviewUrl,
	SeoSection,
	seoErrors,
} from "@/components/admin/settings/seo-section";
import { FormField } from "@/components/ui/form-field";
import { Select, type SelectItem } from "@/components/ui/select";
import { useSettingsForm } from "@/hooks/use-settings-form";
import { ogThemeColor } from "@/lib/og-params";
import { trpc } from "@/utils/trpc";

interface SeoForm {
	seoTitle: string;
	seoDescription: string;
	seoOgImage: string;
	seoOgMode: string;
	seoOgTemplate: string;
	siteLanguage: string;
}

/** Common page languages (BCP-47). A stored tag outside this list is still shown. */
const LANGUAGES: readonly SelectItem[] = [
	{ value: "en", label: "English" },
	{ value: "es", label: "Español" },
	{ value: "fr", label: "Français" },
	{ value: "de", label: "Deutsch" },
	{ value: "it", label: "Italiano" },
	{ value: "pt", label: "Português" },
	{ value: "pt-BR", label: "Português (Brasil)" },
	{ value: "nl", label: "Nederlands" },
	{ value: "sv", label: "Svenska" },
	{ value: "da", label: "Dansk" },
	{ value: "nb", label: "Norsk bokmål" },
	{ value: "fi", label: "Suomi" },
	{ value: "pl", label: "Polski" },
	{ value: "cs", label: "Čeština" },
	{ value: "tr", label: "Türkçe" },
	{ value: "uk", label: "Українська" },
	{ value: "ru", label: "Русский" },
	{ value: "ar", label: "العربية" },
	{ value: "he", label: "עברית" },
	{ value: "hi", label: "हिन्दी" },
	{ value: "id", label: "Bahasa Indonesia" },
	{ value: "vi", label: "Tiếng Việt" },
	{ value: "th", label: "ไทย" },
	{ value: "ja", label: "日本語" },
	{ value: "ko", label: "한국어" },
	{ value: "zh-Hans", label: "中文（简体）" },
	{ value: "zh-Hant", label: "中文（繁體）" },
];

function languageItems(current: string): readonly SelectItem[] {
	return LANGUAGES.some((l) => l.value === current)
		? LANGUAGES
		: [...LANGUAGES, { value: current, label: current }];
}

function parse(s: Record<string, string>): SeoForm {
	const og = resolveOgImageSettings(s);
	return {
		seoTitle: s.seo_title ?? "",
		seoDescription: s.seo_description ?? "",
		seoOgImage: s.seo_og_image ?? "",
		seoOgMode: og.mode,
		seoOgTemplate: og.template,
		siteLanguage: s.site_language || "en",
	};
}

function serialize(f: SeoForm): Array<{ key: SettingKey; value: string }> {
	return [
		{ key: "seo_title", value: f.seoTitle },
		{ key: "seo_description", value: f.seoDescription },
		{ key: "seo_og_image", value: f.seoOgImage },
		{ key: "seo_og_mode", value: f.seoOgMode },
		{ key: "seo_og_template", value: f.seoOgTemplate },
		{ key: "site_language", value: f.siteLanguage },
	];
}

/** Design → Sharing: search result, share image and page language. The preview opens on both. */
export default function DesignSeoPage() {
	const root = useRef<HTMLFormElement>(null);
	const form = useSettingsForm<SeoForm>({ parse, serialize, validate: seoErrors, root });
	const settingsQuery = useQuery(trpc.settings.getAll.queryOptions());
	const { state: f, setState } = form;
	const set = <K extends keyof SeoForm>(key: K, value: SeoForm[K]) =>
		setState((prev) => (prev ? { ...prev, [key]: value } : prev));

	const pageQuery = useQuery(trpc.public.getPage.queryOptions());
	const saved = settingsQuery.data ?? {};
	// The live page's fallbacks: a blank name is the account's own. The photo is the Profile photo or none.
	const profile = {
		name: saved.profile_name?.trim() || pageQuery.data?.profile?.name || "",
		bio: saved.bio?.trim() || "",
		image: saved.avatar_url || "",
	};
	const primaryColor = ogThemeColor({
		customPrimary: saved.custom_primary,
		themePreset: saved.theme_preset,
	});
	const ogCard = f ? (
		<OgPreviewCard
			{...resolvePageMetadata(f, profile)}
			siteUrl={env.NEXT_PUBLIC_SITE_URL}
			imageUrl={
				// Without a picture of its own the page is shared with the template.
				f.seoOgMode === "template" || !f.seoOgImage
					? ogTemplatePreviewUrl({
							template: f.seoOgTemplate,
							profileName: profile.name,
							bio: profile.bio,
							primaryColor,
							avatarUrl: profile.image,
						})
					: f.seoOgImage
			}
		/>
	) : null;

	usePreviewSlot({
		overrides: f
			? {
					settings: {
						seoTitle: f.seoTitle || null,
						seoDescription: f.seoDescription || null,
						seoOgImage: f.seoOgImage || null,
						siteLanguage: f.siteLanguage || null,
					},
				}
			: undefined,
		altView: ogCard ? { label: "Sharing", node: ogCard } : undefined,
		altDefault: true,
	});

	if (!f) {
		return (
			<DesignLoading
				name="sharing settings"
				cards={3}
				isError={form.isError}
				refetch={() => form.refetch()}
			/>
		);
	}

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
				onSave: form.save,
				onDiscard: form.discard,
			}}
		>
			<SeoSection
				fallback={resolvePageMetadata(null, profile)}
				seoTitle={f.seoTitle}
				seoDescription={f.seoDescription}
				seoOgImage={f.seoOgImage}
				seoOgMode={f.seoOgMode}
				seoOgTemplate={f.seoOgTemplate}
				profileName={profile.name}
				profileBio={profile.bio}
				primaryColor={primaryColor}
				errors={form.visibleErrors}
				touch={form.touch}
				onSeoTitleChange={(v) => set("seoTitle", v)}
				onSeoDescriptionChange={(v) => set("seoDescription", v)}
				onSeoOgImageChange={(v) => set("seoOgImage", v)}
				onSeoOgModeChange={(v) => set("seoOgMode", v)}
				onSeoOgTemplateChange={(v) => set("seoOgTemplate", v)}
			/>

			<SectionCard
				icon={Languages}
				title="Page language"
				description="The language you write in. It helps screen readers and search. LinkDen's own words, such as Share, stay in English."
			>
				<FormField
					id="seo-site-language"
					label="Language"
					hint="Arabic and Hebrew pages also run right to left."
				>
					{(control) => (
						<Select
							{...control}
							value={f.siteLanguage}
							onValueChange={(v) => set("siteLanguage", v)}
							items={languageItems(f.siteLanguage)}
						/>
					)}
				</FormField>
			</SectionCard>
		</DesignForm>
	);
}
