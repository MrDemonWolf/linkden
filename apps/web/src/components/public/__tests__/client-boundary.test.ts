// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as ts from "typescript";
import { describe, expect, it } from "vitest";

// What a visitor's browser downloads is decided by these files' imports
// (SPEC 5.11, "What runs where"), so the lists are kept here by name.

const src = path.resolve(__dirname, "../../..");
const packages = path.resolve(src, "../../../packages");
const folder = path.join(src, "components/public");

const CLIENT = [
	"share-button",
	"consent-loader",
	"embed-gate",
	"contact-form-loader",
	"privacy-button",
	"shader-banner",
];
const LATE = [
	"share-menu",
	"consent-banner",
	"contact-form",
	"contact-dialog",
	"privacy-dialog",
	"legal-text-dialog",
	"captcha-widget",
];
const HELPERS = ["use-lazy-part", "use-page-color-mode", "consent-store"];
const EDITOR = ["public-page-preview", "editor-block-icon", "block-icon-dynamic"];
const STARTS = ["static-client", "static-document", "retire-service-worker", "color-mode-script"];

/** What each client part may import itself. */
const DIRECT = [
	"react",
	"./consent-store",
	"./page-colors",
	"./use-page-color-mode",
	"./use-lazy-part",
	"./page-icons",
];
const ONE_MORE: Record<string, string> = {
	"consent-loader": "react-dom",
	"shader-banner": "@/hooks/use-media-query",
};
/** What those bring along. */
const ALONG = [
	"components/public/color-mode-script.tsx",
	"components/public/page-direction.ts",
	"validators/src/consent.ts",
	"validators/src/embed.ts",
];

interface Import {
	from: string;
	/** `import()`: the file loads later. */
	late: boolean;
}

/** The imports and re-exports that are left once the types are gone. */
function importsOf(source: string): Import[] {
	const file = ts.createSourceFile(
		"a.tsx",
		source,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX,
	);
	const found: Import[] = [];
	const add = (node: ts.Node | undefined, late = false) => {
		if (node && ts.isStringLiteral(node)) found.push({ from: node.text, late });
	};
	const visit = (node: ts.Node) => {
		if (ts.isImportDeclaration(node)) {
			const clause = node.importClause;
			const names = clause?.namedBindings;
			const onlyTypes =
				clause?.isTypeOnly ||
				(clause &&
					!clause.name &&
					names &&
					ts.isNamedImports(names) &&
					names.elements.length > 0 &&
					names.elements.every((e) => e.isTypeOnly));
			if (!onlyTypes) add(node.moduleSpecifier);
		} else if (ts.isExportDeclaration(node)) {
			const names = node.exportClause;
			const onlyTypes =
				node.isTypeOnly ||
				(names && ts.isNamedExports(names) && names.elements.every((e) => e.isTypeOnly));
			if (!onlyTypes) add(node.moduleSpecifier);
		} else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
			add(node.arguments[0], true);
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
}

/** The file behind an import, or null for a package from npm. */
function resolve(from: string, importer: string): string | null {
	const base = from.startsWith("@/")
		? path.join(src, from.slice(2))
		: from.startsWith("@linkden/")
			? packageFile(from)
			: from.startsWith(".")
				? path.resolve(path.dirname(importer), from)
				: null;
	if (!base) return null;
	const file = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]
		.map((end) => base + end)
		.find((name) => /\.\w+$/.test(name) && existsSync(name));
	if (!file) throw new Error(`Can't find ${from}, imported by ${importer}`);
	return file;
}
function packageFile(from: string) {
	const [, name, ...rest] = from.split("/");
	return path.join(packages, name!, "src", rest.join("/") || "index");
}

type Read = (file: string) => string;
const read: Read = (file) => readFileSync(file, "utf8");
const isClient = (source: string) => /^\s*["']use client["']/.test(source);
const short = (file: string) => path.relative(file.startsWith(src) ? src : packages, file);

/** Every file and package reached without `import()`. `stop` files are reached but not entered. */
function reach(entry: string, { stop = false }: { stop?: boolean } = {}) {
	const files = new Set<string>();
	const npm = new Set<string>();
	const visit = (file: string) => {
		if (files.has(file)) return;
		files.add(file);
		if (/\.(css|json)$/.test(file)) return;
		const source = read(file);
		if (stop && file !== entry && isClient(source)) return;
		for (const { from, late } of importsOf(source)) {
			if (late) continue;
			const next = resolve(from, file);
			if (next) visit(next);
			else npm.add(from);
		}
	};
	visit(entry);
	files.delete(entry);
	return { files: [...files].map(short), npm: [...npm] };
}

/** SPEC 5.11's rules for a file that draws on the server, in the build and in the browser. */
function plainProblems(source: string): string[] {
	const problems: string[] = [];
	const file = ts.createSourceFile(
		"a.tsx",
		source,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX,
	);
	const FORBIDDEN =
		/^(next(\/|$)|server-only|@linkden\/env|lucide-react|@base-ui\/react|sonner|@\/components\/ui\/(?!section-rule$))/;
	for (const { from } of importsOf(source)) if (FORBIDDEN.test(from)) problems.push(from);
	const isName = (node: ts.Identifier) => {
		const { parent } = node;
		return (
			(ts.isPropertyAccessExpression(parent) && parent.name === node) ||
			ts.isPropertyAssignment(parent) ||
			ts.isJsxAttribute(parent)
		);
	};
	const visit = (node: ts.Node) => {
		if (
			ts.isCallExpression(node) &&
			ts.isIdentifier(node.expression) &&
			/^(use[A-Z]|createContext$)/.test(node.expression.text)
		)
			problems.push(node.expression.text);
		if (ts.isJsxAttribute(node) && /^on[A-Z]/.test(node.name.getText(file)))
			problems.push(node.name.getText(file));
		if (ts.isIdentifier(node) && /^(window|document)$/.test(node.text) && !isName(node))
			problems.push(node.text);
		if (node.kind === ts.SyntaxKind.AsyncKeyword) problems.push("async");
		ts.forEachChild(node, visit);
	};
	visit(file);
	return problems;
}

const names = readdirSync(folder)
	.filter((name) => /\.tsx?$/.test(name))
	.map((name) => ({ name: name.replace(/\.tsx?$/, ""), file: path.join(folder, name) }));
const fileOf = (name: string) => names.find((f) => f.name === name)!.file;

describe("the public page's client files", () => {
	it("are exactly the six", () => {
		const found = names.filter(({ file }) => isClient(read(file))).map(({ name }) => name);
		expect(found.sort()).toEqual([...CLIENT].sort());
	});

	it.each([
		["the page", "app/page.tsx", CLIENT.map((name) => `components/public/${name}.tsx`)],
		[
			"the root layout, which loads no editor code",
			"app/layout.tsx",
			["components/sw-register.tsx"],
		],
	])("are all that %s sends to the browser", (_, entry, expected) => {
		const { files, npm } = reach(path.join(src, entry), { stop: true });
		const client = files.filter((file) => {
			const full = [path.join(src, file), path.join(packages, file)].find(existsSync)!;
			return !/\.css$/.test(file) && isClient(read(full));
		});
		expect(client.sort()).toEqual(expected.sort());
		expect(
			npm.filter((name) =>
				/^(lucide-react|@base-ui|sonner|@tanstack|@trpc|next-themes)/.test(name),
			),
		).toEqual([]);
		expect(files.filter((file) => /components\/providers|utils\/trpc/.test(file))).toEqual([]);
	});

	it.each(CLIENT)("%s imports only what every visitor may download", (name) => {
		const direct = importsOf(read(fileOf(name))).filter(({ late }) => !late);
		const allowed = [...DIRECT, ONE_MORE[name]];
		expect(direct.map(({ from }) => from).filter((from) => !allowed.includes(from))).toEqual([]);

		const { files, npm } = reach(fileOf(name));
		const along = [
			...DIRECT.slice(1).map((from) => short(resolve(from, fileOf(name))!)),
			...ALONG,
			...(name === "shader-banner" ? ["hooks/use-media-query.ts"] : []),
		];
		expect(files.filter((file) => !along.includes(file))).toEqual([]);
		expect(npm.filter((from) => from !== "react" && from !== ONE_MORE[name])).toEqual([]);
	});
});

describe("every other file of the folder", () => {
	const listed = [...CLIENT, ...LATE, ...HELPERS, ...EDITOR, ...STARTS];

	it("is on one list at most, and every listed file exists", () => {
		expect(listed.filter((name) => !names.some((f) => f.name === name))).toEqual([]);
		expect(new Set(listed).size).toBe(listed.length);
	});

	it("draws in all three places when it is on no list", () => {
		const problems = names
			.filter(({ name }) => !listed.includes(name))
			.flatMap(({ name, file }) => plainProblems(read(file)).map((p) => `${name}: ${p}`));
		expect(problems).toEqual([]);
	});

	it("uses no dark: class and no hook in the file that server files import", () => {
		expect(names.filter(({ file }) => /[\s"'`]dark:[\w[-]/.test(read(file)))).toEqual([]);
		expect(read(fileOf("color-mode-script"))).not.toMatch(/\buse[A-Z]\w*\(/);
	});

	it("reaches a late file only with import()", () => {
		const late = LATE.map((name) => `./${name}`);
		const early = names
			.filter(({ name }) => !LATE.includes(name))
			.flatMap(({ name, file }) =>
				importsOf(read(file))
					.filter((i) => !i.late && late.includes(i.from))
					.map((i) => `${name}: ${i.from}`),
			);
		expect(early).toEqual([]);
	});
});

describe("the whole app", () => {
	const all = readdirSync(src, { recursive: true, encoding: "utf8" })
		.filter((name) => /\.tsx?$/.test(name) && !name.includes("__tests__"))
		.map((name) => ({ name, source: read(path.join(src, name)) }));

	it("goes to the public page with a full page load, never the router", () => {
		// The page's inline script and the editor's styles must both start fresh.
		const found = all.filter(
			({ source }) =>
				/<Link\b[^>]*\bhref=(\{\s*)?["'`]\/["'`]/.test(source) ||
				/router\.(push|replace|prefetch)\(\s*["'`]\/["'`]/.test(source),
		);
		expect(found.map(({ name }) => name)).toEqual([]);
	});

	it("reaches the map of all icons only through the editor's icon", () => {
		const importers = all.filter(({ source }) => /["'][^"']*\/block-icon-dynamic["']/.test(source));
		expect(importers.map(({ name }) => name)).toEqual(["components/public/editor-block-icon.tsx"]);
	});
});

describe("the checks themselves", () => {
	it("follow a re-export and skip types", () => {
		expect(importsOf('export { z } from "zod";')).toEqual([{ from: "zod", late: false }]);
		expect(importsOf('import type { z } from "zod"; import { type Z } from "zod";')).toEqual([]);
		expect(importsOf('import { type Z, z } from "zod";')).toEqual([{ from: "zod", late: false }]);
		expect(importsOf('const a = () => import("./a");')).toEqual([{ from: "./a", late: true }]);
		// The real thing: a file of the validators that does bring zod.
		expect(reach(path.join(packages, "validators/src/block-readiness.ts")).npm).toContain("zod");
	});

	it("catch what doesn't work on the server", () => {
		expect(plainProblems("const a = window.innerWidth;")).toEqual(["window"]);
		expect(plainProblems("const a = <a onClick={go}>x</a>;")).toEqual(["onClick"]);
		expect(plainProblems("const [a] = useState(1);")).toEqual(["useState"]);
		expect(plainProblems('import { Menu } from "@base-ui/react/menu"; Menu();')).toHaveLength(1);
		expect(plainProblems("const a = { window: 1 }.window;")).toEqual([]);
	});
});
