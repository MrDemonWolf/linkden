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
			kept += segment.replace(/[^ -~]/g, "");
			continue;
		}
		const [base = "", ...marks] = segment;
		const able = faces.filter((face) => hasGlyph(face, base));
		if (able.length === 0) continue;
		kept += able.every((face) => marks.every((mark) => hasGlyph(face, mark))) ? segment : base;
	}
	return kept.replace(/ +/g, " ").trim();
}

/**
 * A name is also drawn as capital initials, so a letter goes too when its capital is
 * missing (the micro sign, whose capital is Greek).
 */
export function supportedName(name: string, faces?: readonly ReadonlySet<number>[]): string {
	const letters = [...name.normalize("NFC")].filter(
		(letter) => /\s/.test(letter) || supportedText(letter.toUpperCase(), faces),
	);
	return supportedText(letters.join(""), faces);
}
