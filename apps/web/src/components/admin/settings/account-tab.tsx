"use client";

import { Settings2 } from "lucide-react";
import { useRef, useState } from "react";
import { LoadError } from "@/components/admin/load-error";
import { SectionCard } from "@/components/admin/section-header";
import { LoginSection } from "@/components/admin/settings/login-section";
import {
	PreferencesSection,
	parsePreferences,
	serializePreferences,
} from "@/components/admin/settings/preferences-section";
import { LoadingRegion } from "@/components/admin/skeleton-rows";
import { StickySaveBar } from "@/components/admin/sticky-save-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { useSettingsForm } from "@/hooks/use-settings-form";

/**
 * Settings, Account. Signing in (each row acts by itself), then the two editor
 * preferences, which are the only things here that wait for Save. The sign-in
 * part never waits for them or unmounts, so an open dialog survives a refresh.
 */
export function AccountTab() {
	const root = useRef<HTMLFormElement>(null);
	const form = useSettingsForm({
		parse: parsePreferences,
		serialize: serializePreferences,
		root,
	});
	const [isRetrying, setIsRetrying] = useState(false);
	const retry = async () => {
		setIsRetrying(true);
		await form.refetch();
		setIsRetrying(false);
	};

	return (
		<div className="space-y-6">
			<LoginSection />
			<SectionCard icon={Settings2} title="Preferences" description="Time zone and editor footer.">
				{form.state ? (
					<form
						ref={root}
						noValidate
						onSubmit={(event) => {
							event.preventDefault();
							void form.save();
						}}
					>
						<PreferencesSection state={form.state} onChange={form.setState} />
					</form>
				) : form.isError || isRetrying ? (
					<LoadError
						title="Couldn't load your preferences"
						onRetry={() => void retry()}
						isRetrying={isRetrying}
					/>
				) : (
					<LoadingRegion label="Loading preferences…">
						<div className="space-y-6">
							<Skeleton className="h-16" />
							<Skeleton className="h-10" />
						</div>
					</LoadingRegion>
				)}
			</SectionCard>
			<StickySaveBar
				isDirty={form.isDirty}
				isSaving={form.isSaving}
				errorCount={form.errorCount}
				saveError={form.saveError}
				changedElsewhere={form.changedElsewhere}
				announce={form.blurError}
				onSave={form.save}
				onDiscard={form.discard}
			/>
		</div>
	);
}
