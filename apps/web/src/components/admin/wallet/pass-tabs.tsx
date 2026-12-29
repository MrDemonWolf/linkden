"use client";

import {
	CircleAlert,
	Image as ImageIcon,
	LayoutList,
	type LucideIcon,
	MapPin,
	PaintBucket,
	Palette,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ARROW_WIDTH, fade, MoreTabs, moreTabs } from "../sub-tabs";
import type { WalletTab } from "./wallet-validation";

const TABS: ReadonlyArray<{ value: WalletTab; label: string; icon: LucideIcon }> = [
	{ value: "details", label: "Details", icon: LayoutList },
	{ value: "images", label: "Images", icon: ImageIcon },
	{ value: "when", label: "When to show", icon: MapPin },
	{ value: "colors", label: "Colors", icon: Palette },
	{ value: "background", label: "Background", icon: PaintBucket },
];

/** With very large text a tab needs the room of the arrows, so the strip has only its fade. */
const hasRoomForArrows = (strip: HTMLElement) =>
	[...strip.children].every(
		(tab) => (tab as HTMLElement).offsetWidth + 2 * ARROW_WIDTH <= strip.clientWidth,
	);

/** The tabs of the pass design. A tab that hides a wrong field says so. */
export function PassTabs({
	active,
	invalid,
}: {
	active: WalletTab;
	/** Tabs with an error that shows now. */
	invalid: ReadonlySet<WalletTab>;
}) {
	const list = useRef<HTMLDivElement>(null);
	const [before, setBefore] = useState(false);
	const [after, setAfter] = useState(false);
	const [hasArrows, setHasArrows] = useState(false);
	const measure = useCallback(() => {
		const el = list.current;
		if (!el) return;
		const more = moreTabs(el);
		setBefore(more.before);
		setAfter(more.after);
		setHasArrows(hasRoomForArrows(el));
	}, []);
	// An error can open a tab that is out of view. Not scrollIntoView: that would also move the
	// page away from the field that takes focus.
	const reveal = useCallback(() => {
		const el = list.current;
		const tab = el?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
		if (!el || !tab) return;
		const edge = hasRoomForArrows(el) ? ARROW_WIDTH : 24;
		// A tab that needs the room gives up the gap before it.
		const gap = Math.max(0, Math.min(edge, el.clientWidth - edge - tab.offsetWidth));
		const start = tab.offsetLeft - gap;
		const end = tab.offsetLeft + tab.offsetWidth + edge;
		if (start < el.scrollLeft) el.scrollLeft = Math.max(0, start);
		else if (end > el.scrollLeft + el.clientWidth) el.scrollLeft = end - el.clientWidth;
		measure();
	}, [measure]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once another tab is selected
	useEffect(reveal, [active, reveal]);
	useEffect(() => {
		const el = list.current;
		if (!el || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(reveal);
		observer.observe(el);
		// Text that grows makes the tabs wider, not the strip.
		for (const tab of el.children) observer.observe(tab);
		return () => observer.disconnect();
	}, [reveal]);

	const scrollStrip = (direction: 1 | -1) => {
		const el = list.current;
		if (el) el.scrollLeft += direction * el.clientWidth * 0.75;
	};
	const endFade = after
		? "linear-gradient(to right, #000 calc(100% - 24px), transparent)"
		: undefined;

	return (
		<div className="relative @container/pass-tabs">
			<TabsList
				ref={list}
				aria-label="Pass design"
				onScroll={measure}
				// The padding keeps a tab reached by arrow keys clear of the fade.
				className={
					hasArrows ? "scroll-px-[44px]" : "scroll-px-6 @max-[15rem]/pass-tabs:scroll-ps-0"
				}
				style={{ maskImage: hasArrows ? fade({ before, after }) : endFade }}
			>
				{TABS.map(({ value, label, icon: Icon }) => {
					const hasErrors = value !== active && invalid.has(value);
					return (
						<TabsTrigger
							key={value}
							value={value}
							// Large text on a small screen: a name wraps, so the whole tab fits beside the fade.
							className="@max-[15rem]/pass-tabs:max-w-[calc(100cqi-24px)] @max-[15rem]/pass-tabs:flex-wrap @max-[15rem]/pass-tabs:px-[6px] @max-[15rem]/pass-tabs:whitespace-normal"
						>
							{hasErrors ? (
								<CircleAlert className="size-4 text-destructive" aria-hidden="true" />
							) : (
								// On a phone the words need the room: a fourth tab comes into view without icons.
								<Icon className="size-4 max-sm:hidden" aria-hidden="true" />
							)}
							{label} {hasErrors && <span className="sr-only">has errors</span>}
						</TabsTrigger>
					);
				})}
			</TabsList>
			{hasArrows && before && <MoreTabs side="before" onPress={() => scrollStrip(-1)} />}
			{hasArrows && after && <MoreTabs side="after" onPress={() => scrollStrip(1)} />}
		</div>
	);
}
