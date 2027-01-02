"use client";

import * as React from "react";

import { fieldControl } from "@/components/ui/field-control";
import { cn } from "@/lib/utils";

/**
 * The minimum height always fits three lines: 80px at 14px text, 90px at the 16px
 * touch size. Phones may have no resize grip, so on touch the field also grows
 * with its text up to 20rem. `field-sizing` ignores `rows`, hence the variable.
 * An empty field keeps its minimum height, so a long placeholder cannot stretch it
 * and make it collapse on the first typed character.
 *
 * Chromium leaves out the scroll margin (index.css) when Tab reaches a textarea, so
 * the save bar could cover it. `scrollIntoView` applies it. The field stays put under
 * a press, and when the window itself gets focus back.
 */
function Textarea({
	className,
	rows = 2,
	style,
	onFocus,
	onBlur,
	...props
}: React.ComponentProps<"textarea">) {
	const windowLeft = React.useRef(false);
	return (
		<textarea
			data-slot="textarea"
			rows={rows}
			style={{ "--textarea-rows": rows, ...style } as React.CSSProperties}
			className={cn(
				fieldControl,
				"block min-h-22.5 resize-y py-2 leading-normal md:pointer-fine:min-h-20 [&[readonly]]:bg-muted",
				"pointer-coarse:field-sizing-content pointer-coarse:placeholder-shown:field-sizing-fixed pointer-coarse:max-h-80 pointer-coarse:min-h-[max(5.625rem,calc(var(--textarea-rows)*1lh+1.125rem))]",
				className,
			)}
			onFocus={(event) => {
				const field = event.currentTarget;
				if (!windowLeft.current && !field.matches(":active")) {
					field.scrollIntoView?.({ block: "nearest" });
				}
				windowLeft.current = false;
				onFocus?.(event);
			}}
			onBlur={(event) => {
				// The field is still the active element when only the window lost focus.
				windowLeft.current = document.activeElement === event.currentTarget;
				onBlur?.(event);
			}}
			{...props}
		/>
	);
}

export { Textarea };
