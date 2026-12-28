"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/utils";

interface CollapsibleSectionBaseProps {
	label: string;
	/** What is set inside, such as "Starts Jan 5". Part of the button. */
	summary?: string;
	defaultOpen?: boolean;
	/** Defer expensive children until first opened, then preserve their state. */
	lazyMount?: boolean;
	/** Drop the side and bottom padding when the parent (CardContent) already has the gutter. */
	flush?: boolean;
	/** @deprecated Control it with `open`. Opens the section when it turns true. */
	forceOpen?: boolean;
	children: React.ReactNode;
}

/**
 * With `open`, the parent holds the state, so `onOpenChange` has to be there too. A
 * group that can hold an error needs this: the form's `reveal` sets `open` to true
 * on every failed save.
 */
type CollapsibleSectionProps = CollapsibleSectionBaseProps &
	(
		| { open?: undefined; onOpenChange?: (open: boolean) => void }
		| { open: boolean | undefined; onOpenChange: ((open: boolean) => void) | undefined }
	);

export function CollapsibleSection({
	label,
	summary,
	defaultOpen = false,
	open,
	onOpenChange,
	lazyMount = false,
	flush = false,
	forceOpen = false,
	children,
}: CollapsibleSectionProps) {
	const contentId = useId();
	const [ownOpen, setOwnOpen] = useState(defaultOpen || forceOpen);
	const isOpen = open ?? ownOpen;

	const [wasForced, setWasForced] = useState(forceOpen);
	if (forceOpen !== wasForced) {
		setWasForced(forceOpen);
		if (forceOpen) setOwnOpen(true);
	}
	const [hasOpened, setHasOpened] = useState(isOpen);
	if (isOpen && !hasOpened) setHasOpened(true);

	return (
		<div className="border-t border-border">
			<button
				type="button"
				onClick={() => {
					setOwnOpen(!isOpen);
					onOpenChange?.(!isOpen);
				}}
				className={cn(
					// `state-layer` also tints what is open, which suits a menu button but not a heading.
					"flex min-h-10 w-full items-center justify-between gap-3 px-4 py-2 text-start text-ui font-medium text-foreground state-layer focus-ring-inset not-hover:not-active:bg-none pointer-coarse:min-h-11",
					// The label stays on the parent's gutter; the hover and focus area sits 8px outside it.
					flush && "-mx-2 w-[calc(100%+1rem)] rounded-md px-2",
				)}
				aria-expanded={isOpen}
				aria-controls={contentId}
			>
				<span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
					{label}
					{summary && (
						<>
							{" "}
							<span className="min-w-0 text-helper font-normal wrap-anywhere text-muted-foreground">
								{summary}
							</span>
						</>
					)}
				</span>
				<ChevronDown
					className={cn(
						"size-4 shrink-0 text-muted-foreground transition-transform duration-base",
						isOpen && "rotate-180",
					)}
					aria-hidden="true"
				/>
			</button>
			{/* Closed content stays mounted, so typed text and errors survive. `inert`
			    keeps its fields out of the tab order and the accessibility tree. */}
			<div
				id={contentId}
				inert={!isOpen}
				className={cn("grid", isOpen ? "grid-rows-[1fr]" : "invisible grid-rows-[0fr]")}
			>
				{/* The content bleeds 4px so this clip doesn't cut its focus rings. */}
				<div className={cn("overflow-hidden", flush && "-mx-1 -mb-1")}>
					<div className={cn("space-y-4 pt-1", flush ? "px-1 pb-1" : "px-4 pb-5")}>
						{!lazyMount || hasOpened ? children : null}
					</div>
				</div>
			</div>
		</div>
	);
}
