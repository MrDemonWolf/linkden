// Real tag syntax only: `<` + optional `/` + a letter-led tag name, then either
// `>` or whitespace / `/` before the attributes. Plain-text uses of angle
// brackets (`<jane@corp.com>`, `x < 5 and y > 3`, `<3`) do not match.
const TAG_RE = /<\/?[a-z][a-z0-9-]*(?:[\s/][^>]*)?>/gi;

// Control characters except tab and line breaks. Nobody can see them, and the nightly copy
// counts a text that holds one six times.
const CONTROL_RE = /[^\P{Cc}\t\n\r]/gu;

/**
 * Remove HTML tags from plain-text input as a defence-in-depth layer. Every sink
 * (React, React Email) already escapes output, so this only strips real markup
 * and rewrites nothing you can see: control characters become spaces, entities
 * are NOT decoded first (`&lt;3` stays as typed) and angle brackets that are not
 * tag syntax survive untouched.
 * Repeats until stable so a split tag (`<scr<b>ipt>`) cannot reassemble.
 */
export function stripHtml(str: string): string {
	let out = str.replace(CONTROL_RE, " ");
	let prev: string;
	do {
		prev = out;
		// Every tag ends in `>`, so text after the last one is not searched. Without this each
		// unclosed `<a ` scans to the end of the text again, in every round of the loop.
		const end = out.lastIndexOf(">") + 1;
		out = out.slice(0, end).replace(TAG_RE, "") + out.slice(end);
	} while (out !== prev);
	return out;
}
