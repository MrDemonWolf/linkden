import { createElement, type ReactNode } from "react";

/**
 * A block icon resolved on the server (lib/block-icons.ts): a brand glyph's
 * single path, or a lucide icon's element list. Plain JSON, so it crosses the
 * RSC boundary as part of the page payload.
 */
export type ResolvedBlockIcon = { kind: "path"; d: string } | { kind: "lucide"; node: IconNode[] };

/** One lucide SVG element: tag, attributes and (rarely) nested children. */
export type IconNode = [tag: string, attrs: Record<string, string | number>, children?: IconNode[]];

function renderIconNodes(nodes: IconNode[]): ReactNode[] {
	return nodes.map(([tag, attrs, children], i) =>
		createElement(
			tag,
			{ ...attrs, key: (attrs.key as string | undefined) ?? i },
			children?.length ? renderIconNodes(children) : undefined,
		),
	);
}

/**
 * Draws a block's icon from `svg`, the glyph worked out for its `icon` value
 * (lib/block-icons.ts). Without one it draws nothing. The editor resolves names
 * in the browser instead: EditorBlockIcon.
 */
export function BlockIcon({
	icon,
	svg,
	className,
}: {
	icon: string | null;
	svg?: ResolvedBlockIcon | null;
	className?: string;
}) {
	if (!icon || !svg) return null;
	const box = `h-5 w-5 shrink-0 ${className ?? ""}`;
	if (svg.kind === "path") {
		return (
			<svg viewBox="0 0 24 24" fill="currentColor" className={box} aria-hidden="true">
				<path d={svg.d} />
			</svg>
		);
	}
	return (
		<span className={`inline-flex ${box}`} aria-hidden="true">
			<svg
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth={2}
				strokeLinecap="round"
				strokeLinejoin="round"
				className="h-full w-full"
				aria-hidden="true"
			>
				{renderIconNodes(svg.node)}
			</svg>
		</span>
	);
}
