import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** From 1024px: a way past the rows between a message and its row. Shows only while it has focus. */
export function GoTo({
	onPress,
	className,
	children,
}: {
	onPress: () => void;
	className?: string;
	children: ReactNode;
}) {
	return (
		<button
			type="button"
			onClick={onPress}
			className={cn(
				buttonVariants({ variant: "outline", size: "sm" }),
				// The ring of card colour fills the gap inside the focus outline, so no text shows through it.
				"sr-only bg-card focus:not-sr-only focus:absolute focus:z-10 focus:px-3 focus:ring-2 focus:ring-card max-lg:hidden",
				className,
			)}
		>
			{children}
		</button>
	);
}
