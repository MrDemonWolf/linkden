import { getReadableTextColor } from "@linkden/ui/color-contrast";
import { palette } from "./page-colors";
import { ownWords } from "./page-direction";
import type { InkFor } from "./page-palette";

/** Every `borderRadius` value the block style schema accepts. */
export const RADIUS_CLASSES: Record<string, string> = {
	none: "rounded-none",
	sm: "rounded-sm",
	md: "rounded-md",
	lg: "rounded-lg",
	xl: "rounded-xl",
	"2xl": "rounded-2xl",
	full: "rounded-full",
};

/** The class of a stored choice. Own keys only: an older row may hold "constructor". */
export const classFor = (classes: Record<string, string>, choice: unknown): string | undefined =>
	Object.hasOwn(classes, String(choice)) ? classes[String(choice)] : undefined;

const SHADOW_CLASSES: Record<string, string> = {
	sm: "shadow-sm",
	md: "shadow-md",
	lg: "shadow-lg",
};

const TEXT_ALIGN_CLASSES: Record<string, string> = {
	left: "text-left",
	center: "text-center",
	right: "text-right",
};

function resolveColors(config: Record<string, unknown>, inkFor?: InkFor): React.CSSProperties {
	const customBgColor = config.customBgColor as string | undefined;
	const customText = config.customTextColor as string | undefined;
	const ink = (painted: string, standard: string) =>
		(customText && inkFor?.(customText, painted, standard)) || standard;
	if (customBgColor)
		return {
			backgroundColor: customBgColor,
			color: ink(customBgColor, getReadableTextColor(customBgColor)),
		};
	return config.isOutlined
		? {
				border: `2px solid ${palette.border}`,
				backgroundColor: "transparent",
				// Nothing is painted, so the text stands on the page.
				color: ink("bg", palette.fg),
			}
		: {
				border: `1px solid ${palette.primaryEdge}`,
				backgroundColor: palette.primary,
				color: ink("primary", palette.onPrimary),
			};
}

/** Shape, size and colors of the full-width action button (vCard and Connect blocks). */
export function actionButtonProps(
	config: Record<string, unknown>,
	/** Checks the owner's own text color; without it the page's is used. */
	inkFor?: InkFor,
): {
	className: string;
	style: React.CSSProperties;
} {
	return {
		className: [
			"flex min-h-13 w-full cursor-pointer items-center justify-center px-6 py-3 text-body font-medium forced-colors:border underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2",
			classFor(RADIUS_CLASSES, config.borderRadius) ?? "rounded-md",
			classFor(SHADOW_CLASSES, config.shadow) ?? "",
			classFor(TEXT_ALIGN_CLASSES, config.textAlign) ?? "text-center",
		]
			.filter(Boolean)
			.join(" "),
		style: {
			...resolveColors(config, inkFor),
			outlineColor: palette.ring,
			transition: "background-color 0.5s ease, color 0.5s ease, border-color 0.5s ease",
		},
	};
}

/** Button text with the optional emoji on the side the owner chose. */
export function ActionButtonLabel({
	config,
	children,
}: {
	config: Record<string, unknown>;
	children: React.ReactNode;
}) {
	const words = ownWords(config.buttonEmoji);
	const emoji = words ? <span aria-hidden="true">{words}</span> : null;
	const emojiRight = config.buttonEmojiPosition === "right";
	return (
		<span className="flex items-center justify-center gap-2">
			{!emojiRight && emoji}
			<span>{children}</span>
			{emojiRight && emoji}
		</span>
	);
}
