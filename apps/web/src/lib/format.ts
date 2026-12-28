// A letter or number with its accents and vowel signs. Thai and Lao vowels written before their consonant are not a first letter.
const LETTER = /(?![\u0E40-\u0E44\u0EC0-\u0EC4])[\p{L}\p{N}]\p{M}*/u;
// Marks that only join or restyle: the joining sign (virama) of each script, emoji selectors, the keycap.
const JOINERS =
	/[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D3B\u0D3C\u0D4D\u0DCA\u0E3A\u0EBA\u0F84\u1039\u103A\u1714\u1715\u1734\u17D2\u1A60\u1B44\u1BAA\u1BAB\u1BF2\u1BF3\u2D7F\uA806\uA82C\uA8C4\uA953\uA9C0\uAAF6\uABED\u{10A3F}\u{11046}\u{11070}\u{1107F}\u{110B9}\u{11133}\u{11134}\u{111C0}\u{11235}\u{112EA}\u{1134D}\u{113CE}-\u{113D0}\u{11442}\u{114C2}\u{115BF}\u{1163F}\u{116B6}\u{1172B}\u{11839}\u{1193D}\u{1193E}\u{119E0}\u{11A34}\u{11A47}\u{11A99}\u{11C3F}\u{11D44}\u{11D45}\u{11D97}\u{11F41}\u{11F42}\u{1612F}]|\uFE0E|\uFE0F|\u20E3/gu;
// Neighbouring letters of one of these scripts join up and read as a word, so one is enough.
const JOINED = [
	/\p{Script=Arabic}/u,
	/\p{Script=Syriac}/u,
	/\p{Script=Mongolian}/u,
	/\p{Script=Nko}/u,
];
// Vowel signs that take room of their own beside the letter, so that two letters often do not fit the circle.
// Devanagari, Gujarati and Gurmukhi letters are narrow enough to show both.
const WIDE = /(?![\p{Script=Devanagari}\p{Script=Gujarati}\p{Script=Gurmukhi}])\p{Mc}/u;
// The first symbol of a name with no letters: a flag, or an emoji with its skin tone and joined parts.
const SYMBOL =
	/^(?:\p{RI}{2}|\P{M}[\p{M}\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\P{M}[\p{M}\p{Emoji_Modifier}]*)*)/u;

function capital(letter: string): string {
	const upper = letter.toUpperCase();
	// Not every capital is usable: "ß" becomes two letters, and few fonts have Georgian capitals.
	return [...upper].length !== [...letter].length || /\p{Script=Georgian}/u.test(letter)
		? letter
		: upper;
}

/** First letter of the first and last word. "" when the name has no letter or number. */
export function letterInitials(name?: string | null): string {
	const letters = (name ?? "")
		.normalize("NFC")
		.split(/\s+/)
		.flatMap((word) => word.match(LETTER)?.[0].replace(JOINERS, "") ?? []);
	const first = letters[0];
	if (!first) return "";
	const last = letters.length > 1 ? letters[letters.length - 1] : undefined;
	const alone =
		!last ||
		WIDE.test(first + last) ||
		JOINED.some((script) => script.test(first) && script.test(last));
	return capital(first) + (alone ? "" : capital(last));
}

/** letterInitials, else the name's first whole symbol (an emoji), else "?". */
export function initials(name?: string | null): string {
	return letterInitials(name) || (name ?? "").trim().match(SYMBOL)?.[0] || "?";
}

export function relativeTime(date: string | Date): string {
	const d = typeof date === "string" ? new Date(date) : date;
	const now = Date.now();
	const diff = now - d.getTime();
	const minutes = Math.floor(diff / 60000);
	if (minutes < 1) return "Just now";
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	const days = Math.floor(hours / 24);
	if (days < 7) return `${days}d ago`;
	return d.toLocaleDateString();
}

export function replaceTemplateVars(text: string, name?: string): string {
	return text
		.replace(/\{\{year\}\}/g, new Date().getFullYear().toString())
		.replace(/\{\{copyright\}\}/g, "\u00A9")
		.replace(/\{\{name\}\}/g, () => name ?? "");
}

/** ISO/Date -> value for a `datetime-local` input, in the browser's local zone. */
export function isoToLocal(value: string | Date | null | undefined): string {
	if (!value) return "";
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return "";
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** `datetime-local` value (local zone) -> UTC ISO string, or "" when empty/invalid. */
export function localToIso(local: string): string {
	if (!local) return "";
	const d = new Date(local);
	return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}
