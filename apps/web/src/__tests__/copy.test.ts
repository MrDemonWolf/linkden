// @vitest-environment node

import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Keeps old wording out of what the owner and visitors read. It parses the source, so comments,
 * imports and log lines do not count. The words to use instead are in DESIGN.md.
 */
const ROOT = resolve(__dirname, "../../../..");
/** The app, and the packages whose messages it shows or mails. */
const FOLDERS = [
	"apps/web/src",
	"apps/public",
	"apps/server/src",
	"packages/api/src",
	"packages/auth/src",
	"packages/db/src",
	"packages/email/src",
	"packages/ui/src",
	"packages/validators/src",
];

const OLD_WORDS: { word: string; pattern: RegExp; instead: string }[] = [
	{ word: "Failed to", pattern: /\bfailed to\b/i, instead: "Couldn't … Try again." },
	{ word: "please", pattern: /\bplease\b/i, instead: "say what to do, without it" },
	{ word: "2FA", pattern: /\b2FA\b/i, instead: "two-factor sign-in" },
	{ word: "TOTP", pattern: /\bTOTP\b/i, instead: "two-factor sign-in" },
	{ word: "magic link", pattern: /\bmagic links?\b/i, instead: "sign-in link" },
	{ word: "admin panel", pattern: /\badmin panel\b/i, instead: "editor" },
	{ word: "Profile page", pattern: /\bprofile page\b/i, instead: "Page, or your page" },
	{
		word: " — ",
		pattern: /(?:^|\s)(?:—|&mdash;|&#8212;)\s|\s—$/,
		instead: "two sentences, or a colon",
	},
	{ word: "Retry", pattern: /\bretry\b/i, instead: "Try again" },
];

type Fault = { file: string; line: number; word: string; text: string };

/** One that nothing needs fails too, so the list holds only what is in the code. */
const EXCEPTIONS: { file: string; text: RegExp; reason: string }[] = [
	{
		file: "apps/web/src/app/admin/login/reset-command.tsx",
		text: /^--disable-2fa$/,
		reason: "Part of a command to copy. The script has this name for it.",
	},
	{
		file: "apps/web/src/components/admin/image-crop-dialog.tsx",
		text: /^Failed to load image$/,
		reason: "Thrown inside the dialog, which shows its own sentence.",
	},
	{
		file: "apps/web/src/components/public/captcha-widget.tsx",
		text: /^CAPTCHA script failed to load$/,
		reason: "Thrown inside the widget, which shows its own sentence.",
	},
	{
		file: "packages/api/src/routers/public.ts",
		text: /^Failed to (?:save the submission|send notification email)$/,
		reason: "Server log only. The API answers every such failure with one general message.",
	},
	{
		file: "packages/auth/src/dev-login.ts",
		text: /^dev-login: failed to /,
		reason: "Local development only, in the server log.",
	},
	{
		file: "packages/db/src/live-links.ts",
		text: /^2fa-%$/,
		reason: "The start of a stored identifier in a database query. Nobody reads it.",
	},
	{
		file: "packages/email/src/service.ts",
		text: /^Failed to send email/,
		reason: "Server log only, with the mail service's own answer.",
	},
	{
		file: "packages/validators/src/wallet.ts",
		text: /^… — contact card$/,
		reason: "A Wallet pass default. Passes people already saved carry it.",
	},
];

/** Consent sentences are the owner's decision. This test must never be the reason to change one. */
const PROTECTED = [
	"I agree to the processing of my personal data to respond to my inquiry.",
	"Embedded videos and music may use third-party cookies. Choose whether to load embedded media. LinkDen does not track profile views or button clicks.",
	"— Required for authentication and core features",
	"— Loads videos and music from third parties (YouTube, Spotify…)",
];

/** The ending of the name decides: in a .ts file `<T>(` is a type, in a .tsx file it is markup. */
const parse = (file: string, text: string) =>
	ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
const lineOf = (source: ts.SourceFile, node: ts.Node) =>
	source.getLineAndCharacterOfPosition(node.getStart()).line + 1;

/** A label, or a value written between two tags, is read even when it is one lower-case word. */
const isLabel = (node: ts.Node) => {
	let value = node;
	let owner = node.parent;
	// Up through the braces and a choice between two texts, never out of a condition.
	while (
		ts.isJsxExpression(owner) ||
		ts.isParenthesizedExpression(owner) ||
		(ts.isConditionalExpression(owner) && owner.condition !== value) ||
		(ts.isBinaryExpression(owner) && /^(?:&&|\|\||\?\?)$/.test(owner.operatorToken.getText()))
	) {
		value = owner;
		owner = owner.parent;
	}
	if (ts.isJsxExpression(value) && (ts.isJsxElement(owner) || ts.isJsxFragment(owner))) return true;
	return (
		ts.isJsxAttribute(owner) &&
		/^(?:aria-label|alt|title|label|placeholder)$/.test(owner.name.getText())
	);
};

const isPlus = (node: ts.Node): node is ts.BinaryExpression =>
	ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;

/** The fixed text of `"a " + b + "c"`, with … for a value. */
const joined = (node: ts.Node): string => {
	if (isPlus(node)) return joined(node.left) + joined(node.right);
	if (ts.isParenthesizedExpression(node)) return joined(node.expression);
	return ts.isStringLiteralLike(node) ? node.text : "…";
};

/** Help lines (`hint` and `description`) with no full stop, or another mark, at their end. */
function openHelpLines(file: string, text: string): string[] {
	const source = parse(file, text);
	const open: string[] = [];
	const check = (node: ts.Node | undefined) => {
		if (!node) return;
		if (ts.isJsxExpression(node) || ts.isParenthesizedExpression(node)) check(node.expression);
		if (ts.isConditionalExpression(node)) {
			check(node.whenTrue);
			check(node.whenFalse);
		}
		if (ts.isCallExpression(node)) for (const item of node.arguments) check(item);
		// Not a comparison: `mode === "dark"` holds a value, not words.
		if (ts.isBinaryExpression(node) && /^(?:&&|\|\||\?\?|\+)$/.test(node.operatorToken.getText()))
			check(node.right);
		// A template that ends with a value has no fixed end.
		const words = ts.isStringLiteralLike(node)
			? node.text
			: ts.isTemplateExpression(node)
				? node.templateSpans.at(-1)?.literal.text
				: "";
		// The one line that ends with an example.
		if (!words?.trim() || words.endsWith("Rowan <hi@example.com>")) return;
		if (!/[.?!:…]$/.test(words.trim())) open.push(`${file}:${lineOf(source, node)} ${words}`);
	};
	const visit = (node: ts.Node) => {
		if (ts.isJsxAttribute(node) && /^(?:hint|description)$/.test(node.name.getText()))
			check(node.initializer);
		ts.forEachChild(node, visit);
	};
	visit(source);
	return open;
}

function scan(file: string, text: string): Fault[] {
	const source = parse(file, text);
	const faults: Fault[] = [];

	const check = (node: ts.Node, value: string) => {
		const words = value.replace(/\s+/g, " ");
		if (PROTECTED.includes(words.trim())) return;
		// A lone lower-case or hyphenated word is a value, such as a state or a header name. So is a path.
		if (
			!ts.isJsxText(node) &&
			!isLabel(node) &&
			/^(?:[a-z][\w-]*|\w+(?:-\w+)+|(?:\/[\w-]+)+)$/.test(words)
		)
			return;
		for (const { word, pattern } of OLD_WORDS) {
			if (pattern.test(words)) {
				faults.push({ file, line: lineOf(source, node), word, text: words.trim() });
			}
		}
	};

	const visit = (node: ts.Node) => {
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return;
		// Log lines are for whoever runs the server.
		if (ts.isCallExpression(node) && /^console\./.test(node.expression.getText())) return;
		if (isPlus(node) && !isPlus(node.parent)) check(node, joined(node));
		if (ts.isJsxText(node)) check(node, node.text);
		else if (ts.isStringLiteralLike(node)) check(node, node.text);
		else if (ts.isTemplateExpression(node)) {
			// Joined, so a dash between two values is seen: `${title} — ${site}`.
			check(
				node,
				[node.head, ...node.templateSpans.map((s) => s.literal)].map((s) => s.text).join("…"),
			);
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return faults;
}

const FILES = FOLDERS.flatMap((folder) =>
	readdirSync(resolve(ROOT, folder), { recursive: true, encoding: "utf8" })
		.filter(
			(path) =>
				/\.tsx?$/.test(path) && !/node_modules|\.test\.tsx?$|__tests__|\.generated\.ts$/.test(path),
		)
		.map((path) => resolve(ROOT, folder, path)),
).map((path) => ({
	file: relative(ROOT, path).split(sep).join("/"),
	text: readFileSync(path, "utf8"),
}));

describe("words the owner and visitors read", () => {
	const faults = FILES.flatMap(({ file, text }) => scan(file, text));

	it("has no old wording", () => {
		const open = faults.filter(
			(fault) => !EXCEPTIONS.some((item) => item.file === fault.file && item.text.test(fault.text)),
		);
		expect(
			open.map(
				({ file, line, word, text }) =>
					`${file}:${line} "${word}" in: ${text}. Instead: ${OLD_WORDS.find((item) => item.word === word)?.instead}`,
			),
		).toEqual([]);
	});

	it("keeps no exception that nothing needs", () => {
		const unused = EXCEPTIONS.filter(
			(item) => !faults.some(({ file, text }) => item.file === file && item.text.test(text)),
		);
		expect(unused.map(({ file, text }) => `${file} ${text}`)).toEqual([]);
	});

	it("help lines end with a full stop", () => {
		const editor = FILES.filter(({ file }) =>
			/^apps\/web\/src\/(?:components|app)\/admin\//.test(file),
		);
		expect(editor.flatMap(({ file, text }) => openHelpLines(file, text))).toEqual([]);
	});

	it("still finds every consent sentence word for word", () => {
		const all = FILES.filter(({ file }) => file.startsWith("apps/web/src/components/public/"))
			.map(({ text }) => text.replace(/\s+/g, " "))
			.join(" ");
		for (const sentence of PROTECTED) expect(all).toContain(sentence);
	});

	it("the screenshot script presses the code step's button by its name", () => {
		const step = FILES.find(({ file }) => file.endsWith("/admin/login/code-view.tsx"));
		const name = step?.text.match(/type="submit"[^>]*>\s*([^<]+?)\s*<\/Button>/)?.[1];
		const script = readFileSync(
			resolve(ROOT, "scripts/design-screenshots/groups/stateful.ts"),
			"utf8",
		);
		const press = script.match(/await freshTotp\(secret\)\);\s*await page\.getByRole\(.+/g)?.at(-1);
		expect(name).toBeTruthy();
		expect(press).toContain(`{ name: "${name}", exact: true }).click()`);
	});
});

describe("the check finds what it should", () => {
	const wordsIn = (code: string) => scan("sample.tsx", code).map(({ word }) => word);

	it.each([
		['toast.error("Failed to save");', "Failed to"],
		["const a = <p>Please try again.</p>;", "please"],
		['const a = <Field label="2FA code" />;', "2FA"],
		['const a = { title: "TOTP" };', "TOTP"],
		["const a = <p>Send a\n\t\tmagic link</p>;", "magic link"],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: source text for the scan
		["const a = `Back to the ${name} admin panel`;", "admin panel"],
		['const a = "Profile Page";', "Profile page"],
		// biome-ignore lint/suspicious/noTemplateCurlyInString: source text for the scan
		["const a = `${title} — ${site}`;", " — "],
		["const a = <p><b>Images</b> &mdash; five</p>;", " — "],
		["const a = <button>Retry</button>;", "Retry"],
		['const a = busy ? "Trying" : "Retry";', "Retry"],
		['toast.error("Failed " + "to save");', "Failed to"],
		['const a = <b aria-label="retry" />;', "Retry"],
		['const a = <b aria-label={"retry"} />;', "Retry"],
		['const a = <b title={"please"} />;', "please"],
		['const a = <b placeholder={"retry"} />;', "Retry"],
		['const a = <b aria-label={busy ? "wait" : "retry"} />;', "Retry"],
		['const a = <p>{"please"}</p>;', "please"],
		['const a = <button>{ready && "retry"}</button>;', "Retry"],
		['const a = <>{ok ? "wait" : "please"}</>;', "please"],
	])("%s", (code, word) => {
		expect(wordsIn(code)).toEqual([word]);
	});

	it.each([
		"// Failed to load, please retry",
		'import { totp } from "./2FA";',
		'console.error("Failed to load");',
		'headers.set("Retry-After", wait);',
		'const next = "retry";',
		'const a = <b aria-label={state === "retry" ? "Wait" : "Go"} />;',
		'const a = <p>{state === "retry" ? "Wait" : <Row kind="retry" />}</p>;',
		'const a = <p>{hintFor("retry")}</p>;',
		'const a = ["/two-factor/verify-totp"];',
		'const empty = <td>{value ?? "—"}</td>;',
		`const a = <p>${PROTECTED[2]}</p>;`,
	])("lets %s through", (code) => {
		expect(wordsIn(code)).toEqual([]);
	});

	it("finds a help line without its full stop", () => {
		const lines = (value: string) => openHelpLines("sample.tsx", `const a = <F hint=${value} />;`);
		expect(lines('"Shown under your name"')).toHaveLength(1);
		// biome-ignore lint/suspicious/noTemplateCurlyInString: source text for the scan
		expect(lines('{on ? "Shown." : `Hidden for ${days} days`}')).toHaveLength(1);
		// biome-ignore lint/suspicious/noTemplateCurlyInString: source text for the scan
		expect(lines('{on ? "Shown." : `Hidden for ${days}`}')).toEqual([]);
		expect(lines('{hintFor(on, "Shown under your name")}')).toHaveLength(1);
		expect(lines('{hintFor(on, off ? "Hidden." : "Shown under your name")}')).toHaveLength(1);
		expect(lines('{saved && "Shown under your name"}')).toHaveLength(1);
		expect(lines('{hintFor(mode === "dark mode", "Shown.")}')).toEqual([]);
	});

	it("reads a .ts file as TypeScript, where <T> is not markup", () => {
		expect(scan("sample.ts", "const f = <T>(v: T) => v;\n// a \u2014 b")).toEqual([]);
		expect(scan("sample.ts", 'const f = <T>(v: T) => v;\nconst a = "Retry now";')).toHaveLength(1);
	});

	it("names the line", () => {
		expect(scan("sample.tsx", '\n\nconst a = "Retry";')[0]?.line).toBe(3);
	});
});
