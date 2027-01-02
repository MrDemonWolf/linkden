import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * The app's own utility names (apps/web/src/index.css). Unregistered, a size such
 * as `text-ui` reads as a colour, and `text-muted-foreground` would remove it.
 */
const twMerge = extendTailwindMerge<"focus-ring">({
	extend: {
		theme: {
			text: [
				...["h1", "h2", "body", "small", "micro"],
				...["title", "title-sm", "heading", "ui", "helper", "caption"],
			],
			shadow: ["card", "surface", "overlay", "modal"],
			ease: ["drawer"],
		},
		classGroups: {
			duration: [{ duration: ["fast", "base", "slow"] }],
			"focus-ring": ["focus-ring", "focus-ring-inset"],
		},
	},
});

export function cn(...inputs: ClassValue[]) {
	return twMerge(clsx(inputs));
}
