"use client";

import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { XIcon } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { refusesExit, useBusyLock } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const BusyContext = React.createContext(false);

/**
 * A panel from the side. For a new screen below 1024px use BottomSheet instead.
 * Set `busy` while its request runs, as on Dialog.
 */
function Sheet({
	busy = false,
	onOpenChange,
	...props
}: SheetPrimitive.Root.Props & { busy?: boolean }) {
	const locked = useBusyLock(busy);
	return (
		<BusyContext.Provider value={locked}>
			<SheetPrimitive.Root
				data-slot="sheet"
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

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
	return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ disabled, ...props }: SheetPrimitive.Close.Props) {
	const locked = React.useContext(BusyContext);
	return <SheetPrimitive.Close data-slot="sheet-close" disabled={disabled || locked} {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
	return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
	return (
		<SheetPrimitive.Backdrop
			data-slot="sheet-overlay"
			className={cn(
				"fixed inset-0 z-50 bg-scrim transition-opacity duration-slow ease-out data-ending-style:opacity-0 data-ending-style:duration-base data-starting-style:opacity-0",
				className,
			)}
			{...props}
		/>
	);
}

/** Where each side sits, the edge it shows, and the safe areas it touches. */
const SIDES = {
	top: "inset-x-0 top-0 max-h-dvh border-b pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] data-ending-style:-translate-y-10 data-starting-style:-translate-y-10",
	bottom:
		"inset-x-0 bottom-0 max-h-dvh border-t pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] data-ending-style:translate-y-10 data-starting-style:translate-y-10",
	left: "inset-y-0 left-0 h-full w-3/4 max-w-sm border-r pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] data-ending-style:-translate-x-10 data-starting-style:-translate-x-10",
	right:
		"inset-y-0 right-0 h-full w-3/4 max-w-sm border-l pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] data-ending-style:translate-x-10 data-starting-style:translate-x-10",
} as const;

/**
 * Header, `SheetBody`, footer. The body scrolls between the other two; in a very
 * short window the whole panel scrolls, so every button can be reached.
 */
function SheetContent({
	className,
	children,
	side = "right",
	showCloseButton = true,
	...props
}: SheetPrimitive.Popup.Props & {
	side?: keyof typeof SIDES;
	showCloseButton?: boolean;
}) {
	const locked = React.useContext(BusyContext);
	return (
		<SheetPortal>
			<SheetOverlay />
			<SheetPrimitive.Popup
				data-slot="sheet-content"
				data-side={side}
				className={cn(
					"fixed z-50 flex flex-col overflow-y-auto overscroll-contain border-border bg-popover bg-clip-padding text-ui text-popover-foreground shadow-modal focus-ring-inset dark:border-input-border",
					"transition-[translate,opacity] duration-slow ease-drawer data-ending-style:opacity-0 data-ending-style:duration-base data-starting-style:opacity-0",
					SIDES[side],
					className,
				)}
				{...props}
			>
				{children}
				{showCloseButton && (
					<SheetPrimitive.Close
						data-slot="sheet-close"
						disabled={locked}
						render={
							<Button
								variant="ghost"
								className={cn(
									"absolute",
									side === "left" ? "end-3" : "end-[calc(0.75rem+env(safe-area-inset-right))]",
									side === "bottom" ? "top-3" : "top-[calc(0.75rem+env(safe-area-inset-top))]",
								)}
								size="icon"
							/>
						}
					>
						<XIcon aria-hidden="true" />
						<span className="sr-only">Close</span>
					</SheetPrimitive.Close>
				)}
			</SheetPrimitive.Popup>
		</SheetPortal>
	);
}

/** Leaves room for the close button at the end of the title's line. */
function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sheet-header"
			className={cn("flex shrink-0 flex-col gap-1.5 p-5 pe-14 pb-4 text-start", className)}
			{...props}
		/>
	);
}

/** The part that scrolls. The top padding leaves room for the first field's focus outline. */
function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sheet-body"
			className={cn(
				"relative min-h-24 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-5",
				className,
			)}
			{...props}
		/>
	);
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sheet-footer"
			className={cn("mt-auto flex shrink-0 flex-col gap-2 p-5", className)}
			{...props}
		/>
	);
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
	return (
		<SheetPrimitive.Title
			data-slot="sheet-title"
			className={cn("font-display text-heading text-balance text-foreground", className)}
			{...props}
		/>
	);
}

function SheetDescription({ className, ...props }: SheetPrimitive.Description.Props) {
	return (
		<SheetPrimitive.Description
			data-slot="sheet-description"
			className={cn(
				"text-ui text-pretty text-muted-foreground *:[a]:text-accent-foreground *:[a]:underline *:[a]:underline-offset-4 *:[a]:hover:decoration-2",
				className,
			)}
			{...props}
		/>
	);
}

export {
	Sheet,
	SheetBody,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
	SheetTrigger,
};
