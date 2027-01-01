import type { CaptchaProvider } from "@linkden/validators/captcha-origins";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CAPTCHA_HEIGHTS } from "./contact-form-layout";
import { palette } from "./page-colors";
import { usePageColorMode } from "./use-page-color-mode";

// ─── CAPTCHA widget ────────────────────────────────────────────────────────
// Renders the configured provider's challenge with its public site key and
// reports the token. Verification stays server-side and fails closed
// (packages/api/src/utils/captcha.ts) — this only obtains the token. Tokens are
// single-use: the form remounts the widget (new `key`) after every attempt.
// Provider script/frame origins are allowed in the CSP in next.config.ts.

/** Must equal EXPECTED_CAPTCHA_ACTION in packages/api/src/utils/captcha.ts. */
export const CAPTCHA_ACTION = "contact";

/** After this the visitor gets a way on; a check that still arrives is used. */
const LOAD_LIMIT_MS = 15_000;

const SCRIPT_URL: Record<CaptchaProvider, string> = {
	turnstile: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
	// v2 checkbox (explicit render) — the docs describe reCAPTCHA as the checkbox challenge.
	recaptcha: "https://www.google.com/recaptcha/api.js?render=explicit",
	hcaptcha: "https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off",
};

const GLOBAL_NAME: Record<CaptchaProvider, string> = {
	turnstile: "turnstile",
	recaptcha: "grecaptcha",
	hcaptcha: "hcaptcha",
};

export function captchaScriptUrl(provider: CaptchaProvider, onloadCallback: string): string {
	return `${SCRIPT_URL[provider]}&onload=${encodeURIComponent(onloadCallback)}`;
}

interface RenderHandlers {
	siteKey: string;
	theme: "light" | "dark";
	onToken: (token: string | null) => void;
	/** The service reported an error. */
	onError?: () => void;
}

/** Explicit-render parameters for each provider's `render(container, params)`. */
export function captchaRenderParams(
	provider: CaptchaProvider,
	{ siteKey, theme, onToken, onError }: RenderHandlers,
): Record<string, unknown> {
	const common = {
		sitekey: siteKey,
		theme,
		callback: (token: string) => onToken(token || null),
		"expired-callback": () => onToken(null),
		"error-callback": () => {
			onToken(null);
			onError?.();
		},
	};
	// Only Turnstile takes an action at render time; the server rejects a token
	// whose reported action differs from CAPTCHA_ACTION.
	return provider === "turnstile" ? { ...common, action: CAPTCHA_ACTION } : common;
}

interface CaptchaApi {
	render(container: HTMLElement, params: Record<string, unknown>): string | number;
	remove?(widgetId: string | number): void;
}

const loaders = new Map<CaptchaProvider, Promise<CaptchaApi>>();

/** Load the provider script once per page; resolves with its global API. */
export function loadCaptchaApi(provider: CaptchaProvider): Promise<CaptchaApi> {
	const cached = loaders.get(provider);
	if (cached) return cached;
	const promise = new Promise<CaptchaApi>((resolve, reject) => {
		const w = window as unknown as Record<string, unknown>;
		const callback = `__linkdenCaptchaLoaded_${provider}`;
		const script = document.createElement("script");
		// After "Try again" a newer script shares the callback's name and the cache slot:
		// a late answer from this one may only take away its own.
		const forget = () => {
			if (loaders.get(provider) === promise) loaders.delete(provider);
		};
		// Another form may still wait for that older script, so whichever answers wakes both.
		const earlier = w[callback] as (() => void) | undefined;
		const done = () => {
			if (w[callback] === done) delete w[callback];
			earlier?.();
			const api = w[GLOBAL_NAME[provider]] as CaptchaApi | undefined;
			if (api && typeof api.render === "function") return resolve(api);
			forget();
			reject(new Error("CAPTCHA API unavailable"));
		};
		w[callback] = done;
		script.src = captchaScriptUrl(provider, callback);
		script.async = true;
		script.defer = true;
		script.onerror = () => {
			if (w[callback] === done) w[callback] = earlier;
			forget();
			script.remove();
			reject(new Error("CAPTCHA script failed to load"));
		};
		document.head.appendChild(script);
	});
	loaders.set(provider, promise);
	return promise;
}

interface CaptchaWidgetProps {
	id: string;
	provider: CaptchaProvider;
	siteKey: string;
	onToken: (token: string | null) => void;
	/** The form's own message, for a missing or expired answer. */
	error?: string;
}

export function CaptchaWidget({ id, provider, siteKey, onToken, error }: CaptchaWidgetProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const [loadFailed, setLoadFailed] = useState(false);
	const [attempt, setAttempt] = useState(0);
	const loaded = useRef(false);
	const againRef = useRef<HTMLButtonElement>(null);
	const colorMode = usePageColorMode();
	/** The check works after all. "Try again" goes away: focus on it moves to the box. */
	const recover = useEffectEvent(() => {
		if (againRef.current && document.activeElement === againRef.current)
			document.getElementById(id)?.focus();
		setLoadFailed(false);
	});
	const emitToken = useEffectEvent((token: string | null) => {
		if (token) recover();
		onToken(token);
	});
	// The theme is read once per mount: a new mode must not throw away a solved check.
	const initialTheme = useEffectEvent(() => colorMode);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is "Try again"
	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;
		let cancelled = false;
		let api: CaptchaApi | undefined;
		let widgetId: string | number | undefined;
		// A fresh child per mount: reCAPTCHA refuses to render twice into one node.
		const target = document.createElement("div");
		container.appendChild(target);
		const fail = () => {
			if (!cancelled) setLoadFailed(true);
		};
		const limit = window.setTimeout(fail, LOAD_LIMIT_MS);
		loadCaptchaApi(provider)
			.then((ready) => {
				loaded.current = true;
				if (cancelled) return;
				window.clearTimeout(limit);
				recover();
				api = ready;
				widgetId = ready.render(
					target,
					captchaRenderParams(provider, {
						siteKey,
						theme: initialTheme(),
						// reCAPTCHA can't be removed, so an old check may still expire.
						onToken: (token) => {
							if (!cancelled) emitToken(token);
						},
						onError: fail,
					}),
				);
			})
			.catch(() => {
				window.clearTimeout(limit);
				fail();
			});
		return () => {
			cancelled = true;
			window.clearTimeout(limit);
			if (api?.remove && widgetId !== undefined) {
				try {
					api.remove(widgetId);
				} catch {
					// Already gone.
				}
			}
			target.remove();
		};
	}, [provider, siteKey, attempt]);

	const tryAgain = () => {
		// A script that never answered is asked for again; a working one is kept.
		if (!loaded.current) loaders.delete(provider);
		setLoadFailed(false);
		setAttempt((n) => n + 1);
		// The button goes away with the message.
		document.getElementById(id)?.focus();
	};

	const describedBy = [error && `${id}-error`, loadFailed && `${id}-load-error`]
		.filter(Boolean)
		.join(" ");

	return (
		// Focus lands here for "Complete the spam check.": the service's own frame can't take it.
		// biome-ignore lint/a11y/useSemanticElements: a named box for focus, not a form fieldset
		<div
			id={id}
			role="group"
			aria-label="Spam check"
			aria-describedby={describedBy || undefined}
			tabIndex={-1}
			className="flex flex-col items-center rounded-md focus:outline-2 focus:outline-offset-2 focus:outline-solid"
			style={{ outlineColor: palette.cardFg }}
		>
			{/* Every service draws 300px. Too narrow: the row takes the form's side padding (--ld-form-side), then scrolls. */}
			<div className="self-stretch overflow-x-auto mx-[max(-1*var(--ld-form-side),min(0px,(100%-300px)/2))]">
				<div
					ref={containerRef}
					className="mx-auto w-max"
					style={{ minHeight: CAPTCHA_HEIGHTS[provider] }}
				/>
			</div>
			{error && (
				<p id={`${id}-error`} className="mt-1 text-sm" style={{ color: palette.errorInk }}>
					<span dir="ltr">{error}</span>
				</p>
			)}
			{/* On the page before it is filled, so it is read out. Empty, it takes no room. */}
			<p
				id={`${id}-load-error`}
				className="mt-1 text-center text-sm empty:mt-0"
				style={{ color: palette.errorInk }}
				role="alert"
			>
				{loadFailed && (
					<span dir="ltr">
						The spam check didn&apos;t load. Your message is still here. If you use an ad blocker or
						privacy extension, turn it off for this page, then try again. If you opened this page
						inside another app, copy your message, then open the page in your phone&apos;s browser.
					</span>
				)}
			</p>
			{loadFailed && (
				<button
					ref={againRef}
					type="button"
					onClick={tryAgain}
					className="mt-1 min-h-11 rounded-md px-3 text-small underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2"
					style={{ outlineColor: palette.fieldFocus }}
				>
					Try again
				</button>
			)}
		</div>
	);
}
