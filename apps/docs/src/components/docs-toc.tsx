"use client";

import { useActiveAnchor } from "fumadocs-core/toc";
import { TOCItems } from "fumadocs-ui/components/toc/default";
import { TOCScrollArea, useTOCItems } from "fumadocs-ui/components/toc/index";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "fumadocs-ui/components/ui/collapsible";
import { useTreePath } from "fumadocs-ui/contexts/tree";
import { ChevronDown, Text } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const LABEL = "col-start-1 row-start-1 my-auto truncate transition-[opacity,translate,color]";

/**
 * The "On this page" bar under the header, below 1280px. It lies over the article, so unlike the one
 * of Fumadocs it closes when the focus leaves it, on Escape and when a heading is chosen.
 */
export function DocsToc() {
	const [open, setOpen] = useState(false);
	const box = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const items = useTOCItems();
	const active = useActiveAnchor();
	const page = useTreePath().at(-1)?.name;
	const selected = items.findIndex((item) => item.url.slice(1) === active);
	const showSection = selected !== -1 && !open;

	useEffect(() => {
		if (!open) return;
		const onClick = (event: MouseEvent) => {
			const target = event.target as Element;
			if (!box.current?.contains(target) || target.closest("a")) setOpen(false);
		};
		window.addEventListener("click", onClick);
		return () => window.removeEventListener("click", onClick);
	}, [open]);

	return (
		<Collapsible
			ref={box}
			open={open}
			onOpenChange={setOpen}
			data-toc-popover=""
			className="sticky top-(--fd-docs-row-2) z-10 h-(--fd-toc-popover-height) [grid-area:toc-popover] xl:hidden max-xl:layout:[--fd-toc-popover-height:--spacing(10)]"
			onBlur={(event) => {
				const next = event.relatedTarget;
				if (next && !event.currentTarget.contains(next)) setOpen(false);
			}}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || !open) return;
				setOpen(false);
				trigger.current?.focus();
			}}
		>
			<nav aria-label="On this page" className={open ? "border-b shadow-lg" : "border-b"}>
				<CollapsibleTrigger
					ref={trigger}
					data-toc-popover-trigger=""
					className="flex h-10 w-full items-center gap-2.5 px-4 py-2.5 text-start text-sm text-fd-muted-foreground md:px-6 [&_svg]:size-4"
				>
					<svg
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth={2}
						aria-hidden="true"
						className={open ? "shrink-0 text-fd-primary" : "shrink-0"}
					>
						<circle cx={12} cy={12} r={11} className="stroke-current/25" />
						<circle
							cx={12}
							cy={12}
							r={11}
							pathLength={1}
							strokeDasharray={1}
							strokeDashoffset={1 - (selected + 1) / Math.max(1, items.length)}
							strokeLinecap="round"
							transform="rotate(-90 12 12)"
							className="transition-all"
						/>
					</svg>
					<span className="sr-only">On this page: </span>
					<span className="grid flex-1">
						<span
							aria-hidden={showSection}
							className={`${LABEL} ${open ? "text-fd-foreground" : ""} ${showSection ? "-translate-y-full opacity-0" : ""}`}
						>
							{page}
						</span>
						<span
							aria-hidden={!showSection}
							className={`${LABEL} ${showSection ? "" : "translate-y-full opacity-0"}`}
						>
							{items[selected]?.title}
						</span>
					</span>
					<ChevronDown
						aria-hidden="true"
						className={`mx-0.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
					/>
				</CollapsibleTrigger>
				<CollapsibleContent
					data-toc-popover-content=""
					className="flex max-h-[50vh] flex-col px-4 md:px-6"
				>
					<TOCScrollArea>
						<TOCItems />
					</TOCScrollArea>
				</CollapsibleContent>
			</nav>
		</Collapsible>
	);
}

/** The list beside the article, from 1280px: the one of Fumadocs, as a navigation landmark. */
export function DocsTocAside() {
	return (
		<nav
			id="nd-toc"
			aria-labelledby="toc-title"
			className="sticky top-(--fd-docs-row-3) flex h-[calc(var(--fd-docs-height)-var(--fd-docs-row-3))] w-(--fd-toc-width) flex-col pe-4 pt-12 pb-2 [grid-area:toc] max-xl:hidden xl:layout:[--fd-toc-width:268px]"
		>
			<h3
				id="toc-title"
				className="inline-flex items-center gap-1.5 text-sm text-fd-muted-foreground"
			>
				<Text aria-hidden="true" className="size-4" />
				On this page
			</h3>
			<TOCScrollArea>
				<TOCItems />
			</TOCScrollArea>
		</nav>
	);
}
