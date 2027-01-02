"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** How long a running request may hold a dialog shut. */
const BUSY_LOCK_MS = 20_000;

/**
 * True while `busy`, for 20 seconds at most: a request that never answers must
 * not trap anyone. Shared by Dialog, AlertDialog, Sheet and BottomSheet.
 */
function useBusyLock(busy: boolean): boolean {
	const [expired, setExpired] = React.useState(false);
	React.useEffect(() => {
		if (!busy) return;
		const timer = setTimeout(() => setExpired(true), BUSY_LOCK_MS);
		return () => {
			clearTimeout(timer);
			setExpired(false);
		};
	}, [busy]);
	return busy && !expired;
}

/**
 * Whether a busy dialog refuses this way out. After the lock ends Escape, Close
 * and Cancel work again; a click outside stays blocked until the request ends.
 */
function refusesExit(busy: boolean, locked: boolean, open: boolean, reason: string): boolean {
	return !open && (locked || (busy && reason === "outside-press"));
}

const BusyContext = React.createContext(false);

/**
 * Set `disablePointerDismissal` on a dialog that holds typed work, so a click
 * outside does not throw it away. Set `busy` while its request runs: Escape, the
 * close button and outside clicks then do nothing for up to 20 seconds.
 *
 * A dialog that shows something once, such as backup codes: cancel every
 * `onOpenChange` until the person confirms, and pass `showCloseButton={false}`.
 */
function Dialog({
	busy = false,
	onOpenChange,
	...props
}: DialogPrimitive.Root.Props & { busy?: boolean }) {
	const locked = useBusyLock(busy);
	return (
		<BusyContext.Provider value={locked}>
			<DialogPrimitive.Root
				data-slot="dialog"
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

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
	return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
	return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ disabled, ...props }: DialogPrimitive.Close.Props) {
	const locked = React.useContext(BusyContext);
	return (
		<DialogPrimitive.Close data-slot="dialog-close" disabled={disabled || locked} {...props} />
	);
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
	return (
		<DialogPrimitive.Backdrop
			data-slot="dialog-overlay"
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

/**
 * Width: the window less a 16px gutter each side, whatever `max-w-*` a caller
 * sets, in px so that large text gets the room; `sm` and up default to
 * `max-w-md`. The one column never grows past the dialog, so its content wraps.
 * Widen a dialog with `sm:max-w-*` so `cn` replaces that default; a bare
 * `max-w-*` only narrows it on phones and leaves `sm:max-w-md` in force.
 * `--dialog-pad` repeats the padding, for the place of the close button.
 */
function DialogContent({
	className,
	children,
	showCloseButton = true,
	container,
	...props
}: DialogPrimitive.Popup.Props & {
	showCloseButton?: boolean;
	/** Where the dialog is put. Only the public page sets it; the default is `<body>`. */
	container?: DialogPrimitive.Portal.Props["container"];
}) {
	const locked = React.useContext(BusyContext);
	return (
		<DialogPortal container={container}>
			<DialogOverlay />
			<DialogPrimitive.Popup
				data-slot="dialog-content"
				className={cn(
					"fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] grid-cols-1 max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-[16px] text-ui text-popover-foreground shadow-modal focus-ring-inset [--dialog-pad:16px] sm:max-w-md sm:p-6 sm:[--dialog-pad:1.5rem] dark:border-input-border",
					// Centred in what the on-screen keyboard leaves free (useKeyboardInset).
					"in-data-keyboard:top-[calc((100dvh-var(--keyboard-inset,0px))/2)] in-data-keyboard:max-h-[calc(100dvh-var(--keyboard-inset,0px)-32px)]",
					// The hook measures in the next frame, so the new size must not animate.
					"transition-none duration-base ease-out data-open:animate-in data-open:fade-in-0 data-open:zoom-in-97 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-97 data-closed:duration-fast",
					className,
				)}
				{...props}
			>
				{children}
				{showCloseButton && (
					<DialogPrimitive.Close
						data-slot="dialog-close"
						disabled={locked}
						render={
							<Button
								variant="ghost"
								// The cross (16px) sits on the title's first line (24px) and ends where the content ends.
								// Never nearer than 4px to an edge, which would cut its focus ring: large text makes
								// the button bigger than the padding.
								className="absolute end-[max(4px,calc(var(--dialog-pad)_+_0.5rem_-_var(--control-height)_/_2))] top-[max(4px,calc(var(--dialog-pad)_+_0.75rem_-_var(--control-height)_/_2))]"
								size="icon"
							/>
						}
					>
						<XIcon aria-hidden="true" />
						<span className="sr-only">Close</span>
					</DialogPrimitive.Close>
				)}
			</DialogPrimitive.Popup>
		</DialogPortal>
	);
}

/** Leaves room for the close button at the end of the title's line. */
function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="dialog-header"
			className={cn("flex min-w-0 flex-col gap-2 pe-10 text-start", className)}
			{...props}
		/>
	);
}

/**
 * Cancel first in the code. Phones stack the buttons at full width in that order;
 * from `sm` they sit on the right, on a second line when they don't fit on one. On
 * phones a long label wraps, so large text never makes the dialog scroll sideways.
 */
function DialogFooter({
	className,
	showCloseButton = false,
	children,
	...props
}: React.ComponentProps<"div"> & {
	showCloseButton?: boolean;
}) {
	return (
		<div
			data-slot="dialog-footer"
			className={cn(
				"flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end max-sm:*:[button]:h-auto max-sm:*:[button]:min-h-(--control-height) max-sm:*:[button]:py-1 max-sm:*:[button]:whitespace-normal",
				className,
			)}
			{...props}
		>
			{children}
			{showCloseButton && <DialogClose render={<Button variant="outline" />}>Close</DialogClose>}
		</div>
	);
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
	return (
		<DialogPrimitive.Title
			data-slot="dialog-title"
			className={cn("font-display text-heading text-balance", className)}
			{...props}
		/>
	);
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
	return (
		<DialogPrimitive.Description
			data-slot="dialog-description"
			className={cn(
				"text-ui text-pretty text-muted-foreground *:[a]:text-accent-foreground *:[a]:underline *:[a]:underline-offset-4 *:[a]:hover:decoration-2",
				className,
			)}
			{...props}
		/>
	);
}

export {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogOverlay,
	DialogPortal,
	DialogTitle,
	DialogTrigger,
	refusesExit,
	useBusyLock,
};
