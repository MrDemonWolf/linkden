/** A BCP-47-shaped tag (e.g. "en", "de", "pt-BR"); anything else is ignored. */
const LANG_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/;

const RTL_LANGUAGES = new Set(["ar", "ckb", "dv", "fa", "he", "ps", "sd", "ug", "ur", "yi"]);

/** The page's `lang`, or undefined when the setting is empty or not a usable tag. */
export function pageLanguage(tag: string | null | undefined): string | undefined {
	return tag && LANG_TAG.test(tag) ? tag : undefined;
}

/**
 * For a whole English sentence of LinkDen's own. Put it on an element inside
 * the line: the line keeps the page's side, and the full stop its place.
 */
export const english = { lang: "en", dir: "ltr" } as const;

/** The owner's words as they are, or "" for none: only spaces, or an older true or false. */
export function ownWords(words: unknown): string {
	const text = typeof words === "number" ? String(words) : words;
	return typeof text === "string" && text.trim() ? text : "";
}

/**
 * Props of an element that holds the owner's words, in whichever direction they
 * run, or LinkDen's English ones when there are none.
 */
export function ownerWords(words: unknown, fallback: string) {
	const own = ownWords(words);
	return own ? { dir: "auto" as const, children: own } : { ...english, children: fallback };
}

/** The page's `dir`, from its language: a script in the tag wins over the language. */
export function pageDirection(tag: string | null | undefined): "ltr" | "rtl" {
	const [language, ...rest] = (pageLanguage(tag) ?? "").toLowerCase().split("-");
	if (rest.includes("latn")) return "ltr";
	if (rest.includes("arab") || rest.includes("hebr")) return "rtl";
	return RTL_LANGUAGES.has(language ?? "") ? "rtl" : "ltr";
}
