"use client";

import { ArrowDown } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** `pinned` stays in view where it leaves half of the box for the text. */
const PIN_FROM = 2;
/** With `pinnedNote`, both stay where they leave two thirds. */
const PIN_BOTH_FROM = 3;

/**
 * Text that scrolls when it needs more room than its box has. Takes focus only
 * while it scrolls, so the keyboard can reach all of it. `className` is for the
 * frame, `boxClassName` for the box that scrolls.
 */
export function ScrollingText({
	className,
	boxClassName,
	pinned,
	pinnedNote,
	isWhole = false,
	children,
	...name
}: {
	className?: string;
	boxClassName?: string;
	/** Comes after the text, and stays at the bottom of the box where there is room. */
	pinned?: React.ReactNode;
	/** Comes under `pinned`. In a shorter box it scrolls with the text. */
	pinnedNote?: React.ReactNode;
	/** Something around this scrolls instead, so all of the text shows. */
	isWhole?: boolean;
	children: React.ReactNode;
	"aria-label"?: string;
	"aria-labelledby"?: string;
}) {
	const [scrolls, setScrolls] = useState(false);
	const [hasMore, setHasMore] = useState(false);
	const [isPinned, setIsPinned] = useState(false);
	/** The height of the pinned note, which `pinned` stays above. 0 while the note scrolls. */
	const [noteHeight, setNoteHeight] = useState(0);
	const pin = useRef<HTMLDivElement>(null);
	const note = useRef<HTMLDivElement>(null);
	const measure = (box: HTMLElement) => {
		const pinHeight = pin.current?.offsetHeight ?? 0;
		const under = note.current?.offsetHeight ?? 0;
		const room = isWhole ? 0 : box.clientHeight;
		setIsPinned(pinHeight > 0 && room >= PIN_FROM * pinHeight);
		setNoteHeight(room >= PIN_BOTH_FROM * (pinHeight + under) ? under : 0);
		setScrolls(!isWhole && box.scrollHeight > box.clientHeight + 1);
		setHasMore(!isWhole && box.scrollHeight - box.scrollTop - box.clientHeight > 4);
	};
	const watch = (box: HTMLDivElement | null) => {
		if (!box || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(() => measure(box));
		observer.observe(box);
		// Text that grows inside a box that is already as tall as it can be.
		if (box.firstElementChild) observer.observe(box.firstElementChild);
		return () => observer.disconnect();
	};
	return (
		<div
			data-scrolling-text=""
			className={cn("relative flex flex-col", scrolls && "mb-2", className)}
		>
			<div
				ref={watch}
				onScroll={(event) => measure(event.currentTarget)}
				className={cn(
					"wrap-anywhere",
					!isWhole && "min-h-0 flex-auto overflow-y-auto overscroll-contain focus-ring-inset",
					boxClassName,
				)}
				{...(scrolls && { role: "region", tabIndex: 0, ...name })}
			>
				<div data-scrolling-content="">
					{children}
					{/* The same height pinned or not, or the two states would take turns. */}
					{pinned && (
						<div
							ref={pin}
							className={cn("bg-popover pt-6 pb-1.5", isPinned && "sticky")}
							// The box's own padding is 2px, which the lowest part covers.
							style={isPinned ? { bottom: noteHeight - 2 } : undefined}
						>
							{/* The text is cut here, not at the end of the box. */}
							{isPinned && hasMore && <ScrollCue className="inset-x-0 top-0" />}
							{pinned}
						</div>
					)}
					{pinnedNote && (
						<div
							ref={note}
							className={cn("bg-popover py-0.5", noteHeight > 0 && "sticky -bottom-0.5")}
						>
							{pinnedNote}
						</div>
					)}
				</div>
			</div>
			{/* In the gap below, which is wider for as long as the box scrolls, so nothing moves when it comes or goes. */}
			{hasMore && !isPinned && <ScrollCue className="inset-x-1 top-full" />}
		</div>
	);
}

/** The line that says more is below. Hidden from screen readers, which read on by themselves. */
export function ScrollCue({ className }: { className?: string }) {
	return (
		<p
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute flex items-center justify-center gap-1 border-t border-input-border text-caption leading-3.5 whitespace-nowrap text-muted-foreground",
				className,
			)}
		>
			<ArrowDown className="size-3 shrink-0" />
			Scroll for more
		</p>
	);
}
