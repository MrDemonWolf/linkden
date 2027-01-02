/**
 * The share-image renderer downloads any glyph its fonts lack: emoji from a public
 * CDN and other scripts from Google Fonts, with the owner's text in the request. It
 * has no option to turn that off, so unsupported text is removed before it gets there.
 */

/** Every character a static TrueType file can draw, from its format 4 `cmap` table. */
export function fontCoverage(data: ArrayBuffer): ReadonlySet<number> {
	const view = new DataView(data);
	const covered = new Set<number>();
	const tables = view.getUint16(4);
	for (let table = 0; table < tables; table++) {
		const record = 12 + table * 16;
		if (view.getUint32(record) !== 0x636d6170) continue; // "cmap"
		const cmap = view.getUint32(record + 8);
		for (let i = 0; i < view.getUint16(cmap + 2); i++) {
			const subtable = cmap + view.getUint32(cmap + 8 + i * 8);
			if (view.getUint16(subtable) !== 4) continue;
			const size = view.getUint16(subtable + 6); // Two bytes per segment.
			const ends = subtable + 14;
			const starts = ends + size + 2;
			const deltas = starts + size;
			const offsets = deltas + size;
			for (let at = 0; at < size; at += 2) {
				const delta = view.getUint16(deltas + at);
				const offset = view.getUint16(offsets + at);
				const start = view.getUint16(starts + at);
				const end = Math.min(view.getUint16(ends + at), 0xfffe); // 0xffff only ends the table.
				for (let code = start; code <= end; code++) {
					const glyph = offset
						? view.getUint16(offsets + at + offset + (code - start) * 2)
						: (code + delta) & 0xffff;
					if (glyph) covered.add(code);
				}
			}
		}
	}
	return covered;
}

/**
 * One set per font family, holding only what every weight of it can draw. The renderer
 * uses a single weight of each family for a piece of text, so a letter that only the
 * regular Geist face has (the Greek omega) is still missing from a bold name.
 */
export function familyCoverage(
	fonts: readonly { name: string; data: ArrayBuffer }[],
): ReadonlySet<number>[] {
	const families = new Map<string, ReadonlySet<number>>();
	for (const { name, data } of fonts) {
		const face = fontCoverage(data);
		const others = families.get(name);
		families.set(name, others ? new Set([...others].filter((code) => face.has(code))) : face);
	}
	return [...families.values()];
}

/** What is left hanging at the start when the words before it could not be drawn. */
// shortcut: a sign typed right against the next word ("🐺&Wolf") stays, it may be ".NET" or "-5".
const LEFT_OVER = /^[\s.,;:!?·•|/&+…)\-–—]+(?=\s|$)\s*/;

/** Stands where a character was left out, until the signs around it are tidied. A private-use character. */
const GAP = "\uE000";

/**
 * Brackets and quotes that lost all they held, with the signs between it. A straight quote
 * counts only where one can open: in `"hi"🐺"yo"` the emoji stands between two quotes.
 */
const EMPTY_PAIR =
	/[([{“‘«][\s.,;!?/|•·&+–—-]*\uE000[\s\uE000.,;!?/|•·&+–—-]*[)\]}”’»]|(?<![^\s\uE000([{])"\uE000(?:[\s\uE000,;/|•·&+–—-]*\uE000)?"/g;

/** Takes the gaps out of `text`, with the separators and brackets that held nothing else. */
const closeGaps = (text: string) =>
	text
		.replace(EMPTY_PAIR, GAP)
		// Again for a pair inside a pair.
		.replace(EMPTY_PAIR, GAP)
		// A part of a list typed without spaces ("English/日本語"), with one separator.
		.replace(/[/|•·]\uE000+(?=[.!?]*(?:[\s/|•·,;)\]}”’»]|$))/g, "")
		.replace(/(^|[\s([{“‘«])\uE000+[/|•·](?=\S)/g, "$1")
		// A whole part between separators, with the separator before it.
		.replace(
			/(^|[,;]|\s[/|•·&+–—-](?=\s))\s?\uE000[\s\uE000]*(?=[,;)\]}”’»]|\s[/|•·&+–—-]\s|[.!?]+\s|[.!?]*$)/g,
			"",
		)
		// A whole sentence, with its own end mark.
		.replace(/(?<=[.!?])(?:\s\uE000(?:[\s\uE000]*\uE000)?[.!?]+)+(?=\s|$)/g, "")
		// The first part inside a bracket, with the separator after it.
		.replace(/(?<=[([{“‘«])\uE000[\s\uE000]*(?:[,;/|•·&+–—-]\s+)?/g, "")
		// The space before punctuation that lost its word.
		.replace(/\s?\uE000(?:[\s\uE000]*\uE000)?(?=[)\]}”’»,.;!?]+(?:\s|$))/g, "")
		.replace(/\uE000/g, "")
		.replace(/ +/g, " ")
		.trim();

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * `text` without the characters `faces` (from `familyCoverage`) cannot draw. The renderer needs one face to
 * hold a whole grapheme and takes the first that has its base letter, so an accent
 * stays only when every such face has it too. Without faces (the bundled fallback
 * font is in use) only printable ASCII is certain to be there.
 */
export function supportedText(text: string, faces?: readonly ReadonlySet<number>[]): string {
	const hasGlyph = (face: ReadonlySet<number>, character: string) =>
		face.has(character.codePointAt(0) ?? 0);
	let kept = "";
	for (const { segment } of graphemes.segment(text.normalize("NFC").replace(/\s+/g, " "))) {
		if (!faces) {
			kept += segment.replace(/[^ -~]/g, "") || GAP;
			continue;
		}
		const [base = "", ...marks] = segment;
		const able = faces.filter((face) => hasGlyph(face, base));
		if (able.length === 0) {
			kept += GAP;
			continue;
		}
		kept += able.every((face) => marks.every((mark) => hasGlyph(face, mark))) ? segment : base;
	}
	const line = closeGaps(kept);
	// Only when the start was dropped: punctuation the owner typed first stays.
	return text.normalize("NFC").trimStart().startsWith(line.slice(0, 1))
		? line
		: line.replace(LEFT_OVER, "");
}

const letterCount = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;

/**
 * A name is also drawn as capital initials, so a letter goes too when its capital is
 * missing (the micro sign, whose capital is Greek). A word that loses a letter goes
 * whole, and so do signs and numbers left without any word: a scrap of a name is worse
 * than none.
 */
export function supportedName(name: string, faces?: readonly ReadonlySet<number>[]): string {
	const words = name
		.normalize("NFC")
		.split(/\s+/)
		.map((word) => {
			// Marked, not taken out, so the brackets around a lost letter can go with it.
			const marked = [...word]
				.map((letter) => (supportedText(letter.toUpperCase(), faces) ? letter : GAP))
				.join("");
			const drawn = supportedText(marked, faces);
			if (drawn && letterCount(drawn) === letterCount(word)) return marked;
			// A bracket stays for now: its other half may be on a later word.
			return word.replace(/[^()[\]{}“”«»]/gu, GAP);
		});
	// Once more as a whole: an accent that starts a word joins the space before it, and
	// a separator beside a word that went goes too.
	const kept = supportedText(words.join(" "), faces);
	return letterCount(name) > 0 && letterCount(kept) === 0 ? "" : kept;
}

/**
 * Whether the cards leave out part of `name`. The editor has no font files, so this goes by script.
 * shortcut: a rare Latin letter the fonts lack is not noticed, read the coverage if that matters.
 */
export const hasUndrawnLetters = (name: string): boolean =>
	/[^\P{L}\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Common}]/u.test(name);
