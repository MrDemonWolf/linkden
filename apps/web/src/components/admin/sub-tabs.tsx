"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { tabTriggerClass } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export interface SubTab {
	href: Route;
	label: string;
}

/** How much of the strip an arrow covers. Px, so it does not grow with the text. */
export const ARROW_WIDTH = 44;
const FADE = `${ARROW_WIDTH}px`;
/** The arrow's own place, with no text behind it. */
const ARROW = "24px";

/** Fades only the side that has more tabs. */
export function fade({ before, after }: { before: boolean; after: boolean }) {
	if (!before && !after) return undefined;
	const start = before ? `transparent ${ARROW}, #000 ${FADE}` : "#000";
	const end = after ? `#000 calc(100% - ${FADE}), transparent calc(100% - ${ARROW})` : "#000";
	return `linear-gradient(to right, ${start}, ${end})`;
}

const currentTab = (strip: HTMLElement) => strip.querySelector('[aria-current="page"]');

/**
 * For a strip wider than the screen. Setting scrollLeft moves only the strip
 * (scrollIntoView could also move the page), and the browser clamps it to 0 when
 * everything fits.
 */
function centerTab(strip: HTMLElement, tab: Element | null) {
	if (!tab) return;
	const stripBox = strip.getBoundingClientRect();
	const tabBox = tab.getBoundingClientRect();
	strip.scrollLeft += tabBox.left + tabBox.width / 2 - (stripBox.left + stripBox.width / 2);
}

/** The ends that have more tabs, so the ends with an arrow. */
export const moreTabs = (strip: HTMLElement) => ({
	before: strip.scrollLeft > 1,
	after: strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1,
});

/** The whole tab is in the room: the strip without the arrows that show. */
function isInRoom(strip: HTMLElement, tab: Element) {
	const { before, after } = moreTabs(strip);
	const stripBox = strip.getBoundingClientRect();
	const tabBox = tab.getBoundingClientRect();
	return (
		tabBox.left >= stripBox.left + (before ? ARROW_WIDTH : 0) - 1 &&
		tabBox.right <= stripBox.right - (after ? ARROW_WIDTH : 0) + 1
	);
}

/**
 * Shows that there are more tabs, and brings them in. A pointer shortcut, so not a
 * Tab stop: with the keyboard and a screen reader every tab is a link already.
 */
export function MoreTabs({ side, onPress }: { side: "before" | "after"; onPress: () => void }) {
	const Icon = side === "before" ? ChevronLeft : ChevronRight;
	return (
		<button
			type="button"
			tabIndex={-1}
			aria-hidden="true"
			// Focus stays where it was.
			onMouseDown={(event) => event.preventDefault()}
			onClick={onPress}
			className={cn(
				"absolute inset-y-0 flex w-[44px] min-w-[44px]! items-center px-[4px] text-muted-foreground",
				side === "before" ? "start-0" : "end-0 justify-end",
			)}
		>
			<Icon className="size-[16px]" />
		</button>
	);
}

/**
 * The sections of one destination (`/admin/links` · `/admin/links/profile`): real
 * links styled as tabs, in one row that scrolls sideways and never wraps. The
 * longest matching href is the current one, so a destination root never outranks
 * its own child route. `useUnsavedChanges`' click guard covers these links for free.
 */
export function SubTabs({
	items,
	ariaLabel = "Sections",
	className,
}: {
	items: readonly SubTab[];
	ariaLabel?: string;
	className?: string;
}) {
	const pathname = usePathname();
	const current = items.reduce<SubTab | null>((best, item) => {
		const matches = pathname === item.href || pathname.startsWith(`${item.href}/`);
		return matches && (!best || item.href.length > best.href.length) ? item : best;
	}, null);

	const nav = useRef<HTMLElement>(null);
	const currentHref = current?.href;
	useLayoutEffect(() => {
		if (currentHref && nav.current) centerTab(nav.current, currentTab(nav.current));
	}, [currentHref]);

	const [before, setBefore] = useState(false);
	const [after, setAfter] = useState(false);
	useEffect(() => {
		const strip = nav.current;
		if (!strip) return;
		const measure = () => {
			const more = moreTabs(strip);
			setBefore(more.before);
			setAfter(more.after);
		};
		const onResize = () => {
			const tab = strip.querySelector(":focus-visible") ?? currentTab(strip);
			// A tab that still has its room stays where the reader left it.
			if (tab && !isInRoom(strip, tab)) centerTab(strip, tab);
			measure();
		};
		// The browser leaves a tab under the arrow, because it is inside the strip. Not on
		// a press: the link would move away before the click.
		const onFocus = ({ target }: FocusEvent) => {
			if (target instanceof Element && target.matches(":focus-visible")) centerTab(strip, target);
		};
		// Then the current tab has the room again. Not while the strip is pressed: where a
		// press moves no focus to the link, it would move away before the click.
		const onBlur = ({ relatedTarget }: FocusEvent) => {
			if (strip.contains(relatedTarget as Node | null) || strip.matches(":active")) return;
			centerTab(strip, currentTab(strip));
		};
		measure();
		strip.addEventListener("focusin", onFocus);
		strip.addEventListener("focusout", onBlur);
		strip.addEventListener("scroll", measure, { passive: true });
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onResize);
		observer?.observe(strip);
		// Text that grows makes the tabs wider, not the strip.
		for (const tab of strip.children) observer?.observe(tab);
		return () => {
			strip.removeEventListener("focusin", onFocus);
			strip.removeEventListener("focusout", onBlur);
			strip.removeEventListener("scroll", measure);
			observer?.disconnect();
		};
	}, []);

	const scrollStrip = (direction: 1 | -1) => {
		const strip = nav.current;
		if (strip) strip.scrollLeft += direction * strip.clientWidth * 0.75;
	};

	return (
		<div
			className={cn("@container relative -mx-4 border-b border-border sm:-mx-6 md:mx-0", className)}
		>
			<nav
				ref={nav}
				aria-label={ariaLabel}
				style={{ maskImage: fade({ before, after }) }}
				// The padding keeps a tab that is scrolled into view clear of the fade.
				className="-mb-px flex scroll-px-[44px] gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:px-6 md:px-0"
			>
				{items.map((item) => (
					<Link
						key={item.href}
						href={item.href}
						aria-current={item === current ? "page" : undefined}
						className={cn(
							tabTriggerClass,
							// Enlarged text wraps a name that is wider than the room between two arrows.
							"max-w-[calc(100cqw-88px)] text-center whitespace-normal",
						)}
					>
						{item.label}
					</Link>
				))}
			</nav>
			{before && <MoreTabs side="before" onPress={() => scrollStrip(-1)} />}
			{after && <MoreTabs side="after" onPress={() => scrollStrip(1)} />}
		</div>
	);
}
