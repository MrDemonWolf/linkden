// Import from the granular subpath to avoid pulling every UI component into
// the server module graph at build time (which triggers `createContext` errors
// during Next.js prerender).
export { cn } from "@linkden/ui/utils";

export function getAdminThemeColors(resolvedTheme: string | undefined) {
	// Matches the admin --card and --foreground tokens in index.css.
	const bg = resolvedTheme === "dark" ? "#161A23" : "#ffffff";
	const fg = resolvedTheme === "dark" ? "#E9EEF5" : "#0A1633";
	return { bg, fg };
}
