// @vitest-environment node

import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Holds the editor and the shared kit to the design tokens. It parses the source, so comments never
 * count and each fault is named by file and line. The rules are in DESIGN.md. It reads whole class
 * names. One put together from pieces, and a color name in `style`, are not seen.
 */
const ROOT = resolve(__dirname, "../../../..");
const FOLDERS = [
	"apps/web/src/app/admin",
	"apps/web/src/components/admin",
	"apps/web/src/components/ui",
	"packages/ui/src/components",
];

type Rule =
	| "opacity-tint"
	| "raw-color"
	| "palette-color"
	| "state-fill"
	| "hover-muted"
	| "text-primary"
	| "transition-all"
	| "backdrop-blur"
	| "outline-removed"
	| "focus-ring-shadow"
	| "text-size"
	| "radius-px"
	| "unnamed-icon-button"
	| "color-only-link";

type Fault = { rule: Rule; file: string; line: number; found: string };

/**
 * Every exception names one file, what it allows there and the reason. One that nothing needs
 * fails too, so the list holds only what is in the code.
 */
const EXCEPTIONS: { file: string; rules: Rule[]; found?: RegExp; reason: string }[] = [
	{
		file: "apps/web/src/components/admin/auth-form.tsx",
		rules: ["outline-removed"],
		found: /^outline-none$/,
		reason: "The span inside the title draws the outline, round the words only.",
	},
	{
		file: "apps/web/src/components/admin/wallet-pass-preview.tsx",
		rules: ["raw-color", "opacity-tint", "palette-color", "text-size", "radius-px"],
		reason: "A picture of an Apple Wallet pass at a fixed size, in the pass's own colors.",
	},
	{
		file: "apps/web/src/components/admin/wallet-pass-preview.tsx",
		rules: ["outline-removed"],
		found: /^outline-transparent$/,
		reason: "Marks a zone in the picture. Nothing in the picture takes focus.",
	},
	{
		file: "apps/web/src/components/admin/wallet/color-palette-panel.tsx",
		rules: ["raw-color"],
		reason: "The pass colors the owner picks from. They are values that get saved.",
	},
	{
		file: "apps/web/src/components/admin/color-field.tsx",
		rules: ["raw-color"],
		found: /^#(?:000000|FFFFFF)$/,
		reason: "Black and white, measured for the contrast line and used to start the picker.",
	},
	{
		file: "apps/web/src/components/admin/appearance/colors-section.tsx",
		rules: ["raw-color"],
		found: /^#000000$/,
		reason: "Compared with the color the page will use, to say its name. Never drawn.",
	},
	{
		file: "apps/web/src/components/admin/appearance/custom-css-section.tsx",
		rules: ["raw-color"],
		reason: "The code editor's syntax colors.",
	},
	{
		file: "apps/web/src/components/admin/appearance/custom-css-section.tsx",
		rules: ["text-size"],
		found: /"1[24]px"/,
		reason: "The code editor takes sizes from JavaScript; these are the ui and caption sizes.",
	},
	{
		file: "apps/web/src/components/admin/appearance/custom-css-section.tsx",
		rules: ["outline-removed"],
		found: /^outline: "none"$/,
		reason: "The box around the code editor draws the outline; a case below holds that.",
	},
	{
		file: "apps/web/src/components/admin/admin-shell.tsx",
		rules: ["text-size"],
		found: /avatar-fallback.*text-\[12px\]$/,
		reason: "Initials in a picture fixed at 32px. A size that grows would leave the circle.",
	},
	{
		file: "apps/web/src/components/admin/admin-theme-color.tsx",
		rules: ["raw-color"],
		reason: "The browser's own bar takes its color from a meta tag, which cannot read a token.",
	},
	{
		file: "apps/web/src/app/admin/manifest.webmanifest/route.ts",
		rules: ["raw-color"],
		reason: "The install manifest is JSON and cannot read a token.",
	},
	{
		file: "apps/web/src/components/admin/image-crop-dialog.tsx",
		rules: ["raw-color"],
		found: /^#ffffff$/,
		reason: "White painted under the saved JPEG, which has no transparency.",
	},
	{
		file: "apps/web/src/components/admin/share-popover.tsx",
		rules: ["palette-color"],
		found: /^bg-white$/,
		reason: "A QR code needs a white edge in dark mode too, or phones cannot read it.",
	},
	{
		file: "apps/web/src/components/admin/sub-tabs.tsx",
		rules: ["raw-color"],
		found: /^#000$/,
		reason: "Opaque in a mask. The color is never seen.",
	},
	{
		file: "apps/web/src/components/admin/social/network-row.tsx",
		rules: ["raw-color"],
		found: /^#1A315A$/,
		reason: "The dark popover fill, for a contrast sum done in JavaScript.",
	},
	{
		file: "apps/web/src/components/ui/input-group.tsx",
		rules: ["outline-removed"],
		reason: "The group draws the focus outline for the field inside it.",
	},
	{
		file: "packages/ui/src/components/checkbox.tsx",
		rules: ["radius-px"],
		found: /^rounded-\[4px\]$/,
		reason: "The one corner outside the scale: 6px would round an 18px box too far.",
	},
];

const allows = (item: (typeof EXCEPTIONS)[number], fault: Fault) =>
	item.file === fault.file &&
	item.rules.includes(fault.rule) &&
	(item.found?.test(fault.found) ?? true);

// --- Rules for one class -----------------------------------------------------------------------

const COLOR_UTILITY =
	"(?:bg|text|border(?:-[xytrbles])?|outline|(?:inset-)?ring(?:-offset)?|fill|stroke|from|via|to|decoration|(?:inset-|drop-|text-)?shadow|divide|accent|caret|placeholder)";
const PALETTE =
	"(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe)-\\d{2,3})";
const COLOR_VALUE = /#[0-9a-f]{3,8}\b|(?<![a-z])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i;
const SIZES_ALLOWED = [
	"text-[length:var(--field-font-size)]",
	"text-[length:var(--control-font-size)]",
];

/** `dark:hover:bg-card!` becomes its variants and `bg-card`. Colons inside brackets stay. */
function splitClass(token: string) {
	let depth = 0;
	let start = 0;
	const variants: string[] = [];
	for (const [index, letter] of [...token].entries()) {
		if ("[(".includes(letter)) depth += 1;
		else if ("])".includes(letter)) depth -= 1;
		else if (letter === ":" && depth === 0) {
			variants.push(token.slice(start, index));
			start = index + 1;
		}
	}
	return { base: token.slice(start).replace(/^!|!$/g, ""), variants };
}

function classFaults(token: string): Rule[] {
	const { base, variants } = splitClass(token);
	const faults: Rule[] = [];
	const is = (rule: Rule, bad: boolean) => bad && faults.push(rule);
	is(
		"opacity-tint",
		new RegExp(`^${COLOR_UTILITY}-(?:[a-z][\\w-]*|\\(.+\\)|\\[.+\\])/(?:\\d|\\[|\\()`).test(base) &&
			!/^text-(?:title|title-sm|heading|ui|helper|caption|xs|sm|base|lg|\d?xl)\//.test(base),
	);
	is("raw-color", /[[(]/.test(base) && COLOR_VALUE.test(base));
	is("palette-color", new RegExp(`^${COLOR_UTILITY}-${PALETTE}(?:/|$)`).test(base));
	is("state-fill", base.startsWith("bg-state-"));
	is("hover-muted", base === "bg-muted" && variants.some((name) => /hover/.test(name)));
	is("text-primary", base === "text-primary");
	is(
		"transition-all",
		base === "transition-all" ||
			/^(?:transition-\[|\[transition(?:-property)?:)(?:.*[^a-z-])?all(?![a-z-])/.test(base),
	);
	is("backdrop-blur", base.startsWith("backdrop-blur"));
	is(
		"focus-ring-shadow",
		/^ring(?:-|$)/.test(base) && variants.some((name) => /focus-visible/.test(name)),
	);
	is(
		"text-size",
		/^text-(?:xs|sm|base|lg|xl|\dxl|h1|h2|body|small|micro)(?:\/|$)/.test(base) ||
			/^\[font-size:/.test(base) ||
			(/^text-(?:\[(?:length:|[\d.]|calc|clamp|min|max)|\(length:)/.test(base) &&
				!SIZES_ALLOWED.includes(base)),
	);
	is("radius-px", /^rounded(?:-[a-z]+)*-\[[\d.]+px\]$/.test(base));
	return faults;
}

// --- Reading the source ------------------------------------------------------------------------

const isTest = (path: string) => /\.test\.tsx?$|__tests__/.test(path);

function sourceFiles(folder: string): string[] {
	return readdirSync(folder, { recursive: true, encoding: "utf8" })
		.filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"))
		.map((path) => resolve(folder, path));
}

/** The ending of the name decides: in a .ts file `<T>(` is a type, in a .tsx file it is markup. */
const parse = (file: string, text: string) =>
	ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);

/** The fixed text of a string or one piece of a template; undefined for anything else. */
function fixedText(node: ts.Node): string | undefined {
	return ts.isStringLiteralLike(node) ||
		node.kind === ts.SyntaxKind.TemplateHead ||
		node.kind === ts.SyntaxKind.TemplateMiddle ||
		node.kind === ts.SyntaxKind.TemplateTail
		? (node as ts.LiteralLikeNode).text
		: undefined;
}

function walk(node: ts.Node, visit: (node: ts.Node) => void) {
	visit(node);
	ts.forEachChild(node, (child) => walk(child, visit));
}

function allText(node: ts.Node): string {
	const found: string[] = [];
	walk(node, (child) => {
		const text = fixedText(child);
		if (text !== undefined) found.push(text);
		// `buttonVariants()` and shared class constants are read by name.
		else if (ts.isIdentifier(child)) found.push(CONSTANTS.get(child.text) ?? child.text);
	});
	return found.join(" ");
}

type Element = ts.JsxElement | ts.JsxSelfClosingElement;
const isElement = (node: ts.Node): node is Element =>
	ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
const opening = (node: Element) => (ts.isJsxElement(node) ? node.openingElement : node);
const tagOf = (node: Element) => opening(node).tagName.getText();

function attribute(node: Element, name: string): ts.JsxAttribute | undefined {
	return opening(node).attributes.properties.find(
		(item): item is ts.JsxAttribute => ts.isJsxAttribute(item) && item.name.getText() === name,
	);
}

/** The element in `render={<Button />}`: it and its parent end up as one element on the page. */
function rendered(node: Element): Element | undefined {
	const value = attribute(node, "render")?.initializer;
	const inner = value && ts.isJsxExpression(value) ? value.expression : undefined;
	return inner && isElement(inner) ? inner : undefined;
}

/** A value that plainly says nothing. */
const isBlank = (value: ts.Node) =>
	ts.isStringLiteralLike(value) ? !value.text.trim() : /^(?:undefined|null)$/.test(value.getText());

const isEmptyValue = ({ initializer }: ts.JsxAttribute) => {
	const value =
		initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer;
	return !value || isBlank(value);
};

/** `aria-hidden`, unless it plainly says false. */
const isHidden = (node: Element) => {
	const value = attribute(node, "aria-hidden");
	return !!value && !/^(?:"false"|\{false\})$/.test(value.initializer?.getText() ?? "");
};

/** Whether the element can say something: text, or a value that is not plainly a picture. */
function hasWords(node: ts.Node): boolean {
	if (ts.isJsxText(node)) return node.text.trim() !== "";
	if (ts.isJsxExpression(node)) return !!node.expression && hasWords(node.expression);
	if (ts.isParenthesizedExpression(node)) return hasWords(node.expression);
	if (ts.isConditionalExpression(node)) return hasWords(node.whenTrue) && hasWords(node.whenFalse);
	if (ts.isBinaryExpression(node)) return hasWords(node.right);
	if (ts.isJsxFragment(node)) return node.children.some(hasWords);
	if (isElement(node)) {
		if (isHidden(node)) return false;
		const label =
			attribute(node, "aria-label") ?? attribute(node, "alt") ?? attribute(node, "label");
		if (label && !isEmptyValue(label)) return true;
		return ts.isJsxElement(node) && node.children.some(hasWords);
	}
	if (ts.isStringLiteralLike(node)) return node.text.trim() !== "";
	// `{icon}` is a picture; any other value, such as `{title}`, is words.
	return !/^(?:null|undefined|true|false)$|icon$/i.test(node.getText());
}

/** Whether a spread can bring a name. An object written out in the tag shows that itself. */
function mayName(node: ts.Expression): boolean {
	if (ts.isParenthesizedExpression(node)) return mayName(node.expression);
	if (ts.isConditionalExpression(node)) return mayName(node.whenTrue) || mayName(node.whenFalse);
	if (ts.isBinaryExpression(node))
		// `on && {…}` spreads only the right side; `props ?? {…}` can spread either.
		return (
			mayName(node.right) ||
			(node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken && mayName(node.left))
		);
	if (/^(?:undefined|null|false)$/.test(node.getText())) return false;
	if (!ts.isObjectLiteralExpression(node)) return true;
	return node.properties.some((item) => {
		if (ts.isSpreadAssignment(item)) return mayName(item.expression);
		const name = item.name.getText().replace(/["']/g, "");
		if (!/^(?:aria-label|aria-labelledby|children)$/.test(name)) return false;
		if (!ts.isPropertyAssignment(item)) return true;
		return name === "children" ? hasWords(item.initializer) : !isBlank(item.initializer);
	});
}

const BUTTON = /^(?:button|a|Link|Button)$/;
/** `<DialogClose><X /></DialogClose>`. One with nothing inside is named in its own file. */
const BUTTON_PART = /(?:Trigger|Close|Button|Item)$/;

function isUnnamedButton(node: Element): boolean {
	const inner = rendered(node);
	const both = inner ? [node, inner] : [node];
	const isButton = (item: Element) =>
		BUTTON.test(tagOf(item)) || (ts.isJsxElement(item) && BUTTON_PART.test(tagOf(item)));
	if (!both.some(isButton) || both.some(isHidden)) return false;
	// A part that passes its props on is named where it is used, and that use is checked.
	const passesOn = both.some((item) =>
		opening(item).attributes.properties.some(
			(prop) => ts.isJsxSpreadAttribute(prop) && mayName(prop.expression),
		),
	);
	const children = attribute(node, "children")?.initializer;
	const named = both.some((item) =>
		["aria-label", "aria-labelledby"].some((name) => {
			const label = attribute(item, name);
			return label && !isEmptyValue(label);
		}),
	);
	const words = both.some((item) => ts.isJsxElement(item) && item.children.some(hasWords));
	return !named && !words && !(children && hasWords(children)) && !passesOn;
}

/** Words directly beside a link, so it stands in a sentence. */
function isInSentence(node: Element): boolean {
	const parent = node.parent;
	if (!ts.isJsxElement(parent) && !ts.isJsxFragment(parent)) return false;
	return parent.children.some((child) => ts.isJsxText(child) && /\p{L}/u.test(child.text));
}

const LINK_COLOR = /(?:^|\s)text-(?:accent-foreground|info|primary|ring)(?=\s|$)/;
const BUTTON_LOOK =
	/buttonVariants|\bstate-layer\b|(?:^|\s)(?:border|bg-[\w-]+|(?:min-)?h-(?:control|\d+)\S*|size-\S+)(?=\s|$)/;

function isColorOnlyLink(node: Element): boolean {
	if (!/^(?:a|Link)$/.test(tagOf(node))) return false;
	// `render={<Link />}` takes the look of the part around it.
	if (ts.isJsxExpression(node.parent) && ts.isJsxAttribute(node.parent.parent)) return false;
	const value = attribute(node, "className");
	const classes = value ? allText(value) : "";
	if (/(?:^|\s)underline(?=\s|$)/.test(classes) || BUTTON_LOOK.test(classes)) return false;
	return LINK_COLOR.test(classes) || isInSentence(node);
}

/** The whole class list a piece of text belongs to: its attribute, its `cva()` or its constant. */
function classList(node: ts.Node): ts.Node {
	let owner = node;
	for (let up = node.parent; up; up = up.parent) {
		if (ts.isJsxAttribute(up)) return up;
		if (ts.isCallExpression(up)) owner = up;
		if (ts.isVariableDeclaration(up) || ts.isStatement(up)) break;
	}
	return owner;
}

function scan(file: string, text: string): Fault[] {
	const source = parse(file, text);
	const faults: Fault[] = [];
	const add = (rule: Rule, node: ts.Node, found: string) =>
		faults.push({
			rule,
			file,
			line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
			found: found.replace(/\s+/g, " ").slice(0, 80),
		});

	walk(source, (node) => {
		const words = fixedText(node);
		if (words !== undefined && !ts.isImportDeclaration(node.parent)) {
			for (const token of words.split(/\s+/).filter(Boolean)) {
				for (const rule of classFaults(token)) add(rule, node, token);
				if (
					/^(?:outline-(?:none|hidden|transparent|0|\[(?:(?:length:)?0(?:px)?|(?:color:)?transparent)\])$|\[outline-color:transparent\]$|\[outline(?:-style|-width)?:(?:none|hidden|0(?:px)?)(?![\w.]))/.test(
						splitClass(token).base,
					)
				) {
					const list = classList(node);
					// The page's main takes focus from the skip link. It is a place, not a control.
					const onMain = ts.isJsxAttribute(list) && /^<main\b/.test(list.parent.parent.getText());
					if (!onMain && !/(?:^|\s)focus-ring(?:-inset)?(?=\s|$)/.test(allText(list))) {
						add("outline-removed", node, token);
					}
				}
			}
			// A color on its own. One inside a sentence is an example for the reader.
			if (!/\s/.test(words.trim()) || /^(?:rgb|hsl|oklch)a?\(/.test(words)) {
				if (/^(?:#[0-9a-f]{3,8}$|(?:rgb|hsl|oklch)a?\()/i.test(words.trim())) {
					add("raw-color", node, words);
				}
			}
		}
		if (
			(ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
			/^["']?fontSize["']?$/.test(node.name.getText())
		) {
			add("text-size", node, node.getText());
		}
		if (
			ts.isPropertyAssignment(node) &&
			/^["']?outline(?:Style|Width|Color)?["']?:\s*(?:0|["'](?:none|0(?:px)?|transparent)["'])$/.test(
				node.getText(),
			)
		) {
			add("outline-removed", node, node.getText());
		}
		if (isElement(node)) {
			// The element inside `render` is judged with the one around it.
			const inRender =
				ts.isJsxExpression(node.parent) &&
				ts.isJsxAttribute(node.parent.parent) &&
				node.parent.parent.name.getText() === "render";
			if (!inRender && isUnnamedButton(node)) {
				add("unnamed-icon-button", node, opening(node).getText());
			}
			if (isColorOnlyLink(node)) add("color-only-link", node, opening(node).getText());
		}
	});
	return faults;
}

/** `const inlineLink = "…"` in any scanned file, so a class list by name is read as its classes. */
const CONSTANTS = new Map<string, string>();
const FILES = FOLDERS.flatMap((folder) => sourceFiles(resolve(ROOT, folder)))
	.filter((path) => !isTest(path))
	.map((path) => ({
		file: relative(ROOT, path).split(sep).join("/"),
		text: readFileSync(path, "utf8"),
	}));
for (const { file, text } of FILES) {
	for (const statement of parse(file, text).statements) {
		if (!ts.isVariableStatement(statement)) continue;
		for (const { name, initializer } of statement.declarationList.declarations) {
			if (ts.isIdentifier(name) && initializer && ts.isStringLiteralLike(initializer)) {
				CONSTANTS.set(name.text, initializer.text);
			}
		}
	}
}

const show = (faults: Fault[]) =>
	faults.map(({ rule, file, line, found }) => `${file}:${line} ${rule}: ${found}`);

describe("the editor and the kit use the design tokens", () => {
	const faults = FILES.flatMap(({ file, text }) => scan(file, text));

	it("scans the four folders", () => {
		for (const folder of FOLDERS) {
			expect(FILES.some(({ file }) => file.startsWith(`${folder}/`))).toBe(true);
		}
	});

	it("has no old class, unnamed icon button or link marked by color alone", () => {
		const open = faults.filter((fault) => !EXCEPTIONS.some((item) => allows(item, fault)));
		expect(show(open)).toEqual([]);
	});

	it("keeps no exception that nothing needs", () => {
		const unused = EXCEPTIONS.flatMap((item) =>
			item.rules
				.filter((rule) => !faults.some((fault) => fault.rule === rule && allows(item, fault)))
				.map((rule) => `${item.file} ${rule}`),
		);
		expect(unused).toEqual([]);
	});

	it("draws a focus outline around the Custom CSS code editor", () => {
		const editor = FILES.find(({ file }) => file.endsWith("/custom-css-section.tsx"));
		expect(editor?.text).toMatch(/outline-ring focus-within:outline-2/);
	});

	it("draws a focus outline round the title of a sign-in screen", () => {
		const form = FILES.find(({ file }) => file.endsWith("/admin/auth-form.tsx"));
		// The one title that drops its outline, and the span inside that draws it.
		expect(form?.text.match(/\boutline-none\b/g)).toHaveLength(1);
		expect(form?.text).toMatch(
			/"group\/title [^"]*\boutline-none"[^<]*<span className="[^"]*group-focus-visible\/title:outline-2\b/,
		);
	});
});

describe("the rules find what they should", () => {
	const rulesIn = (jsx: string) => scan("sample.tsx", jsx).map(({ rule }) => rule);

	it.each<[string, Rule]>([
		["bg-primary/10", "opacity-tint"],
		["dark:hover:text-destructive/80", "opacity-tint"],
		["bg-[#0d4d8c]", "raw-color"],
		["shadow-[0_0_4px_rgba(0,0,0,0.4)]", "raw-color"],
		["text-red-500", "palette-color"],
		["bg-white", "palette-color"],
		["bg-state-hover", "state-fill"],
		["hover:bg-muted", "hover-muted"],
		["text-primary", "text-primary"],
		["md:text-primary", "text-primary"],
		["transition-all", "transition-all"],
		["supports-[backdrop-filter]:backdrop-blur-sm", "backdrop-blur"],
		["outline-none", "outline-removed"],
		["focus:outline-hidden", "outline-removed"],
		["[outline:none]", "outline-removed"],
		["focus-visible:outline-transparent", "outline-removed"],
		["[outline-color:transparent]", "outline-removed"],
		["inset-shadow-red-500", "palette-color"],
		["drop-shadow-black", "palette-color"],
		["inset-ring-red-500", "palette-color"],
		["text-shadow-red-500", "palette-color"],
		["outline-[transparent]", "outline-removed"],
		["outline-[color:transparent]", "outline-removed"],
		["focus:[outline-style:none]", "outline-removed"],
		["focus-visible:outline-0", "outline-removed"],
		["outline-[0]", "outline-removed"],
		["outline-[0px]", "outline-removed"],
		["outline-[length:0]", "outline-removed"],
		["[outline:0px]", "outline-removed"],
		["[outline-width:0]", "outline-removed"],
		["[transition:all_0.2s]", "transition-all"],
		["transition-[all_0.2s]", "transition-all"],
		["focus-visible:ring-2", "focus-ring-shadow"],
		["text-xs", "text-size"],
		["md:text-sm", "text-size"],
		["text-base/6", "text-size"],
		["text-micro", "text-size"],
		["text-[11px]", "text-size"],
		["text-[length:var(--other)]", "text-size"],
		["[font-size:10px]", "text-size"],
		["rounded-t-[10px]", "radius-px"],
	])("%s", (name, rule) => {
		expect(rulesIn(`const a = <p className="flex ${name}" />;`)).toEqual([rule]);
		expect(rulesIn(`const a = cn("flex", on && \`${name} \${b}\`);`)).toEqual([rule]);
	});

	it.each([
		"bg-primary text-primary-foreground hover:bg-primary-hover",
		"text-ui text-title-sm text-caption md:text-[length:var(--control-font-size)]",
		"text-[length:var(--field-font-size)] outline-none focus-ring",
		"bg-[image:var(--avatar-fill)] w-1/2 rounded-[inherit] rounded-md ring-1",
		"transition-colors duration-fast bg-muted state-layer text-(--swatch)",
		"outline-2 outline-offset-0 outline-[0.5px] [outline-width:0.5px] [outline:0.5px_solid]",
	])("lets %s through", (names) => {
		expect(rulesIn(`const a = <p className="${names}" />;`)).toEqual([]);
	});

	it.each<[string, Rule]>([
		["outline: 0", "outline-removed"],
		['outline: "none"', "outline-removed"],
		['outlineStyle: "none"', "outline-removed"],
		["outlineWidth: 0", "outline-removed"],
		['outlineColor: "transparent"', "outline-removed"],
		["fontSize: 11", "text-size"],
		["fontSize", "text-size"],
	])("style={{ %s }}", (style, rule) => {
		expect(rulesIn(`const a = <p style={{ ${style} }} />;`)).toEqual([rule]);
	});

	it("lets a drawn outline in style through", () => {
		expect(rulesIn("const a = <p style={{ outlineWidth: 2, outlineOffset: 0 }} />;")).toEqual([]);
	});

	it("names the line, and reads no comment", () => {
		expect(scan("sample.tsx", '// text-xs\n\nconst a = "text-xs";')).toEqual([
			{ rule: "text-size", file: "sample.tsx", line: 3, found: "text-xs" },
		]);
	});

	it("reads a .ts file as TypeScript, where <T> is not markup", () => {
		const found = scan("sample.ts", 'const f = <T>(v: T) => v;\nconst c = "outline-none";');
		expect(found.map(({ rule }) => rule)).toEqual(["outline-removed"]);
	});

	it.each([
		"<button><X /></button>",
		'<Button size="icon" aria-label=""><Trash2 aria-hidden="true" /></Button>',
		"<Button>{open ? <ChevronUp /> : <ChevronDown />}</Button>",
		"<Button>{icon}</Button>",
		'<DialogClose render={<Button size="icon" />}><X /></DialogClose>',
		'<Link href="/admin"><House /></Link>',
		"<button aria-hidden={false}><X /></button>",
		"<button children={<X />} />",
		"<button {...{ disabled: false }}><X /></button>",
		'<button {...(on && { type: "button" })}><X /></button>',
		'<button {...(on ? { type: "button" } : undefined)}><X /></button>',
		'<button {...(on ? null : { type: "button" })}><X /></button>',
		"<button aria-label={null}><X /></button>",
		'<button {...{ "aria-label": "" }}><X /></button>',
		'<button {...{ "aria-labelledby": " " }}><X /></button>',
		'<button {...{ "aria-label": undefined }}><X /></button>',
		"<button {...{ children: null }} />",
		"<button {...{ children: <X /> }} />",
	])("finds no name in %s", (jsx) => {
		expect(rulesIn(`const a = ${jsx};`)).toEqual(["unnamed-icon-button"]);
	});

	it.each([
		"<button>Save</button>",
		"<button>{label}</button>",
		'<button aria-label="Close"><X /></button>',
		"<button aria-label={label}><X /></button>",
		'<button><X /><span className="sr-only">Close</span></button>',
		'<DialogClose render={<Button size="icon" aria-label="Close" />}><X /></DialogClose>',
		"<Button {...props} />",
		'<button {...{ "aria-label": "Close" }}><X /></button>',
		"<button {...{ ...props, disabled: true }}><X /></button>",
		'<button {...{ "aria-label": label }}><X /></button>',
		'<button {...{ children: "Save" }} />',
		"<button {...{ children }} />",
		"<button {...(props ?? {})}><X /></button>",
		'<button children="Save" />',
		'<button aria-hidden="true"><X /></button>',
	])("finds the name in %s", (jsx) => {
		expect(rulesIn(`const a = ${jsx};`)).toEqual([]);
	});

	it.each([
		'<a href="/x" className="text-accent-foreground">Guide</a>',
		'<Link href="/x" className="text-accent-foreground hover:underline">Guide</Link>',
		'<p>Read <a href="/x">the guide</a> first.</p>',
	])("finds a link marked by color alone in %s", (jsx) => {
		expect(rulesIn(`const a = ${jsx};`)).toEqual(["color-only-link"]);
	});

	it.each([
		'<p>Read <a href="/x" className="text-accent-foreground underline">the guide</a>.</p>',
		'<Link href="/x" className={buttonVariants()}>Guide</Link>',
		'<Link href="/x" className="border text-accent-foreground">Guide</Link>',
	])("lets the link %s through", (jsx) => {
		expect(rulesIn(`const a = ${jsx};`)).toEqual([]);
	});
});

it("no source file, and not the privacy policy page, names Gravatar", () => {
	const paths = [
		...["apps/web/src", "packages/ui/src", "packages/auth/src"]
			.flatMap((folder) => sourceFiles(resolve(ROOT, folder)))
			.filter((path) => path !== __filename),
		resolve(ROOT, "apps/docs/content/docs/privacy-policy.mdx"),
	];
	const found = paths.flatMap((path) =>
		readFileSync(path, "utf8")
			.split("\n")
			.flatMap((line, index) =>
				/gravatar/i.test(line) ? [`${relative(ROOT, path)}:${index + 1}`] : [],
			),
	);
	expect(found).toEqual([]);
});
