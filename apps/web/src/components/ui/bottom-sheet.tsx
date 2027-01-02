"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { refusesExit, useBusyLock } from "@/components/ui/dialog";
import { LG_QUERY } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

const BREAKPOINT_QUERY = {
	md: "(min-width: 768px)",
	lg: LG_QUERY,
} as const;

interface BottomSheetBaseProps
	extends Pick<DialogPrimitive.Popup.Props, "initialFocus" | "finalFocus"> {
	open: boolean;
	/** `reason` is Base UI's word for what closed it, such as "escape-key". */
	onOpenChange: (open: boolean, reason?: string) => void;
	/**
	 * Visible header title, with a Close button beside it. Omit it when the consumer
	 * draws its own header, which must hold a button named Close.
	 */
	title?: string;
	/** Accessible name for the dialog when no visible title is rendered. */
	ariaLabel?: string;
	/** A request is running: outside presses, Escape and Close do nothing for up to 20 seconds. */
	busy?: boolean;
	/** Hide the sheet at and above this breakpoint (for mobile-only sheets). */
	breakpoint?: "md" | "lg";
	/** Extra classes for the sheet panel (e.g. a fixed height). */
	className?: string;
	/**
	 * Wrap children in a scroll container (default). Disable when the child manages
	 * its own layout and scroll; it then needs `relative`, `overscroll-contain`
	 * and `pb-[env(safe-area-inset-bottom)]` on its own scroller. Without `relative`,
	 * `sr-only` text in it makes the whole panel scroll to a blank area.
	 */
	scrollBody?: boolean;
	children: React.ReactNode;
}

/** One name is required. */
type BottomSheetProps = BottomSheetBaseProps & ({ title: string } | { ariaLabel: string });

/**
 * Bottom sheet built on Base UI Dialog: focus trap, focus restore, Escape and
 * scroll lock come from the primitive. While the on-screen keyboard is open
 * (`data-keyboard` on <html>, set by `useKeyboardInset`) it sits on top of it.
 * Only its body scrolls; when the header leaves the body under 96px, the whole
 * panel scrolls.
 */
export function BottomSheet({
	open,
	onOpenChange,
	title,
	ariaLabel,
	busy = false,
	breakpoint,
	className,
	scrollBody = true,
	initialFocus,
	finalFocus,
	children,
}: BottomSheetProps) {
	const locked = useBusyLock(busy);
	const hidden = breakpoint === "md" ? "md:hidden" : breakpoint === "lg" ? "lg:hidden" : "";

	// The breakpoint classes only CSS-hide the panel, but the Base UI Dialog
	// stays open and modal (scroll lock, focus trap, aria-hidden on the page).
	// Actually close it when the viewport grows past the breakpoint.
	useEffect(() => {
		if (!breakpoint || !open) return;
		const mq = window.matchMedia(BREAKPOINT_QUERY[breakpoint]);
		if (mq.matches) {
			onOpenChange(false);
			return;
		}
		const onMatch = (e: MediaQueryListEvent) => {
			if (e.matches) onOpenChange(false);
		};
		mq.addEventListener("change", onMatch);
		return () => mq.removeEventListener("change", onMatch);
	}, [breakpoint, open, onOpenChange]);

	return (
		<DialogPrimitive.Root
			open={open}
			onOpenChange={(next, details) => {
				if (refusesExit(busy, locked, next, details.reason)) {
					details.cancel();
					return;
				}
				onOpenChange(next, details.reason);
			}}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop
					className={cn(
						"fixed inset-0 z-50 bg-scrim transition-opacity duration-slow ease-out data-ending-style:opacity-0 data-ending-style:duration-base data-starting-style:opacity-0",
						hidden,
					)}
				/>
				<DialogPrimitive.Popup
					data-slot="bottom-sheet"
					aria-label={title ? undefined : ariaLabel}
					initialFocus={initialFocus}
					finalFocus={finalFocus}
					className={cn(
						"fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col overflow-y-auto overscroll-contain rounded-t-lg border-t border-border bg-popover text-popover-foreground shadow-modal focus-ring-inset dark:border-input-border",
						"in-data-keyboard:bottom-(--keyboard-inset,0px) in-data-keyboard:max-h-[calc(100dvh-var(--keyboard-inset,0px)-8px)]",
						"transition-[translate] duration-slow ease-drawer data-ending-style:translate-y-full data-ending-style:duration-base data-starting-style:translate-y-full",
						hidden,
						className,
					)}
				>
					{title && (
						<div className="flex shrink-0 items-center justify-between gap-2 border-b border-border py-1 ps-4 pe-2">
							<DialogPrimitive.Title className="min-w-0 font-display text-heading">
								{title}
							</DialogPrimitive.Title>
							<DialogPrimitive.Close
								disabled={locked}
								render={<Button variant="ghost" size="icon" />}
								aria-label="Close"
							>
								<X aria-hidden="true" />
							</DialogPrimitive.Close>
						</div>
					)}
					{scrollBody ? (
						<div className="relative min-h-24 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
							{children}
						</div>
					) : (
						children
					)}
				</DialogPrimitive.Popup>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}
