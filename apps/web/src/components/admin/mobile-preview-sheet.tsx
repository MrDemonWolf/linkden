"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";
import {
	LazyPagePreview,
	PreviewFrameContext,
	PreviewModeControl,
	usePreviewMode,
	usePreviewView,
} from "@/components/admin/page-preview-viewport";
import { type PreviewRegistration, usePreviewRegistration } from "@/components/admin/preview-slot";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { useAnyUnsaved } from "@/hooks/use-unsaved-changes";
import { cn } from "@/lib/utils";

interface MobilePreviewSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Left out, these two come from the page's registration. */
	altView?: PreviewRegistration["altView"];
	altDefault?: boolean;
	/** Left out, the sheet draws what the page registered: its own preview, or the page's. */
	children?: ReactNode;
}

/**
 * The preview below 1024px, over the whole screen, opened from the header. The one
 * header row holds the title (or the two views of a page with an `altView`), the
 * light and dark control and Close.
 */
export function MobilePreviewSheet({ open, onOpenChange, ...content }: MobilePreviewSheetProps) {
	return (
		<BottomSheet
			open={open}
			onOpenChange={onOpenChange}
			ariaLabel="Preview"
			breakpoint="lg"
			// The sheet itself: the first control would open its tooltip, which takes the first Escape.
			initialFocus={() => document.querySelector<HTMLElement>('[data-slot="bottom-sheet"]')}
			scrollBody={false}
			className="h-dvh max-h-dvh rounded-none border-t-0"
		>
			<SheetContent onClose={() => onOpenChange(false)} {...content} />
		</BottomSheet>
	);
}

/** Of its own, so a closed sheet asks the server for nothing. */
function SheetContent({
	onClose,
	altView,
	altDefault,
	children,
}: Omit<MobilePreviewSheetProps, "open" | "onOpenChange"> & { onClose: () => void }) {
	const reg = usePreviewRegistration();
	const [mode, setMode] = usePreviewMode(reg ?? {});
	const { showsAlt, control } = usePreviewView({
		altView: altView ?? reg?.altView,
		altDefault: altDefault ?? reg?.altDefault,
	});
	const isUnsaved = useAnyUnsaved();
	const showsPage = !showsAlt && !reg?.preview;

	return (
		<>
			{/* With large text the buttons go under the title. */}
			<div className="flex min-h-14 shrink-0 flex-wrap items-center justify-end gap-x-2 border-b border-border ps-4 pe-2">
				<h2 className={cn("grow basis-20 font-display text-heading", control ? "sr-only" : "py-2")}>
					Preview
				</h2>
				{control && <div className="min-w-0 grow basis-32">{control}</div>}
				{showsPage && <PreviewModeControl mode={mode} onModeChange={setMode} />}
				<Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
					<X aria-hidden="true" />
				</Button>
			</div>
			<div className="relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
				{!showsPage && isUnsaved && (
					<p className="mb-3 text-helper text-muted-foreground">
						Includes changes you haven't saved.
					</p>
				)}
				{showsAlt ? (
					(altView ?? reg?.altView)?.node
				) : (
					<PreviewFrameContext value={{ place: "sheet", mode }}>
						{children ?? reg?.preview ?? (
							<LazyPagePreview overrides={reg?.overrides} focusBlockId={reg?.focusBlockId} />
						)}
					</PreviewFrameContext>
				)}
			</div>
		</>
	);
}
