"use client";

import type { BannerPreset } from "@linkden/ui/banner-presets";
import { Image as ImageIcon, TriangleAlert } from "lucide-react";
import { ImageUploadField } from "@/components/admin/image-upload-field";
import { SectionCard } from "@/components/admin/section-header";
import { ShaderBanner } from "@/components/public/shader-banner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { FormField } from "@/components/ui/form-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";

const TYPES = [
	{ value: "preset", label: "Patterns" },
	{ value: "custom", label: "Your image" },
] as const;

type Mode = "light" | "dark";
const BOTH: readonly Mode[] = ["light", "dark"];

export function BannerSection({
	bannerEnabled,
	bannerMode,
	bannerPreset,
	bannerCustomUrl,
	patterns,
	mode,
	onBannerEnabledChange,
	onBannerModeChange,
	onBannerPresetChange,
	onBannerCustomUrlChange,
}: {
	bannerEnabled: boolean;
	bannerMode: "preset" | "custom";
	bannerPreset: string;
	bannerCustomUrl: string;
	/** The patterns in the saved theme's colors and the page background behind them, for each mode. */
	patterns: Record<Mode, { presets: BannerPreset[]; bg: string }>;
	/** The preview's mode. */
	mode: Mode;
	onBannerEnabledChange: (value: boolean) => void;
	onBannerModeChange: (value: "preset" | "custom") => void;
	onBannerPresetChange: (value: string) => void;
	onBannerCustomUrlChange: (url: string) => void;
}) {
	const hasBanner = bannerMode === "preset" ? bannerPreset : bannerCustomUrl;

	return (
		<SectionCard icon={ImageIcon} title="Banner">
			<div className="space-y-4">
				<FormField
					id="banner-enabled"
					label="Show banner"
					hint="A strip behind your photo."
					layout="switch"
				>
					{(control) => (
						<Switch {...control} checked={bannerEnabled} onCheckedChange={onBannerEnabledChange} />
					)}
				</FormField>

				{bannerEnabled && (
					<>
						<FormField id="banner-type" label="Banner type" group>
							{(control) => (
								<SegmentedControl
									{...control}
									value={bannerMode}
									onValueChange={onBannerModeChange}
									options={TYPES}
								/>
							)}
						</FormField>

						{/* On, but nothing to draw. Judged on the unsaved form, so it says nothing about the live page. */}
						{!hasBanner && (
							<Alert variant="warning">
								<TriangleAlert aria-hidden="true" />
								<AlertTitle>Nothing picked yet</AlertTitle>
								<AlertDescription>
									{bannerMode === "preset"
										? "Pick a pattern below, then save."
										: "Upload an image below, then save."}
								</AlertDescription>
							</Alert>
						)}

						{bannerMode === "preset" ? (
							<FormField
								id="banner-pattern"
								label="Pattern"
								hint="Theme patterns show light mode on the left and dark mode on the right."
								group
							>
								{(control) => (
									<ChoiceGroup
										{...control}
										value={bannerPreset}
										onValueChange={onBannerPresetChange}
										className="@min-[22.5rem]/choices:grid-cols-3 @min-[38.75rem]/choices:grid-cols-5"
									>
										{patterns[mode].presets.map((preset) => (
											<ChoiceTile
												key={preset.id}
												value={preset.id}
												title={preset.name}
												className="gap-2 p-2"
												media={
													<span className="flex h-14">
														{/* These follow the theme: light on the left and dark on the right, as on the theme tiles. */}
														{(preset.id.startsWith("theme-") ? BOTH : [mode]).map((half) => {
															const { presets, bg } = patterns[half];
															const drawn = presets.find(({ id }) => id === preset.id) ?? preset;
															return (
																<span
																	key={half}
																	className="relative flex-1"
																	style={{ backgroundColor: bg }}
																>
																	{drawn.type === "css" ? (
																		<span
																			className={`absolute inset-0 ${drawn.className ?? ""}`}
																			style={drawn.style}
																		/>
																	) : (
																		<ShaderBanner preset={drawn} staticPreview />
																	)}
																</span>
															);
														})}
													</span>
												}
											/>
										))}
									</ChoiceGroup>
								)}
							</FormField>
						) : (
							<ImageUploadField
								id="banner-image"
								label="Banner image"
								hint="A wide image works best. Your page shows a strip from the middle."
								value={bannerCustomUrl}
								purpose="banner"
								aspectRatio="banner"
								onUploadComplete={onBannerCustomUrlChange}
							/>
						)}
					</>
				)}
			</div>
		</SectionCard>
	);
}
