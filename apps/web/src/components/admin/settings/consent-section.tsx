"use client";

import { SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { SectionLabel } from "@/components/admin/section-header";
import { FormField, SettingList } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { normalizeUrl } from "@/lib/validate";
import { legalLinkError } from "./branding-section";
import { SwitchRow } from "./switch-row";

// The server's cap (settings registry), not a copy of it.
const CONSENT_TEXT_MAX = SETTING_REGISTRY.consent_banner_text?.maxLength ?? 500;

/** The banner's own words in consent-banner.tsx. The test keeps the two the same. */
const DEFAULT_MESSAGE =
	"Embedded videos and music may use third-party cookies. Choose whether to load embedded media. LinkDen does not track profile views or button clicks.";

/** Field → message for invalid consent values. Only checked while the banner is enabled (the fields are hidden otherwise). */
export function consentErrors(
	v: { enabled: boolean; bannerText: string; privacyUrl: string },
	savedUrl?: string,
): Record<string, string> {
	if (!v.enabled) return {};
	const errors: Record<string, string> = {};
	// Counts as the server and the counter do, so most emoji are two. Zod's `max` takes them as one.
	if (v.bannerText.length > CONSENT_TEXT_MAX) {
		errors.consentBannerText = `Shorten this to ${CONSENT_TEXT_MAX} characters or fewer.`;
	}
	const url = legalLinkError(v.privacyUrl, savedUrl);
	if (url) errors.consentPrivacyUrl = url;
	return errors;
}

interface ConsentCategories {
	analytics: boolean;
	marketing: boolean;
	functional: boolean;
}

interface ConsentSectionProps {
	enabled: boolean;
	/** Names of typed values that the switch hides and a save leaves out. */
	hidden?: readonly string[];
	bannerText: string;
	privacyUrl: string;
	categories: ConsentCategories;
	onEnabledChange: (v: boolean) => void;
	onBannerTextChange: (v: string) => void;
	onPrivacyUrlChange: (v: string) => void;
	onCategoriesChange: (v: ConsentCategories) => void;
	/** The messages to show now, by the names in `consentErrors`. */
	errors?: Partial<Record<string, string>>;
	touch?: (name: string, label: string) => void;
}

export function ConsentSection({
	enabled,
	hidden = [],
	bannerText,
	privacyUrl,
	categories,
	onEnabledChange,
	onBannerTextChange,
	onPrivacyUrlChange,
	onCategoriesChange,
	errors = {},
	touch,
}: ConsentSectionProps) {
	return (
		<div className="space-y-6">
			<div className="space-y-2">
				<SwitchRow
					label="Show privacy banner"
					description={
						enabled
							? "Shows only when your page has an embed."
							: "Embeds load without asking. Check whether your local privacy law allows that."
					}
					checked={enabled}
					onCheckedChange={onEnabledChange}
				/>
				<p id="consent-held" role="status" className="text-helper text-muted-foreground">
					{hidden.includes("consentBannerText") &&
						`The banner text isn't saved, because it's over ${CONSENT_TEXT_MAX} characters. `}
					{hidden.includes("consentPrivacyUrl") &&
						"The privacy policy link isn't saved, because it can't be used as a link. "}
					{hidden.some((name) => name.startsWith("consent")) &&
						"Turn the privacy banner on to fix this."}
				</p>
			</div>

			{enabled && (
				<>
					<div className="space-y-4">
						<SectionLabel>Visitor choices</SectionLabel>
						<SettingList>
							<SwitchRow
								label="Essential"
								description="Always on. Remembers the choice a visitor makes here."
								checked
								disabled
							/>
							<SwitchRow
								label="Embedded media"
								description="Lets visitors allow YouTube, Spotify and other embeds. When off, the banner stays hidden and each embed waits for its own Load button."
								checked={categories.functional}
								onCheckedChange={(v) => onCategoriesChange({ ...categories, functional: v })}
							/>
						</SettingList>
					</div>

					<div className="space-y-4">
						<FormField
							id="consent-text"
							label="Banner text"
							hint={
								<>
									Leave blank to use this message:
									<span className="mt-1 block">{DEFAULT_MESSAGE}</span>
								</>
							}
							error={errors.consentBannerText}
							counter={{ value: bannerText, max: CONSENT_TEXT_MAX }}
							onBlur={() => touch?.("consentBannerText", "Banner text")}
						>
							{(control) => (
								<Textarea
									{...control}
									name="consentBannerText"
									value={bannerText}
									onChange={(event) => onBannerTextChange(event.target.value)}
									rows={3}
								/>
							)}
						</FormField>
						<FormField
							id="consent-privacy-url"
							label="Privacy policy link"
							hint="Leave blank to use the privacy policy above."
							error={errors.consentPrivacyUrl}
							onBlur={() => {
								const url = normalizeUrl(privacyUrl);
								if (url !== privacyUrl) onPrivacyUrlChange(url);
								touch?.("consentPrivacyUrl", "Privacy policy link");
							}}
						>
							{(control) => (
								<Input
									{...control}
									name="consentPrivacyUrl"
									type="url"
									value={privacyUrl}
									onChange={(event) => onPrivacyUrlChange(event.target.value)}
									placeholder="https://example.com/privacy"
								/>
							)}
						</FormField>
					</div>
				</>
			)}
		</div>
	);
}
