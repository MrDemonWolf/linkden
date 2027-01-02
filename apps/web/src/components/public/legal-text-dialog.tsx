import { useId } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface LegalTextDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	/** Plain text; line breaks are kept. */
	text: string;
	/** The text's language where it isn't English, like everything around it. */
	textLang?: string;
	/** Surface colours (the public page passes its theme; the login page uses the tokens). */
	style?: React.CSSProperties;
	titleStyle?: React.CSSProperties;
	textStyle?: React.CSSProperties;
	/** Public page only: its box for dialogs, and the button that opened this one. */
	container?: ContentProps["container"];
	finalFocus?: ContentProps["finalFocus"];
	/** Public page only: the ring of its Close button. */
	className?: string;
}

type ContentProps = React.ComponentProps<typeof DialogContent>;

/**
 * A text-mode legal document (privacy policy / terms) in a dialog. The title
 * and Close stay; only the text scrolls.
 */
export function LegalTextDialog({
	open,
	onOpenChange,
	title,
	text,
	textLang,
	style,
	titleStyle,
	textStyle,
	container,
	finalFocus,
	className,
}: LegalTextDialogProps) {
	const titleId = useId();
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				lang="en"
				container={container}
				finalFocus={finalFocus}
				className={cn(
					"flex max-h-[80dvh] flex-col [&_[data-slot=dialog-close]]:hover:text-current",
					className,
				)}
				style={style}
			>
				<DialogHeader className="shrink-0">
					<DialogTitle id={titleId} style={titleStyle}>
						{title}
					</DialogTitle>
				</DialogHeader>
				<section
					aria-labelledby={titleId}
					lang={textLang}
					dir="auto"
					// biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard must be able to scroll this box
					tabIndex={0}
					className={`-mx-1 min-h-20 flex-auto overflow-y-auto overscroll-contain px-1 focus-ring-inset whitespace-pre-wrap [overflow-wrap:anywhere] [unicode-bidi:plaintext] text-sm ${textStyle ? "" : "text-muted-foreground"}`}
					// The page sets its focus color on the popup, and an outline color is not inherited.
					style={{ ...textStyle, outlineColor: style?.outlineColor }}
				>
					{text}
				</section>
			</DialogContent>
		</Dialog>
	);
}
