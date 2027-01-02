// Admin custom CSS as the public page embeds it. The live page renders it as
// is (it is the owner's own page). The admin preview renders the same
// PublicPage *inside the authenticated admin document*, where an imported
// backup's CSS could restyle admin controls or beacon out preview content
// (`a[href^=…]{background:url(https://…)}`), so there it is confined:
//   - nested in `@scope (.ld-editor-preview)`, the preview's own wrapper, so no
//     selector can reach the admin UI. Not `.ld-page`: a plain selector never
//     matches the scope root, so the owner's `.ld-page` rules would do nothing;
//   - external fetches neutralised (url() to another origin, @import,
//     image-set() strings), keeping same-origin and /api/images assets;
//   - rejected outright if its braces don't balance, since an early `}` would
//     close the scope and let the rest apply to the whole admin page.

// Mirrors SETTING_REGISTRY.custom_css.maxLength; a test pins them (the registry would pull zod into the page).
const MAX_CSS = 20_000;

/** Keep a `</style` in the CSS from closing the inline <style> element. */
function escapeStyleClose(css: string): string {
	return css.replace(/<\/style/gi, "<\\/style");
}

export function liveCustomCss(css: string): string {
	return escapeStyleClose(css.slice(0, MAX_CSS));
}

/** True when `{`/`}` pair up outside comments, strings and escapes. */
export function hasBalancedBraces(css: string): boolean {
	let depth = 0;
	for (let i = 0; i < css.length; i++) {
		const ch = css[i];
		if (ch === "\\") {
			i++;
		} else if (ch === "/" && css[i + 1] === "*") {
			const end = css.indexOf("*/", i + 2);
			if (end === -1) return false;
			i = end + 1;
		} else if (ch === '"' || ch === "'") {
			let j = i + 1;
			while (j < css.length && css[j] !== ch) {
				if (css[j] === "\\") j++;
				if (/[\n\r\f]/.test(css[j] ?? "")) return false;
				j++;
			}
			if (j >= css.length) return false;
			i = j;
		} else if (ch === "{") {
			depth++;
		} else if (ch === "}") {
			depth--;
			if (depth < 0) return false;
		}
	}
	return depth === 0;
}

function isAllowedAsset(target: string, allowedOrigins: ReadonlySet<string>): boolean {
	// As the browser reads an address: no tabs or line ends, and no control characters before it.
	const t = target
		.replace(/[\t\n\r]/g, "")
		// biome-ignore lint/suspicious/noControlCharactersInRegex: the URL standard drops exactly these
		.replace(/^[\u0000-\u0020]+/, "")
		.trim();
	if (!t || t.startsWith("data:") || t.startsWith("#")) return true;
	// Relative URLs resolve against the admin origin — same-origin, fine.
	if (!/^[a-z][a-z0-9+.-]*:/i.test(t) && !t.startsWith("//")) return true;
	try {
		const url = new URL(t.startsWith("//") ? `https:${t}` : t);
		return allowedOrigins.has(url.origin);
	} catch {
		return false;
	}
}

// Read left to right like the browser, so a url( inside a comment or string is only text there.
// A bare address with a quote, bracket, brace or comment sign is left to the last `url(`.
const CSS_PARTS = new RegExp(
	[
		String.raw`(?<gap>/\*[\s\S]*?(?:\*/|$)|@import\b(?:"[^"]*"|'[^']*'|[^;{}"'])*;?)`,
		`"[^"]*"|'[^']*'`,
		String.raw`(?<url>url\([ \t\n\r\f]*(?:"(?<dq>[^"]*)"|'(?<sq>[^']*)'|(?<bare>(?:(?!/\*)[^()"'\s{}])*))[ \t\n\r\f]*\))`,
		// image-set()/src() accept bare strings as URLs, so they go as well.
		String.raw`(?<fetcher>(?:image-set|\bsrc)\s*\(|url\()`,
	].join("|"),
	"gi",
);

/**
 * Drop every way the CSS could make the admin's browser fetch a foreign URL.
 * Run on escape-free CSS (see `previewCustomCss`): an escaped `\75 rl(` is
 * still a url() to the CSS parser.
 */
export function stripExternalFetches(css: string, allowedOrigins: ReadonlySet<string>): string {
	return css.replace(CSS_PARTS, (match, ...args) => {
		const { gap, url, dq, sq, bare, fetcher } = args.at(-1) as Record<string, string | undefined>;
		// A space, not nothing: `image-/**/set(` must not become one word.
		if (gap) return " ";
		if (url) return isAllowedAsset(dq ?? sq ?? bare ?? "", allowedOrigins) ? match : "none";
		return fetcher ? `invalid-${match}` : match;
	});
}

/** The preview-safe form (see the header comment); "" when it can't be confined. */
export function previewCustomCss(css: string, allowedOrigins: ReadonlySet<string>): string {
	// Escapes go first (preview only — an escaped glyph in `content:` just
	// renders without it): an escaped `url`, `@import` or brace would otherwise
	// slip past the checks below.
	const bounded = css.slice(0, MAX_CSS).replace(/\\(?:[0-9a-fA-F]{1,6}\s?|[\s\S])?/g, "");
	const stripped = stripExternalFetches(bounded, allowedOrigins);
	// Checked last, on the text the browser gets: stripping can change what pairs up.
	if (!hasBalancedBraces(stripped)) return "";
	return escapeStyleClose(`@scope (.ld-editor-preview) {\n${stripped}\n}`);
}
