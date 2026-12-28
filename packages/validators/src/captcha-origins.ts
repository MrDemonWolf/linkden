/** The CAPTCHA providers a page can run. The one list; "none" and unset mean off. */
export const ACTIVE_CAPTCHA_PROVIDERS = ["turnstile", "recaptcha", "hcaptcha"] as const;
export type CaptchaProvider = (typeof ACTIVE_CAPTCHA_PROVIDERS)[number];

export function isCaptchaProvider(value: unknown): value is CaptchaProvider {
	return (ACTIVE_CAPTCHA_PROVIDERS as readonly unknown[]).includes(value);
}

/**
 * CSP origins of each CAPTCHA provider's widget, shared by the static site's policy
 * (apps/public/security.ts) and the Next app's (apps/web/next.config.ts). Import-free:
 * the Next config loads this file.
 */
export const CAPTCHA_SOURCES = {
	turnstile: {
		script: ["https://challenges.cloudflare.com"],
		style: [],
		connect: ["https://challenges.cloudflare.com"],
		frame: ["https://challenges.cloudflare.com"],
	},
	recaptcha: {
		// Loader, then runtime.
		script: ["https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/"],
		style: [],
		connect: ["https://www.google.com/recaptcha/"],
		frame: ["https://www.google.com/recaptcha/", "https://recaptcha.google.com/recaptcha/"],
	},
	hcaptcha: {
		script: ["https://hcaptcha.com", "https://*.hcaptcha.com"],
		style: ["https://hcaptcha.com", "https://*.hcaptcha.com"],
		connect: ["https://hcaptcha.com", "https://*.hcaptcha.com"],
		frame: ["https://hcaptcha.com", "https://*.hcaptcha.com"],
	},
} as const satisfies Record<CaptchaProvider, unknown>;

/**
 * The Next policy is fixed at build time, before the provider is known, so it allows
 * every provider. It names hCaptcha's loader host rather than the bare domain.
 */
export const CAPTCHA_ANY_PROVIDER = {
	script: [
		...CAPTCHA_SOURCES.turnstile.script,
		...CAPTCHA_SOURCES.recaptcha.script,
		"https://js.hcaptcha.com",
		"https://*.hcaptcha.com",
	],
	style: CAPTCHA_SOURCES.hcaptcha.style,
} as const;
