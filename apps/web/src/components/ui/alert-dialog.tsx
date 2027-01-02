"use client";

import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { refusesExit, useBusyLock } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const BusyContext = React.createContext(false);

/**
 * A yes or no question. Cancel is its way out, so it has no Close button, and a
 * click outside never closes it. Set `busy` while the request runs: Escape and
 * Cancel then do nothing for up to 20 seconds.
 */
function AlertDialog({
	busy = false,
	onOpenChange,
	...props
}: AlertDialogPrimitive.Root.Props & { busy?: boolean }) {
	const locked = useBusyLock(busy);
	return (
		<BusyContext.Provider value={locked}>
			<AlertDialogPrimitive.Root
				data-slot="alert-dialog"
				onOpenChange={(open, details) => {
					if (refusesExit(busy, locked, open, details.reason)) {
						details.cancel();
						return;
					}
					onOpenChange?.(open, details);
				}}
				{...props}
			/>
		</BusyContext.Provider>
	);
}

function AlertDialogTrigger({ ...props }: AlertDialogPrimitive.Trigger.Props) {
	return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;
}

function AlertDialogPortal({ ...props }: AlertDialogPrimitive.Portal.Props) {
	return <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />;
}

function AlertDialogOverlay({ className, ...props }: AlertDialogPrimitive.Backdrop.Props) {
	return (
		<AlertDialogPrimitive.Backdrop
			data-slot="alert-dialog-overlay"
			// Base UI leaves it out for a dialog opened inside another one.
			forceRender
			className={cn(
				"fixed inset-0 isolate z-50 bg-scrim duration-base ease-out data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 data-closed:duration-fast",
				className,
			)}
			{...props}
		/>
	);
}

/** As wide as DialogContent allows: 16px from each side of the window, whatever `size` or `max-w-*` says. */
function AlertDialogContent({
	className,
	size = "default",
	...props
}: AlertDialogPrimitive.Popup.Props & {
	size?: "default" | "sm";
}) {
	return (
		<AlertDialogPortal>
			<AlertDialogOverlay />
			<AlertDialogPrimitive.Popup
				data-slot="alert-dialog-content"
				data-size={size}
				className={cn(
					"group/alert-dialog-content fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] grid-cols-1 max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-[16px] text-ui text-popover-foreground shadow-modal focus-ring-inset sm:p-6 dark:border-input-border",
					size === "sm" ? "sm:max-w-sm" : "sm:max-w-md",
					// Centred in what the on-screen keyboard leaves free (useKeyboardInset).
					"in-data-keyboard:top-[calc((100dvh-var(--keyboard-inset,0px))/2)] in-data-keyboard:max-h-[calc(100dvh-var(--keyboard-inset,0px)-32px)]",
					// The hook measures in the next frame, so the new size must not animate.
					"transition-none duration-base ease-out data-open:animate-in data-open:fade-in-0 data-open:zoom-in-97 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-97 data-closed:duration-fast",
					className,
				)}
				{...props}
			/>
		</AlertDialogPortal>
	);
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-dialog-header"
			className={cn(
				"grid min-w-0 grid-rows-[auto_1fr] place-items-start gap-2 text-start has-data-[slot=alert-dialog-media]:grid-cols-[auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-4",
				className,
			)}
			{...props}
		/>
	);
}

/** Cancel first in the code, and long labels wrap on phones, as in DialogFooter. */
function AlertDialogFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-dialog-footer"
			className={cn(
				"flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end max-sm:*:[button]:h-auto max-sm:*:[button]:min-h-(--control-height) max-sm:*:[button]:py-1 max-sm:*:[button]:whitespace-normal",
				className,
			)}
			{...props}
		/>
	);
}

function AlertDialogMedia({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="alert-dialog-media"
			className={cn(
				"row-span-2 inline-flex size-10 items-center justify-center rounded-md bg-muted *:[svg:not([class*='size-'])]:size-6",
				className,
			)}
			{...props}
		/>
	);
}

function AlertDialogTitle({
	className,
	...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
	return (
		<AlertDialogPrimitive.Title
			data-slot="alert-dialog-title"
			className={cn("font-display text-heading text-balance", className)}
			{...props}
		/>
	);
}

function AlertDialogDescription({
	className,
	...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Description>) {
	return (
		<AlertDialogPrimitive.Description
			data-slot="alert-dialog-description"
			className={cn(
				"text-ui text-pretty text-muted-foreground *:[a]:text-accent-foreground *:[a]:underline *:[a]:underline-offset-4 *:[a]:hover:decoration-2",
				className,
			)}
			{...props}
		/>
	);
}

/** A label wider than the dialog wraps, such as with text at 200% on a phone. */
const WRAPS = "h-auto max-w-full min-h-(--control-height) py-1 whitespace-normal";

function AlertDialogAction({ className, ...props }: React.ComponentProps<typeof Button>) {
	return <Button data-slot="alert-dialog-action" className={cn(WRAPS, className)} {...props} />;
}

function AlertDialogCancel({
	className,
	variant = "outline",
	size = "default",
	disabled,
	...props
}: AlertDialogPrimitive.Close.Props &
	Pick<React.ComponentProps<typeof Button>, "variant" | "size">) {
	const locked = React.useContext(BusyContext);
	return (
		<AlertDialogPrimitive.Close
			data-slot="alert-dialog-cancel"
			className={cn(WRAPS, className)}
			disabled={disabled || locked}
			render={<Button variant={variant} size={size} />}
			{...props}
		/>
	);
}

export {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogMedia,
	AlertDialogOverlay,
	AlertDialogPortal,
	AlertDialogTitle,
	AlertDialogTrigger,
};
