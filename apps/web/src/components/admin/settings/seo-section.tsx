"use client";

import { SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { ImageIcon, Search, TriangleAlert } from "lucide-react";
import { ImageUploadField } from "@/components/admin/image-upload-field";
import { SectionCard } from "@/components/admin/section-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Textarea } from "@/components/ui/textarea";
import { hasUndrawnLetters } from "@/lib/og-glyphs";
import {
	canonicalOgSearch,
	normalizeOgAvatar,
	normalizeOgParams,
	ogAllowedOrigins,
	ogDrawsAvatar,
} from "@/lib/og-params";
import { ogPalette } from "@/lib/og-template";
import { OG_TEMPLATES } from "@/lib/og-templates";

// Hard limits are the server's (settings registry); a value it accepts must
// stay editable, e.g. one restored from a backup.
const SEO_TITLE_MAX = SETTING_REGISTRY.seo_title?.maxLength ?? 100;
const SEO_DESCRIPTION_MAX = SETTING_REGISTRY.seo_description?.maxLength ?? 250;
// Search engines cut titles past ~70 and descriptions past ~160 chars:
// guidance only, never a validation error.
const SEO_TITLE_RECOMMENDED = 70;
const SEO_DESCRIPTION_RECOMMENDED = 160;

/** The advice for a length, with a live count next to it. Never an error. */
function lengthAdvice(length: number, best: number, max: number): React.ReactNode {
	if (length > max) return null; // The error names the limit that counts.
	if (length === 0) return `Keep it under ${best} characters.`;
	return (
		<>
			Keep it under {best} characters.{" "}
			<span className="font-medium text-foreground tabular-nums">{length}</span>{" "}
			{length < best ? "so far." : "so far, so search results may cut off the end."}
		</>
	);
}

/**
 * Field → message for every invalid value; `{}` when all valid. The share
 * image is upload-only (a relative `/api/images/…` path), so it is not checked.
 */
export function seoErrors(v: { seoTitle: string; seoDescription: string }): Record<string, string> {
	const errors: Record<string, string> = {};
	// Counts as the server and the counter do, so most emoji are two. Zod's `max` takes them as one.
	const limit = (text: string, max: number) =>
		text.length > max ? `Shorten this to ${max} characters or fewer.` : null;
	const title = limit(v.seoTitle, SEO_TITLE_MAX);
	if (title) errors.seoTitle = title;
	const description = limit(v.seoDescription, SEO_DESCRIPTION_MAX);
	if (description) errors.seoDescription = description;
	return errors;
}

/**
 * The `/og` template render for the preview (same params the live page uses).
 * Uploaded avatars are saved as relative paths, so they are resolved here exactly as the
 * route resolves them; otherwise every preview would take a redirect first.
 */
export function ogTemplatePreviewUrl(v: {
	template: string;
	profileName: string;
	bio: string;
	primaryColor: string;
	avatarUrl: string;
}): string {
	const params = normalizeOgParams(
		new URLSearchParams({
			template: v.template,
			name: v.profileName,
			bio: v.bio,
			theme: v.primaryColor,
		}),
	);
	// Settings load in the browser, so there is nothing to resolve during server rendering.
	const origin = typeof window === "undefined" ? "" : window.location.origin;
	const avatar = ogDrawsAvatar(params.template)
		? normalizeOgAvatar(v.avatarUrl, origin, ogAllowedOrigins(origin))
		: "";
	return `/og?${canonicalOgSearch(params, avatar)}`;
}

/** A template in outline, at the size of the real image and in the colors it will have. */
function TemplateDrawing({ template, primaryColor }: { template: string; primaryColor: string }) {
	// The same clean-up as the route, so an unknown template or color draws what it would.
	const params = normalizeOgParams(new URLSearchParams({ template, theme: primaryColor }));
	const colors = ogPalette(params.template, params.theme);
	const lines = (x: number, y: number, width: number, centered = true) => (
		<>
			<rect x={x} y={y} width={width} height={56} rx={12} fill={colors.ink} />
			<rect
				x={centered ? x + width * 0.15 : x}
				y={y + 92}
				width={width * 0.7}
				height={28}
				rx={8}
				fill={colors.soft}
			/>
		</>
	);
	const drawings: Record<string, React.ReactNode> = {
		minimal: (
			<>
				<rect x={540} y={196} width={120} height={14} rx={7} fill={colors.mark} />
				{lines(300, 262, 600)}
			</>
		),
		gradient: (
			<>
				<defs>
					<linearGradient id="og-tile-gradient" x1="0" y1="0" x2="1" y2="1">
						<stop offset="0" stopColor={colors.ground} />
						<stop offset="1" stopColor={colors.groundEnd} />
					</linearGradient>
				</defs>
				<rect width={1200} height={630} fill="url(#og-tile-gradient)" />
				{lines(300, 250, 600)}
			</>
		),
		bold: (
			<>
				<rect width={48} height={630} fill={colors.mark} />
				<rect x={130} y={190} width={160} height={24} rx={8} fill={colors.label} />
				{lines(130, 262, 640, false)}
			</>
		),
		profile: (
			<>
				<rect width={1200} height={630} fill={colors.groundEnd} />
				<rect x={240} y={75} width={720} height={480} rx={40} fill={colors.ground} />
				<circle cx={600} cy={210} r={80} fill={colors.mark} />
				{lines(380, 340, 440)}
			</>
		),
		doorway: (
			<>
				<path
					d="M86 640V318a204 204 0 0 1 408 0v322z"
					fill={colors.ink}
					stroke={colors.mark}
					strokeWidth={12}
				/>
				{lines(580, 262, 480, false)}
			</>
		),
	};
	return (
		<svg
			viewBox="0 0 1200 630"
			// The fill closes a hairline gap that rounding leaves between drawing and border.
			className="block h-auto w-full rounded-sm border border-border bg-border"
			aria-hidden="true"
		>
			<rect width={1200} height={630} fill={colors.ground} />
			{drawings[params.template]}
		</svg>
	);
}

const IMAGE_MODES = [
	{ value: "template", label: "Template" },
	{ value: "custom", label: "Your image" },
] as const;

interface SeoSectionProps {
	/** What the live page uses while the title or description is empty. */
	fallback: { title: string; description: string };
	seoTitle: string;
	seoDescription: string;
	seoOgImage: string;
	seoOgMode: string;
	seoOgTemplate: string;
	/** The name the templates draw. */
	profileName?: string;
	/** The bio the templates draw. */
	profileBio?: string;
	/** The page's primary color, which the templates are drawn in. */
	primaryColor?: string;
	/** The messages to show now, by field. */
	errors?: Partial<Record<string, string>>;
	touch?: (name: string, label: string) => void;
	onSeoTitleChange: (v: string) => void;
	onSeoDescriptionChange: (v: string) => void;
	onSeoOgImageChange: (v: string) => void;
	onSeoOgModeChange: (v: string) => void;
	onSeoOgTemplateChange: (v: string) => void;
}

/** Search result and Share image, the first two cards of Sharing. */
export function SeoSection({
	fallback,
	seoTitle,
	seoDescription,
	seoOgImage,
	seoOgMode,
	seoOgTemplate,
	profileName = "",
	profileBio = "",
	primaryColor = "",
	errors = {},
	touch,
	onSeoTitleChange,
	onSeoDescriptionChange,
	onSeoOgImageChange,
	onSeoOgModeChange,
	onSeoOgTemplateChange,
}: SeoSectionProps) {
	// What a shared link shows until there is a picture. An unknown template draws as the route draws it.
	const { template } = normalizeOgParams(new URLSearchParams({ template: seoOgTemplate }));
	const templateName = OG_TEMPLATES.find(({ id }) => id === template)?.name;
	const undrawn = [hasUndrawnLetters(profileName) && "name", hasUndrawnLetters(profileBio) && "bio"]
		.filter(Boolean)
		.join(" and ");

	return (
		<>
			<SectionCard
				icon={Search}
				title="Search result"
				description="What people see before they open your page."
			>
				<div className="space-y-4">
					<FormField
						id="s-seo-title"
						label="Title"
						hint={
							<>
								Shown in the browser tab and in search results. Leave blank to use your name.{" "}
								{lengthAdvice(seoTitle.length, SEO_TITLE_RECOMMENDED, SEO_TITLE_MAX)}
							</>
						}
						error={errors.seoTitle}
						counter={{ value: seoTitle, max: SEO_TITLE_MAX }}
						onBlur={() => touch?.("seoTitle", "Title")}
					>
						{(control) => (
							<Input
								{...control}
								name="seoTitle"
								value={seoTitle}
								onChange={(event) => onSeoTitleChange(event.target.value)}
								placeholder={fallback.title}
								autoComplete="off"
								dir="auto"
							/>
						)}
					</FormField>
					<FormField
						id="s-seo-desc"
						label="Description"
						hint={
							<>
								Shown under the title in search results. Leave blank to use your bio.{" "}
								{lengthAdvice(
									seoDescription.length,
									SEO_DESCRIPTION_RECOMMENDED,
									SEO_DESCRIPTION_MAX,
								)}
							</>
						}
						error={errors.seoDescription}
						counter={{ value: seoDescription, max: SEO_DESCRIPTION_MAX }}
						onBlur={() => touch?.("seoDescription", "Description")}
					>
						{(control) => (
							<Textarea
								{...control}
								name="seoDescription"
								value={seoDescription}
								onChange={(event) => onSeoDescriptionChange(event.target.value)}
								rows={3}
								placeholder={fallback.description}
								dir="auto"
							/>
						)}
					</FormField>
				</div>
			</SectionCard>

			<SectionCard
				icon={ImageIcon}
				title="Share image"
				description={
					seoOgMode === "custom"
						? "The image on the card when someone shares your page."
						: "The image on the card when someone shares your page. Templates show the name and bio from your profile, not the title above."
				}
			>
				<div className="space-y-4">
					<FormField id="s-seo-og-mode" label="Share image type" group>
						{(control) => (
							<SegmentedControl
								{...control}
								value={seoOgMode === "custom" ? "custom" : "template"}
								onValueChange={onSeoOgModeChange}
								options={IMAGE_MODES}
							/>
						)}
					</FormField>
					{seoOgMode === "custom" ? (
						<ImageUploadField
							id="s-seo-og-image"
							label="Share image"
							hint={`${seoOgImage ? "" : `Until you upload an image, shared links use the ${templateName} template. `}Best at 1200\u00a0×\u00a0630 pixels.`}
							value={seoOgImage}
							purpose="og_image"
							onUploadComplete={onSeoOgImageChange}
							aspectRatio="banner"
							previewFit="contain"
						/>
					) : (
						<>
							{undrawn && (
								<Alert variant="warning">
									<TriangleAlert aria-hidden="true" />
									<AlertTitle>{`These templates can't show your full ${undrawn}`}</AlertTitle>
									<AlertDescription>
										{`They only have Latin and Cyrillic letters. To show your ${undrawn}, choose Your image above.`}
									</AlertDescription>
								</Alert>
							)}
							<FormField id="s-seo-og-template" label="Template" group>
								{(control) => (
									<ChoiceGroup
										{...control}
										value={seoOgTemplate}
										onValueChange={onSeoOgTemplateChange}
										className="@min-[35rem]/choices:grid-cols-3"
									>
										{OG_TEMPLATES.map(({ id, name }) => (
											<ChoiceTile
												key={id}
												value={id}
												title={name}
												className="gap-2 p-2"
												media={<TemplateDrawing template={id} primaryColor={primaryColor} />}
											/>
										))}
									</ChoiceGroup>
								)}
							</FormField>
						</>
					)}
				</div>
			</SectionCard>
		</>
	);
}
