"use client";

import { type ThemePreset, themePresets } from "@linkden/ui/themes";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { AuthFormError, AuthFormStatus, AuthView, WIDE_BUTTON } from "@/components/admin/auth-form";
import { PagePreview } from "@/components/admin/page-preview";
import { Button } from "@/components/ui/button";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";
import { type StepFailure, stepFailure } from "../requests";
import { StepProgress, useIsHere } from "./step-parts";

/** The start of a page in one of the preset's two color sets. */
function PresetHalf({ colors }: { colors: Record<string, string> }) {
	return (
		<span
			className="flex flex-1 flex-col items-center gap-1.5 px-2 py-2.5"
			style={{ backgroundColor: colors["--ld-background"] }}
		>
			<span className="size-3 rounded-full" style={{ backgroundColor: colors["--ld-accent"] }} />
			<span className="h-3 w-full rounded-sm" style={{ backgroundColor: colors["--ld-primary"] }} />
			<span
				className="h-3 w-full rounded-sm border"
				style={{ backgroundColor: colors["--ld-card"], borderColor: colors["--ld-border"] }}
			/>
		</span>
	);
}

function PresetPicture({ preset }: { preset: ThemePreset }) {
	return (
		<span className="flex">
			<PresetHalf colors={preset.cssVars.light} />
			<PresetHalf colors={preset.cssVars.dark} />
		</span>
	);
}

export function LookStep({
	hasUnsavedPage,
	preset,
	onPresetChange,
	onBack,
	onDone,
}: {
	/** Step 2 was left with text that is not saved. */
	hasUnsavedPage: boolean;
	preset: string;
	onPresetChange: (preset: string) => void;
	onBack: () => void;
	onDone: () => void;
}) {
	const saveTheme = useMutation(trpc.settings.updateBulk.mutationOptions());
	const [isSaving, setIsSaving] = useState(false);
	const [failure, setFailure] = useState<StepFailure | null>(null);
	const isHere = useIsHere();

	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (isSaving) return;
		setFailure(null);
		setIsSaving(true);
		try {
			await saveTheme.mutateAsync([{ key: "theme_preset", value: preset }]);
			if (isHere.current) onDone();
		} catch (error) {
			if (!isHere.current) return;
			setIsSaving(false);
			setFailure(stepFailure(error, "Couldn't save the theme. Try again, or skip this for now."));
		}
	};

	return (
		<AuthView
			title="Pick a look"
			description={
				<>
					<p>You can change colors and layout later.</p>
					{hasUnsavedPage && (
						<p className="mt-2">
							You skipped saving what you typed for your page. Choose Back to save it, or finish
							without it.
						</p>
					)}
				</>
			}
			focus="heading"
			progress={<StepProgress step={3} />}
		>
			<form method="post" onSubmit={submit} className="flex flex-col gap-6">
				<div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_390px] lg:gap-8">
					<ChoiceGroup
						aria-label="Look"
						value={preset}
						onValueChange={onPresetChange}
						// The request has the choice already: another one now would never be saved.
						disabled={isSaving}
						// Three in a row beside the preview, so the buttons are in view. In rem, so large text keeps fewer.
						className="@min-[30rem]/choices:grid-cols-3"
					>
						{themePresets.map((option) => (
							<ChoiceTile
								key={option.name}
								value={option.name}
								title={option.label}
								media={<PresetPicture preset={option} />}
							/>
						))}
					</ChoiceGroup>
					{/* Above the tiles below 1024px, so a choice shows without scrolling. */}
					<PagePreview
						className="order-first [--look-preview:320px] lg:sticky lg:top-6 lg:order-none lg:self-start lg:[--look-preview:500px]"
						showHeader={false}
						maxHeight="var(--look-preview)"
						overrides={{ settings: { themePreset: preset } }}
					/>
				</div>

				<div>
					<AuthFormError message={failure?.text ?? ""} signIn={failure?.signIn} />
					<div className="flex flex-wrap items-center gap-2">
						<Button type="button" variant="outline" size="lg" onClick={onBack}>
							Back
						</Button>
						<Button
							type="button"
							variant="outline"
							size="lg"
							className="max-w-full"
							onClick={onDone}
						>
							Skip for now
						</Button>
						<Button
							type="submit"
							size="lg"
							className={cn(WIDE_BUTTON, "sm:ml-auto sm:w-auto")}
							loading={isSaving}
							loadingText="Saving…"
						>
							Finish setup
						</Button>
					</div>
					<AuthFormStatus errorCount={0} blurError={null} isBusy={isSaving} />
				</div>
			</form>
		</AuthView>
	);
}
