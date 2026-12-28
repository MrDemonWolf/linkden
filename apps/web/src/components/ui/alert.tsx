import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const alertVariants = cva(
	// The status colour is set on the box; the title and icon inherit it and the
	// body returns to the text colour. Padding and gap are in px, so large text gets the room.
	"group/alert relative grid w-full gap-0.5 rounded-lg border p-[12px] text-start text-helper has-data-[slot=alert-action]:pe-20 has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-[8px] *:[svg]:row-span-2 *:[svg]:mt-px *:[svg]:text-current *:[svg:not([class*='size-'])]:size-4",
	{
		variants: {
			variant: {
				default: "border-border bg-card text-card-foreground",
				info: "border-info-border bg-info-subtle text-info",
				success: "border-success-border bg-success-subtle text-success",
				warning: "border-warning-border bg-warning-subtle text-warning",
				destructive: "border-destructive-border bg-destructive-subtle text-destructive",
			},
		},
		defaultVariants: {
			variant: "default",
		},
	},
);

/**
 * A callout, not a live region. Most alerts arrive with the page, and a default
 * `role="alert"` would interrupt the screen reader each time. Pass `role="alert"`
 * only when the callout appears because of something the person just did.
 */
function Alert({
	className,
	variant,
	...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
	return <div data-slot="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-title"
			className={cn(
				"min-w-0 text-ui font-medium group-has-[>svg]/alert:col-start-2 [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_a]:hover:decoration-2",
				className,
			)}
			{...props}
		/>
	);
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-description"
			className={cn(
				"min-w-0 text-helper text-pretty text-foreground group-has-[>svg]/alert:col-start-2 [&_a]:underline [&_a]:underline-offset-4 [&_a]:hover:decoration-2 [&_p:not(:last-child)]:mb-2",
				className,
			)}
			{...props}
		/>
	);
}

function AlertAction({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-action"
			className={cn("absolute end-1.5 top-1.5", className)}
			{...props}
		/>
	);
}

export { Alert, AlertAction, AlertDescription, AlertTitle };
