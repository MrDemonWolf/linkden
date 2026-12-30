import type { LucideIcon } from "lucide-react";
import { isValidElement, type ReactElement } from "react";
import { cn } from "@/lib/utils";

const TONES = {
	neutral: "bg-muted text-muted-foreground",
	info: "bg-info-subtle text-info",
	success: "bg-success-subtle text-success",
	warning: "bg-warning-subtle text-warning",
	danger: "bg-destructive-subtle text-destructive",
} as const;

type BadgeTone = keyof typeof TONES;

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
	tone?: BadgeTone;
	/** A Lucide icon, or an element. Decorative: the text carries the meaning. */
	icon?: LucideIcon | ReactElement;
}

/**
 * A short status in words. The fill is always subtle, so a badge never looks
 * like a button. Do not badge what a switch beside it already shows.
 */
function Badge({ className, tone = "neutral", icon: Icon, children, ...props }: BadgeProps) {
	return (
		<span
			data-slot="badge"
			className={cn(
				"inline-flex min-h-5 w-fit items-center gap-1 rounded-full px-2 text-caption whitespace-nowrap [&_svg]:size-3 [&_svg]:shrink-0",
				TONES[tone],
				className,
			)}
			{...props}
		>
			{Icon ? isValidElement(Icon) ? Icon : <Icon aria-hidden="true" /> : null}
			{children}
		</span>
	);
}

export type { BadgeProps, BadgeTone };
export { Badge };
