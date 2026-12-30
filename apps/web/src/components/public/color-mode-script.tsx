import { pageDirection, pageLanguage } from "./page-direction";

export const COLOR_MODE_COOKIE = "linkden-color-mode";
/**
 * Client hint carrying the OS light/dark preference (Chromium). Requested via
 * `Accept-CH` on "/" in next.config.ts, so from the second visit on the server
 * marks a `system` page with the right mode for readers without JavaScript.
 * With it, the script below decides before the first paint. A request header:
 * nothing is stored on the visitor's device.
 */
export const COLOR_SCHEME_HINT_HEADER = "sec-ch-prefers-color-scheme";

export type ColorMode = "light" | "dark";

/** `/admin` and below keep the admin's own theme (next-themes); every other route is public. */
export const ADMIN_PATH = /^\/admin(?:\/|$)/;
/** next-themes' default in Providers, shared with the pre-paint script below. */
export const ADMIN_DEFAULT_THEME = "dark";

/**
 * Puts the mode on <html> as the `.dark` class and native `color-scheme`, which
 * shared components, dialogs and controls follow. Expects `m` and `r`, the root.
 */
const PAINT_MODE = 'r.classList.remove("light","dark");r.classList.add(m);r.style.colorScheme=m;';
const COOKIE_MATCH = `document.cookie.match(/(?:^|; )${COLOR_MODE_COOKIE}=(light|dark)/)`;
const SYSTEM_MODE = 'matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"';

/**
 * The mode a public route shows: the one its page resolved, else (404, offline
 * and error pages load no settings) the visitor's saved choice, else the OS.
 */
export function readPageColorMode(): ColorMode {
	let mode = document.documentElement.dataset.ldMode;
	try {
		mode ??= document.cookie.match(new RegExp(`(?:^|; )${COLOR_MODE_COOKIE}=(light|dark)`))?.[1];
	} catch {
		// Cookies refused: the system decides.
	}
	if (mode === "light" || mode === "dark") return mode;
	return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Calls back when the page's mode changes; returns the unsubscribe. */
export function watchPageColorMode(onChange: () => void) {
	const observer = new MutationObserver(onChange);
	observer.observe(document.documentElement, { attributeFilter: ["data-ld-mode"] });
	return () => observer.disconnect();
}

/**
 * Root-layout paint for every route, before first paint: `readPageColorMode`'s
 * answer on public routes, the stored next-themes choice under /admin. The admin
 * branch matters for a prerendered 404 there: its HTML is built without the
 * pathname. It leaves `data-ld-mode` alone: only a real page sets it. Reading
 * and painting stand apart, so a browser that refuses storage still gets a mode.
 */
export function PublicRouteModeScript() {
	const js = `(function(){var r=document.documentElement,a=${ADMIN_PATH}.test(location.pathname),m;try{if(a)m=localStorage.getItem("theme");else{var c=${COOKIE_MATCH};m=c&&c[1]}}catch(e){}try{m=m||(a?"${ADMIN_DEFAULT_THEME}":"system");if(m==="system")m=${SYSTEM_MODE};${PAINT_MODE}}catch(e){}})()`;
	// biome-ignore lint/security/noDangerouslySetInnerHtml: static script
	return <script dangerouslySetInnerHTML={{ __html: js }} />;
}

/**
 * The mode to server-render: the visitor's explicit toggle, else for a
 * `system` default the OS preference client hint when the browser sent one,
 * else the admin default.
 */
export function resolveInitialColorMode(opts: {
	cookieMode: string | undefined;
	systemHint: string | undefined;
	defaultColorMode: string;
}): ColorMode {
	const { cookieMode, systemHint, defaultColorMode } = opts;
	if (cookieMode === "light" || cookieMode === "dark") return cookieMode;
	if (defaultColorMode === "system" && (systemHint === "light" || systemHint === "dark")) {
		return systemHint;
	}
	return defaultColorMode === "dark" ? "dark" : "light";
}

/**
 * What the page needs before its other scripts have loaded. Inline on purpose:
 * a module script would run after hydration. Each part has its own `try`, so a
 * browser that refuses cookies still gets the rest.
 * 1. The visitor's mode, stamped on `<html data-ld-mode>` before first paint
 *    with the matching class and color-scheme: cookie, else the system for a
 *    `system` default, else the owner's default. CSS picks the colors by it.
 * 2. The page's language and direction on `<html>` (the live root layout is static).
 * 3. The light and dark switch (`data-ld-mode-toggle`), with the browser bar's
 *    color. Without a saved choice the bar's two `media` entries stand.
 * 4. `data-ld-failed` on a picture that didn't load (`img[data-ld-img]`).
 */
export function ColorModeScript({
	defaultColorMode,
	lang,
	bar,
}: {
	defaultColorMode: string;
	/** The Page language setting; anything but a usable tag gives English. */
	lang?: string | null;
	/** The browser bar's color in each mode. */
	bar?: { light: string; dark: string };
}) {
	// Whitelisted before interpolation so a stray settings value can't break
	// out of the script.
	const fallback =
		defaultColorMode === "dark" || defaultColorMode === "system" ? defaultColorMode : "light";
	const resolve = fallback === "system" ? SYSTEM_MODE : JSON.stringify(fallback);
	const isHex = (color: string) => /^#[0-9a-f]{6}$/i.test(color);
	const tint =
		bar && isHex(bar.light) && isHex(bar.dark)
			? `document.querySelectorAll('meta[name="theme-color"]').forEach(function(t){t.content=m==="dark"?"${bar.dark}":"${bar.light}"})`
			: "";
	const parts = [
		`c=${COOKIE_MATCH}`,
		`paint(c?c[1]:(${resolve}))`,
		// The page may have been made for a visitor without the cookie (static, cached).
		"if(c)tint(c[1])",
		`r.lang=${JSON.stringify(pageLanguage(lang) ?? "en")};r.dir=${JSON.stringify(pageDirection(lang))}`,
		`document.addEventListener("click",function(e){if(!e.target.closest("[data-ld-mode-toggle]"))return;var m=r.dataset.ldMode==="dark"?"light":"dark";paint(m);tint(m);try{document.cookie="${COLOR_MODE_COOKIE}="+m+"; path=/; max-age=31536000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"")}catch(e){}})`,
		// Load errors don't bubble: only the capture phase sees them.
		'document.addEventListener("error",function(e){var t=e.target;if(t.matches&&t.matches("img[data-ld-img]"))t.setAttribute("data-ld-failed","")},true)',
	];
	const js = `(function(){var r=document.documentElement,c=null;function paint(m){r.dataset.ldMode=m;${PAINT_MODE}}function tint(m){${tint}}${parts.map((p) => `try{${p}}catch(e){}`).join("")}})()`;
	// biome-ignore lint/security/noDangerouslySetInnerHtml: static, whitelisted script
	return <script dangerouslySetInnerHTML={{ __html: js }} />;
}
