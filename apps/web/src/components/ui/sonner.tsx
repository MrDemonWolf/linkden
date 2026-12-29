import {
	CircleCheckIcon,
	InfoIcon,
	Loader2Icon,
	OctagonXIcon,
	TriangleAlertIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import type { ToasterProps } from "sonner";
import { Toaster as Sonner } from "sonner";

const TOAST_BUTTON =
	"h-9! rounded-md! px-3! text-ui! pointer-coarse:h-11! focus-ring! outline-ring!";

/**
 * Sonner styles these parts by attribute, outside any layer, and turns their
 * outlines off, so the overrides need `!`.
 *
 * A toast never takes focus by itself; Tab and Alt+T reach its buttons. Its list
 * is the live region, so do not announce a toast again.
 */
const EDITOR_TOAST = {
	toast:
		"cn-toast text-ui! border! border-border! shadow-overlay! focus-ring! outline-ring! dark:border-input-border!",
	// Sonner fixes this box at 16px, and the icon grows with the text.
	icon: "size-4!",
	actionButton: TOAST_BUTTON,
	cancelButton: TOAST_BUTTON,
	// In the row instead of on the corner, where it was 20px and half outside.
	closeButton:
		"static! order-last -my-2 -mr-2 size-9! shrink-0 transform-none! rounded-md! border-0! bg-transparent! text-muted-foreground! shadow-none! pointer-coarse:size-11! focus-ring! outline-ring! state-layer! hover:text-foreground! [&_svg]:size-4",
};

/**
 * Sonner gives focus back only when its last toast goes. While others are left,
 * closing the focused one would drop focus to the top of the page.
 */
function returnFocus(section: HTMLElement | null) {
	if (!section) return;
	let before: HTMLElement | null = null;
	/** The part of a toast that had focus last. */
	let last: Node | null = null;
	const onFocusIn = (event: FocusEvent) => {
		const target = event.target as Node;
		const from = event.relatedTarget;
		last = section.contains(target) ? target : null;
		if (last && from instanceof HTMLElement && !section.contains(from)) before = from;
	};
	const removed = new MutationObserver(() => {
		if (!last || last.isConnected || document.activeElement !== document.body) return;
		last = null;
		before?.focus({ preventScroll: true });
	});
	document.addEventListener("focusin", onFocusIn);
	removed.observe(section, { childList: true, subtree: true });
	return () => {
		document.removeEventListener("focusin", onFocusIn);
		removed.disconnect();
	};
}

/**
 * The editor's toasts: neutral surface, and only the icon takes the status
 * colour. `richColors` gives the tinted look that the public page keeps.
 */
const Toaster = ({ richColors = false, toastOptions, ...props }: ToasterProps) => {
	const { theme = "system" } = useTheme();
	const tone = (color: string) => (richColors ? "size-4" : `size-4 ${color}`);

	return (
		<Sonner
			ref={returnFocus}
			theme={theme as ToasterProps["theme"]}
			className="toaster group"
			richColors={richColors}
			closeButton={!richColors}
			icons={{
				success: <CircleCheckIcon className={tone("text-success")} />,
				info: <InfoIcon className={tone("text-info")} />,
				warning: <TriangleAlertIcon className={tone("text-warning")} />,
				error: <OctagonXIcon className={tone("text-destructive")} />,
				loading: <Loader2Icon className="size-4 animate-spin" />,
			}}
			style={
				{
					// Sonner sets a system font stack on the toaster; use the page's font.
					fontFamily: "inherit",
					"--normal-bg": "var(--popover)",
					"--normal-text": "var(--popover-foreground)",
					"--normal-border": "var(--border)",
					"--border-radius": "0.75rem",
				} as React.CSSProperties
			}
			toastOptions={{
				closeButtonAriaLabel: "Dismiss",
				classNames: richColors ? { toast: "cn-toast" } : EDITOR_TOAST,
				...toastOptions,
			}}
			{...props}
		/>
	);
};

export { Toaster };
