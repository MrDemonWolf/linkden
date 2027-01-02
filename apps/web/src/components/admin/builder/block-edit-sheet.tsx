"use client";

import { X } from "lucide-react";
import { Activity, createContext, type ReactNode, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { editorBlockName } from "@/components/admin/builder/block-edit-state";
import { blockTypeLabel } from "@/components/admin/builder/builder-constants";
import type { PreviewOverrides } from "@/components/admin/page-preview";
import {
	LazyPagePreview,
	PreviewFrameContext,
	PreviewModeControl,
	usePreviewMode,
} from "@/components/admin/page-preview-viewport";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { Button } from "@/components/ui/button";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { prefersReducedMotion } from "@/hooks/use-reduced-motion";

/** What the editor inside tells the sheet around it. */
export interface BlockEditHandle {
	/** Asks about unsaved changes, then closes. */
	leave: () => void;
	/** Where focus goes when the sheet opens; null for the sheet's title. */
	firstFocus: () => HTMLElement | null;
}

interface BlockEditFrame {
	register: (handle: BlockEditHandle | null) => void;
	/** Slides the sheet away, then calls `done`. */
	close: (done: () => void) => void;
	/** The page picture, null until it is first shown. It stays, and keeps its place. */
	preview: ReactNode;
	/** The picture stands in the place of the fields. */
	isPreview: boolean;
	/** The change of view came from a pointer, so it may fade in. */
	fades: boolean;
	showFields: () => void;
}

/** Set around a `BlockEditPanel` in the sheet. Without it the panel stands in the page. */
export const BlockEditFrameContext = createContext<BlockEditFrame | null>(null);

/** The sheet's closing time (`duration-base`) and a little more. */
const CLOSE_MS = 220;

/**
 * The block editor below 1024px. One header row holds the title, Preview or Edit,
 * and Close; the `BlockEditPanel` inside draws the fields and the footer. Mount it
 * with the block and take it away in the panel's `onClose`.
 */
export function BlockEditSheet({
	type,
	overrides,
	focusBlockId,
	children,
}: {
	/** The block's type, for the title. */
	type: string;
	/** For the preview: the blocks with the unsaved edits. */
	overrides?: PreviewOverrides;
	focusBlockId?: string;
	/** One `BlockEditPanel`. */
	children: ReactNode;
}) {
	const [open, setOpen] = useState(true);
	const [view, setView] = useState<"fields" | "preview">("fields");
	const [hasPreviewed, setHasPreviewed] = useState(false);
	const [fades, setFades] = useState(false);
	const [mode, setMode] = usePreviewMode({ overrides });
	const handle = useRef<BlockEditHandle | null>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const isPreview = view === "preview";
	useBackToClose(open && isPreview, () => {
		setFades(false);
		setView("fields");
	});

	const title = `Edit ${blockTypeLabel(type).toLowerCase()}`;
	const block = overrides?.blocks?.find(({ id }) => id === focusBlockId);
	const name = block && editorBlockName(block);
	const frame = useMemo<BlockEditFrame>(
		() => ({
			register: (next) => {
				handle.current = next;
			},
			close: (done) => {
				setOpen(false);
				setTimeout(done, prefersReducedMotion() ? 0 : CLOSE_MS);
			},
			preview: hasPreviewed ? (
				// Hidden, it draws typing only when nothing else is waiting.
				<Activity mode={isPreview ? "visible" : "hidden"}>
					<PreviewFrameContext value={{ place: "sheet", mode }}>
						<LazyPagePreview overrides={overrides} focusBlockId={focusBlockId} />
					</PreviewFrameContext>
				</Activity>
			) : null,
			isPreview,
			fades,
			showFields: () => {
				setFades(false);
				setView("fields");
			},
		}),
		[isPreview, hasPreviewed, mode, overrides, focusBlockId, fades],
	);

	return (
		<BottomSheet
			open={open}
			onOpenChange={(next, reason) => {
				if (next) return;
				// One step back, as the browser's Back does.
				if (isPreview && reason === "escape-key") {
					flushSync(frame.showFields);
					// The light and dark control goes away with the picture.
					if (document.activeElement === document.body) heading.current?.focus();
					return;
				}
				handle.current?.leave();
			}}
			ariaLabel={title}
			className="h-[85dvh]"
			scrollBody={false}
			initialFocus={() => handle.current?.firstFocus() ?? heading.current}
		>
			{/* With large text the buttons go under the title. */}
			<div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-1 border-b border-border ps-4 pe-2">
				<div className="min-w-0 grow basis-20 py-2">
					<h2
						ref={heading}
						tabIndex={-1}
						className="w-fit rounded-sm font-display text-heading focus-ring"
					>
						{/* The longer title has no room beside the light and dark control. */}
						{isPreview ? "Preview" : title}
					</h2>
					{/* Clear of the title's focus ring. */}
					{name && <p className="mt-1 truncate text-helper text-muted-foreground">{name}</p>}
				</div>
				<div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-1">
					{isPreview && <PreviewModeControl mode={mode} onModeChange={setMode} />}
					<Button
						variant="ghost"
						onClick={(event) => {
							// A press from the keyboard has no click count.
							setFades(event.detail > 0);
							setHasPreviewed(true);
							setView(isPreview ? "fields" : "preview");
						}}
					>
						{isPreview ? "Edit" : "Preview"}
					</Button>
					<Button
						variant="ghost"
						size="icon"
						aria-label="Close"
						onClick={() => handle.current?.leave()}
					>
						<X aria-hidden="true" />
					</Button>
				</div>
			</div>
			<BlockEditFrameContext value={frame}>{children}</BlockEditFrameContext>
		</BottomSheet>
	);
}
