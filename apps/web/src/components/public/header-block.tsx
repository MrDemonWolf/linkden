import { SectionRule } from "@/components/ui/section-rule";
import { classFor } from "./action-button";
import { palette } from "./page-colors";
import { ownWords } from "./page-direction";

interface HeaderBlockProps {
	block: {
		id: string;
		title: string | null;
	};
	config: Record<string, unknown>;
	/** Its place in the page's outline (headingLevels). The stored level sets only the size. */
	level?: number;
}

type Size = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

const sizeClasses: Record<Size, string> = {
	h1: "text-h1 font-bold",
	h2: "text-h2 font-semibold",
	h3: "text-body font-semibold",
	h4: "text-small font-semibold",
	h5: "text-small font-medium",
	h6: "text-micro font-semibold uppercase tracking-wider",
};

// Left and Right are the owner's choice, so they stay on that side of a
// right-to-left page too. Without a choice the row starts where the page does.
const rowClasses: Record<string, string> = {
	left: "rtl:flex-row-reverse",
	center: "justify-center",
	right: "ltr:flex-row-reverse",
};

export function HeaderBlock({ block, config, level = 2 }: HeaderBlockProps) {
	const size = Object.hasOwn(sizeClasses, String(config.headingLevel))
		? (config.headingLevel as Size)
		: "h2";
	const title = ownWords(block.title);
	const centered = config.textAlign === "center";
	const emoji = ownWords(config.emoji);
	const emojiPosition = (config.emojiPosition as string) || "left";
	// The running hairline *is* the divider now; `showDivider: false` hides it.
	const showRule = config.showDivider !== false;
	// Without a title there is only a rule, and an empty heading would be read out.
	const HeadingTag = title ? (`h${level}` as Size) : "div";

	return (
		<div
			className="ld-header-block py-2"
			style={
				{
					color: palette.fg,
					// SectionRule paints from these two vars; set them from the page theme.
					"--signal": `linear-gradient(90deg, ${palette.primary}, ${palette.accent})`,
					"--rule": palette.border,
				} as React.CSSProperties
			}
		>
			{/* as="div" so the real h2–h6 below keeps its own size/weight classes. */}
			<SectionRule
				as="div"
				className={classFor(rowClasses, config.textAlign)}
				// A centered title has no "after" edge for a running rule; it gets the full-width one below.
				ruleClassName={!showRule || centered ? "hidden" : undefined}
			>
				<HeadingTag className={`flex items-center gap-2 ${sizeClasses[size]}`}>
					{emoji && emojiPosition === "left" && <span aria-hidden="true">{emoji}</span>}
					<span dir="auto">{title}</span>
					{emoji && emojiPosition === "right" && <span aria-hidden="true">{emoji}</span>}
				</HeadingTag>
			</SectionRule>
			{showRule && centered && <hr className="mt-2 h-px border-0 bg-[color:var(--rule)]" />}
		</div>
	);
}
