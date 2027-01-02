"use client";

import type * as React from "react";

import { cn } from "@/lib/utils";

/** 14px medium in the text colour, always. Selectable, so people can quote it. No icons. */
function Label({
	className,
	optional = false,
	as: Tag = "label",
	children,
	...props
}: React.ComponentProps<"label"> & {
	/** Adds "(optional)". */
	optional?: boolean;
	/** A group is named with `aria-labelledby`, so its label is a `span` and has no `htmlFor`. */
	as?: "label" | "span";
}) {
	return (
		<Tag
			data-slot="label"
			className={cn(
				"flex items-center gap-2 text-ui font-medium text-foreground peer-data-disabled:cursor-not-allowed",
				className,
			)}
			{...props}
		>
			{optional ? (
				<span>
					{children} <span className="font-normal text-muted-foreground">(optional)</span>
				</span>
			) : (
				children
			)}
		</Tag>
	);
}

export { Label };
