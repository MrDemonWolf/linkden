import { readFileSync } from "node:fs";
import path from "node:path";
import { socialBrandMap } from "@linkden/ui/social-brands";
import { dynamicIconImports } from "lucide-react/dynamic";
import { describe, expect, it } from "vitest";
import { resolveBlockIcon, withResolvedIcons } from "../block-icons";
import { LUCIDE_ICON_ALIASES, LUCIDE_ICON_NODES } from "../lucide-icon-nodes.generated";

describe("resolveBlockIcon (server-side icon resolution)", () => {
	it("resolves a brand glyph to its single path", async () => {
		const [slug, brand] = [...socialBrandMap.entries()][0] ?? [];
		expect(await resolveBlockIcon(`brand:${slug}`)).toEqual({ kind: "path", d: brand?.svgPath });
	});

	it("resolves prefixed and legacy bare lucide names to element lists", async () => {
		for (const icon of ["lucide:house", "house"]) {
			const resolved = await resolveBlockIcon(icon);
			expect(resolved?.kind).toBe("lucide");
			if (resolved?.kind !== "lucide") continue;
			expect(resolved.node.length).toBeGreaterThan(0);
			const [tag, attrs] = resolved.node[0] ?? [];
			expect(typeof tag).toBe("string");
			expect(attrs).toBeTypeOf("object");
		}
	});

	it("returns null for empty, unknown and prototype-chain names", async () => {
		for (const icon of [null, "", "brand:not-a-brand", "lucide:not-an-icon", "constructor"]) {
			expect(await resolveBlockIcon(icon)).toBeNull();
		}
	});

	it("is plain JSON, so it survives the RSC boundary", async () => {
		const resolved = await resolveBlockIcon("lucide:link");
		expect(JSON.parse(JSON.stringify(resolved))).toEqual(resolved);
	});
});

// These fail after a lucide-react update: run lucide-icon-nodes.generate.ts again.
describe("generated lucide table", () => {
	it("has exactly the names lucide has", () => {
		const names = [...Object.keys(LUCIDE_ICON_NODES), ...Object.keys(LUCIDE_ICON_ALIASES)];
		expect(names.sort()).toEqual(Object.keys(dynamicIconImports).sort());
	});

	it("gives the same drawing as lucide itself for every name", async () => {
		const different: string[] = [];
		await Promise.all(
			Object.entries(dynamicIconImports).map(async ([name, load]) => {
				const mod = (await load()) as unknown as { __iconData: { node: unknown } };
				const resolved = await resolveBlockIcon(`lucide:${name}`);
				const node = resolved?.kind === "lucide" ? resolved.node : null;
				if (JSON.stringify(node) !== JSON.stringify(mod.__iconData.node)) different.push(name);
			}),
		);
		expect(different).toEqual([]);
	}, 60_000);

	it("keeps lucide-react out of block-icons.ts and the table", () => {
		for (const file of ["block-icons.ts", "lucide-icon-nodes.generated.ts"]) {
			const source = readFileSync(path.resolve(__dirname, "..", file), "utf8");
			expect(source, file).not.toMatch(/["']lucide-react/);
		}
	});
});

describe("withResolvedIcons", () => {
	it("adds iconSvg to every block and keeps the rest", async () => {
		const blocks = await withResolvedIcons([
			{ id: "a", icon: "lucide:house" },
			{ id: "b", icon: null },
		]);
		expect(blocks[0]?.id).toBe("a");
		expect(blocks[0]?.iconSvg?.kind).toBe("lucide");
		expect(blocks[1]?.iconSvg).toBeNull();
	});
});
