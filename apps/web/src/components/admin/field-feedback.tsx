"use client";

import { ArrowDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** `pinned` stays in view only where it leaves two thirds of the box for the text. */
const PIN_FROM = 3;

/**
 * Text that scrolls when it needs more room than its box has. Takes focus only
 * while it scrolls, so the keyboard can reach all of it. `className` is for the
 * frame, `boxClassName` for the box that scrolls.
 */
export function ScrollingText({
	className,
	boxClassName,
	pinned,
	isWhole = false,
	children,
	...name
}: {
	className?: string;
	boxClassName?: string;
	/** Comes after the text, and in a tall window stays at the bottom of the box. */
	pinned?: React.ReactNode;
	/** Something around this scrolls instead, so all of the text shows. */
	isWhole?: boolean;
	children: React.ReactNode;
	"aria-label"?: string;
	"aria-labelledby"?: string;
}) {
	const [scrolls, setScrolls] = useState(false);
	const [hasMore, setHasMore] = useState(false);
	const [isPinned, setIsPinned] = useState(false);
	const pin = useRef<HTMLDivElement>(null);
	const measure = (box: HTMLElement) => {
		setIsPinned(
			!!pin.current && !isWhole && box.clientHeight >= PIN_FROM * pin.current.offsetHeight,
		);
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
				<div>
					{children}
					{/* The same height pinned or not, or the two states would take turns. */}
					{pinned && (
						<div
							ref={pin}
							className={cn("bg-popover pt-6 pb-0.5", isPinned && "sticky -bottom-0.5")}
						>
							{/* The text is cut here, not at the end of the box. */}
							{isPinned && hasMore && <ScrollCue className="inset-x-0 top-0" />}
							{pinned}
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

/**
 * Inline validation message. Pair with `aria-invalid` + `aria-describedby={id}`
 * on the input.
 *
 * The message only appears once the error has been stable for a moment, so a
 * half-typed URL does not flash red on every keystroke; it clears immediately
 * when the value becomes valid. `role="status"` keeps screen-reader
 * announcements polite.
 *
 * @deprecated Use `error` on `FormField`, with `useVisibleErrors` for the timing.
 */
export function FieldError({
	id,
	error,
	delay = 700,
}: {
	id: string;
	error: string | null | undefined;
	delay?: number;
}) {
	const [shown, setShown] = useState<string | null>(null);
	useEffect(() => {
		if (!error) {
			setShown(null);
			return;
		}
		const t = setTimeout(() => setShown(error), delay);
		return () => clearTimeout(t);
	}, [error, delay]);
	if (!shown) return null;
	return (
		<p id={id} role="status" className="text-helper text-destructive">
			{shown}
		</p>
	);
}

/**
 * Live `n/max` counter that turns red past the limit.
 *
 * @deprecated Use `counter` on `FormField`.
 */
export function CharCount({ value, max }: { value: string; max: number }) {
	return (
		<p
			className={cn(
				"text-caption text-right tabular-nums",
				value.length > max ? "text-destructive" : "text-muted-foreground",
			)}
		>
			{value.length}/{max}
		</p>
	);
}
