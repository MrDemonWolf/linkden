"use client";

import { FormField, SettingList } from "@/components/ui/form-field";
import { Select } from "@/components/ui/select";
import { SwitchRow } from "./switch-row";

const COMMON_TIMEZONES = [
	// Americas
	{ label: "Pacific Time (US & Canada)", value: "America/Los_Angeles" },
	{ label: "Mountain Time (US & Canada)", value: "America/Denver" },
	{ label: "Central Time (US & Canada)", value: "America/Chicago" },
	{ label: "Eastern Time (US & Canada)", value: "America/New_York" },
	{ label: "Atlantic Time (Canada)", value: "America/Halifax" },
	{ label: "São Paulo", value: "America/Sao_Paulo" },
	{ label: "Buenos Aires", value: "America/Argentina/Buenos_Aires" },
	{ label: "Bogotá", value: "America/Bogota" },
	{ label: "Mexico City", value: "America/Mexico_City" },
	// Europe
	{ label: "UTC", value: "UTC" },
	{ label: "London (GMT/BST)", value: "Europe/London" },
	{ label: "Paris / Berlin / Rome", value: "Europe/Paris" },
	{ label: "Helsinki", value: "Europe/Helsinki" },
	{ label: "Kyiv", value: "Europe/Kyiv" },
	{ label: "Moscow", value: "Europe/Moscow" },
	{ label: "Istanbul", value: "Europe/Istanbul" },
	// Asia/Pacific
	{ label: "Dubai", value: "Asia/Dubai" },
	{ label: "Kolkata (IST)", value: "Asia/Kolkata" },
	{ label: "Bangkok", value: "Asia/Bangkok" },
	{ label: "Singapore / Kuala Lumpur", value: "Asia/Singapore" },
	{ label: "Shanghai / Beijing", value: "Asia/Shanghai" },
	{ label: "Tokyo", value: "Asia/Tokyo" },
	{ label: "Seoul", value: "Asia/Seoul" },
	{ label: "Sydney", value: "Australia/Sydney" },
	{ label: "Auckland", value: "Pacific/Auckland" },
];

/** Admin-only preferences: nothing here touches the public page. */
export interface PreferencesState {
	timezone: string;
	adminBrandingEnabled: boolean;
}

export function parsePreferences(s: Record<string, string>): PreferencesState {
	return {
		timezone: s.timezone ?? "",
		adminBrandingEnabled: s.admin_branding_enabled !== "false",
	};
}

export function serializePreferences(s: PreferencesState) {
	return [
		{ key: "timezone" as const, value: s.timezone },
		{ key: "admin_branding_enabled" as const, value: String(s.adminBrandingEnabled) },
	];
}

/**
 * Zone options: the common list, plus this browser's zone and the stored value
 * when either is missing from it (a restored backup can hold any valid zone,
 * and a Select can't show a value it has no option for).
 */
export function timezoneItems(stored: string, browserZone: string | undefined) {
	const known = new Set(COMMON_TIMEZONES.map((z) => z.value));
	const extra: { label: string; value: string }[] = [];
	if (browserZone && !known.has(browserZone)) {
		extra.push({
			label: `${browserZone.replaceAll("_", " ")} (this device)`,
			value: browserZone,
		});
		known.add(browserZone);
	}
	if (stored && !known.has(stored)) {
		extra.push({ label: stored.replaceAll("_", " "), value: stored });
	}
	// Unset means UTC: Insights buckets days on the server, which can't see the browser's zone.
	return [{ value: "", label: "Not set (UTC)" }, ...extra, ...COMMON_TIMEZONES];
}

function browserTimeZone(): string | undefined {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone;
	} catch {
		return undefined;
	}
}

export function PreferencesSection({
	state,
	onChange,
}: {
	state: PreferencesState;
	onChange: (next: PreferencesState) => void;
}) {
	const set = <K extends keyof PreferencesState>(key: K, value: PreferencesState[K]) =>
		onChange({ ...state, [key]: value });

	return (
		<SettingList>
			<FormField
				id="timezone"
				label="Time zone"
				hint="Used in your Inbox, for publishing and for nightly copies. Block schedules and the Wallet pass date use this device's time zone."
				layout="row"
			>
				{(control) => (
					<Select
						{...control}
						name="timezone"
						value={state.timezone}
						onValueChange={(v) => set("timezone", v)}
						items={timezoneItems(state.timezone, browserTimeZone())}
					/>
				)}
			</FormField>
			<SwitchRow
				label='Show "Powered by LinkDen"'
				description="At the bottom of the editor."
				checked={state.adminBrandingEnabled}
				onCheckedChange={(v) => set("adminBrandingEnabled", v)}
			/>
		</SettingList>
	);
}
