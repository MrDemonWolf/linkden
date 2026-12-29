"use client";

import { type ComponentProps, useEffect, useRef, useState } from "react";

/** The heading a table belongs to: the last one before it, or else the page title. */
function headingBefore(element: Element): string {
	for (let at: Element | null = element; at; at = at.parentElement) {
		for (let other = at.previousElementSibling; other; other = other.previousElementSibling) {
			if (/^H[1-4]$/.test(other.tagName)) return other.textContent?.trim() ?? "";
		}
	}
	return "";
}

/** A table that scrolls in its own box when it is too wide, so the page never does. */
export function TableBox(props: ComponentProps<"table">) {
	const box = useRef<HTMLDivElement>(null);
	// Set only while the table is cut off: a box that can't scroll needs no Tab stop.
	const [name, setName] = useState<string>();
	useEffect(() => {
		const element = box.current;
		if (!element) return;
		const measure = () =>
			setName(
				element.scrollWidth > element.clientWidth + 1
					? `Table: ${headingBefore(element) || "scrolls sideways"}`
					: undefined,
			);
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	return (
		<div
			ref={box}
			className="ld-table"
			{...(name ? { role: "region", tabIndex: 0, "aria-label": name } : {})}
		>
			{/* biome-ignore lint/a11y/noRedundantRoles: global.css changes the display of some tables, which can drop the role. */}
			<table {...props} role="table" />
		</div>
	);
}
