"use client";

import { Input as InputPrimitive } from "@base-ui/react/input";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";
import { Button } from "@/components/ui/button";
import { fieldFrame } from "@/components/ui/field-control";
import { cn } from "@/lib/utils";

/**
 * One bordered field made of parts. The group draws the border, focus, hover,
 * invalid and disabled looks of `fieldControl`; the control inside has none.
 */
function InputGroup({
	className,
	size = "default",
	onClick,
	...props
}: React.ComponentProps<"div"> & {
	/** `lg` is 44px everywhere: sign-in and setup. */
	size?: "default" | "lg";
}) {
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a press on the frame lands in the field, as on a plain input's border; the keyboard reaches the field itself
		<div
			data-slot="input-group"
			onClick={(e) => {
				if (e.target === e.currentTarget) {
					e.currentTarget.querySelector<HTMLElement>("[data-slot=input-group-control]")?.focus();
				}
				onClick?.(e);
			}}
			className={cn(
				"group/input-group relative flex items-center",
				fieldFrame,
				size === "lg" ? "h-11" : "h-(--control-height)",
				"has-[[data-slot=input-group-control]:focus-visible]:outline-2 has-[[data-slot=input-group-control]:focus-visible]:outline-offset-2 has-[[data-slot=input-group-control]:focus-visible]:outline-solid",
				"has-[[data-slot][aria-invalid=true]]:border-destructive has-[[data-slot][aria-invalid=true]]:shadow-[inset_0_0_0_1px_var(--destructive)]",
				"has-[[data-slot=input-group-control]:disabled]:cursor-not-allowed has-[[data-slot=input-group-control]:disabled]:border-border has-[[data-slot=input-group-control]:disabled]:bg-muted has-[[data-slot=input-group-control][readonly]]:bg-muted",
				"has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5",
				className,
			)}
			{...props}
		/>
	);
}

const inputGroupAddonVariants = cva(
	"flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-ui text-muted-foreground select-none [&>svg:not([class*='size-'])]:size-4",
	{
		variants: {
			align: {
				"inline-start": "order-first pl-3 has-[>button]:py-0 has-[>button]:pl-px",
				"inline-end": "order-last pr-3 has-[>button]:py-0 has-[>button]:pr-px",
				"block-start": "order-first w-full justify-start px-3 pt-2 [.border-b]:pb-2",
				"block-end": "order-last w-full justify-start px-3 pb-2 [.border-t]:pt-2",
			},
		},
		defaultVariants: {
			align: "inline-start",
		},
	},
);

function InputGroupAddon({
	className,
	align = "inline-start",
	...props
}: React.ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a click on the prefix lands in the field, as it would on a label; the keyboard reaches the field itself
		<div
			data-slot="input-group-addon"
			data-align={align}
			className={cn(inputGroupAddonVariants({ align }), className)}
			onClick={(e) => {
				if ((e.target as HTMLElement).closest("button")) {
					return;
				}
				e.currentTarget.parentElement
					?.querySelector<HTMLElement>("[data-slot=input-group-control]")
					?.focus();
			}}
			{...props}
		/>
	);
}

// 32px with a mouse, so it sits inside a 36px group; 44px on touch.
const inputGroupButtonVariants = cva(
	"h-(--control-height-compact) rounded-[calc(var(--radius-md)-2px)] text-muted-foreground hover:text-foreground focus-ring-inset active:not-aria-[haspopup]:not-disabled:not-aria-disabled:translate-y-0",
	{
		variants: {
			size: {
				xs: "gap-1 px-2",
				sm: "gap-1 px-2.5",
				"icon-xs": "w-(--control-height-compact) p-0",
				"icon-sm": "w-(--control-height-compact) p-0",
			},
		},
		defaultVariants: {
			size: "xs",
		},
	},
);

function InputGroupButton({
	className,
	type = "button",
	variant = "ghost",
	size = "xs",
	...props
}: Omit<React.ComponentProps<typeof Button>, "size" | "type"> &
	VariantProps<typeof inputGroupButtonVariants> & {
		type?: "button" | "submit" | "reset";
	}) {
	return (
		<Button
			type={type}
			data-size={size}
			variant={variant}
			className={cn(inputGroupButtonVariants({ size }), className)}
			{...props}
		/>
	);
}

function InputGroupText({ className, ...props }: React.ComponentProps<"span">) {
	return (
		<span
			className={cn(
				"flex items-center gap-2 text-ui text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
				className,
			)}
			{...props}
		/>
	);
}

/** The group draws every state, so the control has no border, fill or outline of its own. */
const bareControl =
	"min-w-0 flex-1 bg-transparent px-3 text-[length:var(--field-font-size)] text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:text-muted-foreground";

function InputGroupInput({ className, ...props }: React.ComponentProps<"input">) {
	return (
		<InputPrimitive
			data-slot="input-group-control"
			className={cn(bareControl, "h-full", className)}
			{...props}
		/>
	);
}

export { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText };
