// Writes lucide-icon-nodes.generated.ts, the icon drawings block-icons.ts reads.
// Run it from the repository root after every lucide-react update:
//   bun apps/web/src/lib/lucide-icon-nodes.generate.ts
// Not part of the app: nothing may import this file.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dynamicIconImports } from "lucide-react/dynamic";

/** One `  "name": '…',` line. Single quotes keep the JSON inside readable and small. */
function line(name: string, value: string): string {
	const escaped = value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
	return `\t${JSON.stringify(name)}: '${escaped}',`;
}

const nodes: string[] = [];
const aliases: string[] = [];
const nameByDrawing = new Map<string, string>();

for (const name of Object.keys(dynamicIconImports).sort()) {
	const mod = await dynamicIconImports[name as keyof typeof dynamicIconImports]();
	// What lucide's own DynamicIcon reads. Its types leave the export out.
	const { __iconData } = mod as unknown as { __iconData?: { node?: unknown } };
	if (!Array.isArray(__iconData?.node))
		throw new Error(`lucide-react has no drawing for "${name}"`);
	const drawing = JSON.stringify(__iconData.node);
	const first = nameByDrawing.get(drawing);
	if (first) {
		aliases.push(line(name, first));
	} else {
		nameByDrawing.set(drawing, name);
		nodes.push(line(name, drawing));
	}
}

// The drawings are checked in, so the license has to travel with them.
const license = readFileSync(
	new URL("LICENSE", import.meta.resolve("lucide-react/dynamic")),
	"utf8",
).trim();

writeFileSync(
	fileURLToPath(new URL("./lucide-icon-nodes.generated.ts", import.meta.url)),
	`// Written by lucide-icon-nodes.generate.ts from the installed Lucide package. Do not edit.

/*
${license}
*/

/** Icon name -> its SVG element list as JSON, so a request parses only the icons it draws. */
export const LUCIDE_ICON_NODES: Record<string, string> = {
${nodes.join("\n")}
};

/** Icon name -> the name in LUCIDE_ICON_NODES that has the same drawing. */
export const LUCIDE_ICON_ALIASES: Record<string, string> = {
${aliases.join("\n")}
};
`,
);
console.log(`${nodes.length} drawings and ${aliases.length} aliases written.`);
