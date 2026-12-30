import { socialBrandMap } from "@linkden/ui/social-brands";
import type { ResolvedBlockIcon } from "@/components/public/block-icon";
import { LUCIDE_ICON_ALIASES, LUCIDE_ICON_NODES } from "./lucide-icon-nodes.generated";

// SERVER ONLY (app/page.tsx). Resolves block icons to plain SVG data so the
// public page ships neither the lucide drawings nor the social-brand catalog
// and icons render in the SSR HTML instead of popping in after hydration.
// Importing this from a client component would put both tables right back in
// the bundle. The lucide table is generated: see lucide-icon-nodes.generate.ts.
// Do not import lucide's own dynamic map here, it adds a file per icon to the Worker.

/** `brand:<slug>` → brand path, `lucide:<name>` / bare name → lucide nodes, else null. */
export async function resolveBlockIcon(icon: string | null): Promise<ResolvedBlockIcon | null> {
	if (!icon) return null;
	if (icon.startsWith("brand:")) {
		const brand = socialBrandMap.get(icon.slice("brand:".length));
		return brand ? { kind: "path", d: brand.svgPath } : null;
	}
	const name = icon.startsWith("lucide:") ? icon.slice("lucide:".length) : icon;
	// hasOwn, not a plain lookup: "constructor" is a name a block can carry.
	const own = (table: Record<string, string>, key: string) =>
		Object.hasOwn(table, key) ? table[key] : undefined;
	const node = own(LUCIDE_ICON_NODES, own(LUCIDE_ICON_ALIASES, name) ?? name);
	return node === undefined ? null : { kind: "lucide", node: JSON.parse(node) };
}

/** Adds `iconSvg` to every block (null when it has no / an unknown icon). */
export async function withResolvedIcons<T extends { icon: string | null }>(
	blocks: T[],
): Promise<Array<T & { iconSvg: ResolvedBlockIcon | null }>> {
	return Promise.all(blocks.map(async (b) => ({ ...b, iconSvg: await resolveBlockIcon(b.icon) })));
}
