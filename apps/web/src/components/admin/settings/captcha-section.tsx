"use client";

import { CAPTCHA_PROVIDERS, SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FormField, SettingList } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { TEST_NEEDS } from "./email-section";
import { SecretInput, secretHint } from "./secret-input";

// Same caps the server applies (settings registry).
const SITE_KEY_MAX = SETTING_REGISTRY.captcha_site_key?.maxLength ?? 512;
const SECRET_KEY_MAX = SETTING_REGISTRY.captcha_secret_key?.maxLength ?? 512;

const PROVIDER_LABELS: Record<(typeof CAPTCHA_PROVIDERS)[number], string> = {
	none: "None",
	turnstile: "Cloudflare Turnstile",
	recaptcha: "Google reCAPTCHA v2 (checkbox)",
	hcaptcha: "hCaptcha",
};

// Every provider the server can verify (the registry enum), nothing more.
const PROVIDER_ITEMS = CAPTCHA_PROVIDERS.map((value) => ({ value, label: PROVIDER_LABELS[value] }));

/** Where each service shows its two keys. */
const KEY_PAGES: Record<string, { name: string; href: string }> = {
	turnstile: {
		name: "Cloudflare Turnstile",
		href: "https://dash.cloudflare.com/?to=/:account/turnstile",
	},
	recaptcha: { name: "Google reCAPTCHA", href: "https://www.google.com/recaptcha/admin" },
	hcaptcha: { name: "hCaptcha", href: "https://dashboard.hcaptcha.com/sites" },
};
export const serviceName = (provider: string) => KEY_PAGES[provider]?.name ?? provider;

export interface CaptchaState {
	captchaProvider: string;
	captchaSiteKey: string;
	captchaSecretKey: string;
}

/** A provider is picked, so its two keys are on screen and needed. */
export const usesCaptcha = (v: CaptchaState) =>
	v.captchaProvider !== "" && v.captchaProvider !== "none";

function keyError(value: string, empty: string, max: number): string | undefined {
	const key = value.trim();
	if (!key) return empty;
	return key.length > max ? `Shorten this to ${max} characters or fewer.` : undefined;
}

/**
 * Field → message for invalid CAPTCHA keys. Both are needed once a provider is
 * on: the form draws the check from the site key, and the server verifies with
 * the secret and fails closed, so with one missing every message is refused.
 */
export function captchaErrors(v: CaptchaState): Record<string, string> {
	if (!usesCaptcha(v)) return {};
	const errors: Record<string, string> = {};
	const site = keyError(v.captchaSiteKey, "Enter the site key.", SITE_KEY_MAX);
	if (site) errors.captchaSiteKey = site;
	// A saved secret comes back masked, which counts as filled.
	const secret = keyError(v.captchaSecretKey, "Enter the secret key.", SECRET_KEY_MAX);
	if (secret) errors.captchaSecretKey = secret;
	return errors;
}

/** Whether the saved settings let messages through. A restored backup has no secret key. */
function statusText(saved: CaptchaState): string {
	if (!usesCaptcha(saved)) return "Spam protection is off.";
	const name = serviceName(saved.captchaProvider);
	return saved.captchaSiteKey && saved.captchaSecretKey
		? `${name} is on. LinkDen hasn't tested the keys. To check them, send a message from your page. ${TEST_NEEDS}`
		: `${name} is on, but a key is missing. Your contact form can't take messages until you add it.`;
}

/** What happens to the saved keys, once another service is picked. */
function changeText(state: CaptchaState, saved: CaptchaState): string | null {
	if (state.captchaProvider === saved.captchaProvider || !usesCaptcha(saved)) return null;
	const before = serviceName(saved.captchaProvider);
	return usesCaptcha(state)
		? `The saved keys are for ${before}. Enter both keys from ${serviceName(state.captchaProvider)}.`
		: `Saving turns spam protection off. The ${before} keys stay saved.`;
}

/**
 * What to do about the secret key when the site key was also changed in another tab: the two
 * keys on screen may then be from two sites. Null when that can't be.
 */
export function pairWarning(state: CaptchaState, saved: CaptchaState): string | null {
	if (!usesCaptcha(state) || state.captchaProvider !== saved.captchaProvider) return null;
	const changed = "The site key was changed in another tab or on another device.";
	if (state.captchaSecretKey !== "" && state.captchaSecretKey !== saved.captchaSecretKey) {
		return `${changed} Check that your secret key goes with the site key shown here, then save.`;
	}
	return state.captchaSiteKey.trim() === saved.captchaSiteKey.trim()
		? null
		: `${changed} Paste the secret key that goes with the site key shown here, then save.`;
}

interface CaptchaSectionProps {
	state: CaptchaState;
	/** The values on the server. */
	saved: CaptchaState;
	onChange: (patch: Partial<CaptchaState>) => void;
	/** The errors to show now. */
	errors: Record<string, string>;
	/** `pairWarning`, while the form has a change made somewhere else. */
	warning?: string | null;
	touch: (name: string, label: string) => void;
}

export function CaptchaSection({
	state,
	saved,
	onChange,
	errors,
	warning,
	touch,
}: CaptchaSectionProps) {
	const isKeyMissing = usesCaptcha(saved) && !(saved.captchaSiteKey && saved.captchaSecretKey);
	const keyPage = KEY_PAGES[state.captchaProvider];
	const change = changeText(state, saved);
	/** The key on screen was saved before the service was turned off, maybe for another one. */
	const isOld = (key: "captchaSiteKey" | "captchaSecretKey") =>
		!usesCaptcha(saved) && saved[key] !== "" && saved[key] === state[key];
	const isSiteOld = isOld("captchaSiteKey");
	const isSecretOld = isOld("captchaSecretKey");
	const service = serviceName(state.captchaProvider);
	const oneOld = `This key was saved earlier. Check that it is from ${service}, or paste a new one.`;
	const bothOld = `This key and the secret key were saved earlier. Check that both are from ${service}.`;
	return (
		<div className="space-y-4">
			{isKeyMissing ? (
				<Alert variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertDescription>
						<p>{statusText(saved)}</p>
					</AlertDescription>
				</Alert>
			) : (
				<p className="text-ui">{statusText(saved)}</p>
			)}
			<SettingList>
				<FormField
					id="captchaProvider"
					label="Service"
					layout="row"
					hint={
						<>
							A CAPTCHA is a quick check for visitors before they send a message. Get the site key
							and the secret key for the same site from the service you pick.
							{keyPage && (
								<>
									{" "}
									<a
										href={keyPage.href}
										target="_blank"
										rel="noopener"
										className="rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75"
									>
										Get keys from {keyPage.name}
										<span className="sr-only"> (opens in new tab)</span>
									</a>
								</>
							)}
							{change && <span className="mt-2 block text-foreground">{change}</span>}
						</>
					}
				>
					{(control) => (
						<Select
							{...control}
							name="captchaProvider"
							value={state.captchaProvider}
							onValueChange={(captchaProvider) => onChange({ captchaProvider })}
							items={PROVIDER_ITEMS}
						/>
					)}
				</FormField>
				{usesCaptcha(state) && (
					<FormField
						id="captchaSiteKey"
						label="Site key"
						layout="row"
						hint={isSiteOld ? (isSecretOld ? bothOld : oneOld) : undefined}
						error={errors.captchaSiteKey}
						onBlur={() => touch("captchaSiteKey", "Site key")}
					>
						{(control) => (
							<Input
								{...control}
								name="captchaSiteKey"
								value={state.captchaSiteKey}
								onChange={(event) => onChange({ captchaSiteKey: event.target.value })}
								autoComplete="off"
								autoCapitalize="none"
								spellCheck={false}
								className="font-mono"
							/>
						)}
					</FormField>
				)}
				{usesCaptcha(state) && (
					<FormField
						id="captchaSecretKey"
						label="Secret key"
						layout="row"
						hint={
							warning ? (
								<span className="text-foreground">{warning}</span>
							) : isSecretOld && !isSiteOld ? (
								oneOld
							) : (
								secretHint(state.captchaSecretKey)
							)
						}
						error={errors.captchaSecretKey}
						onBlur={() => touch("captchaSecretKey", "Secret key")}
					>
						{(control) => (
							<SecretInput
								{...control}
								name="captchaSecretKey"
								type="password"
								value={state.captchaSecretKey}
								onValueChange={(captchaSecretKey) => onChange({ captchaSecretKey })}
							/>
						)}
					</FormField>
				)}
			</SettingList>
		</div>
	);
}
