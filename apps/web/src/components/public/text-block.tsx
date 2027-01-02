import { classFor } from "./action-button";
import { palette } from "./page-colors";
import { ownWords } from "./page-direction";

interface TextBlockProps {
	config: Record<string, unknown>;
}

const textAlignClasses: Record<string, string> = {
	left: "text-left",
	center: "text-center",
	right: "text-right",
};

export function TextBlock({ config }: TextBlockProps) {
	const body = ownWords(config.body);
	if (!body) return null;
	// No choice made: the side the page's language starts on.
	const textAlign = classFor(textAlignClasses, config.textAlign) ?? "text-start";

	return (
		<p
			className={`ld-text-block whitespace-pre-line text-body ${textAlign}`}
			style={{ color: palette.fg }}
		>
			{/* Inside the paragraph, so the words choose their direction and not the side. */}
			<span dir="auto">{body}</span>
		</p>
	);
}
