import { type ComponentProps, lazy, Suspense } from "react";
import { cn } from "@/lib/utils";
import { BlockIcon } from "./block-icon";

// Behind the check, so the server bundle can leave the icon map out: it would
// put the editor's Worker over the free plan's size.
const DynamicBlockIcon =
	typeof window === "undefined" ? null : lazy(() => import("./block-icon-dynamic"));

/**
 * A block's icon in the editor. With no drawing worked out for it, the name is
 * looked up in the browser; visitors get theirs from the server
 * (lib/block-icons.ts).
 */
export function EditorBlockIcon(props: ComponentProps<typeof BlockIcon>) {
	const { icon, svg, className } = props;
	if (!icon) return null;
	if (svg !== undefined) return <BlockIcon {...props} />;
	// The box is reserved while the drawing is on its way.
	const box = <span className={cn("inline-flex h-5 w-5 shrink-0", className)} aria-hidden="true" />;
	return DynamicBlockIcon ? (
		<Suspense fallback={box}>
			<DynamicBlockIcon icon={icon} className={className} />
		</Suspense>
	) : (
		box
	);
}
