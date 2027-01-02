import { classFor } from "./action-button";
import { palette } from "./page-colors";

interface DividerBlockProps {
	config: Record<string, unknown>;
}

const spaceClasses: Record<string, string> = { sm: "h-4", md: "h-8", lg: "h-12" };

export function DividerBlock({ config }: DividerBlockProps) {
	const style = (config.style as string) || "line";
	const size = classFor(spaceClasses, config.size) ?? "h-8";

	if (style === "space") {
		return <div className={`ld-divider-block ${size}`} aria-hidden="true" />;
	}

	if (style === "dots") {
		// A real <hr> carries the separator role; the dots are purely decorative.
		return (
			<div className="ld-divider-block relative py-3">
				<hr className="sr-only" />
				<div
					aria-hidden="true"
					className="flex items-center justify-center gap-2"
					style={{ color: palette.mutedFg }}
				>
					{[0, 1, 2].map((i) => (
						<span key={i} className="h-1 w-1 rounded-full bg-current" />
					))}
				</div>
			</div>
		);
	}

	return (
		<hr
			className="ld-divider-block my-2 h-px w-full border-0"
			style={{ backgroundColor: palette.border }}
		/>
	);
}
