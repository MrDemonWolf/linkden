"use client";

import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
	LazyPagePreview,
	PreviewFrameContext,
	PreviewModeControl,
	usePreviewMode,
	usePreviewView,
} from "@/components/admin/page-preview-viewport";
import { type PreviewRegistration, usePreviewRegistration } from "@/components/admin/preview-slot";
import { Button } from "@/components/ui/button";
import { TooltipHint } from "@/components/ui/tooltip";
import { LG_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

const COLLAPSED_KEY = "admin.preview.collapsed";

/**
 * The right column from 1024px, for pages that called `usePreviewSlot`. Without a
 * registration it draws nothing and downloads no page preview.
 */
export function PreviewColumn() {
	const reg = usePreviewRegistration();
	const isLg = useMediaQuery(LG_QUERY, true);
	return reg && isLg ? <PreviewRail reg={reg} /> : null;
}

/** Whether the column was hidden. Storage can throw (site data blocked), and this is the layout. */
function isRemembered(): boolean {
	try {
		return localStorage.getItem(COLLAPSED_KEY) === "1";
	} catch {
		return false;
	}
}

/**
 * As tall as the window under the 64px header, less 32px above and 24px below, and
 * sticky there: one 44px row, then the caption, the frame and the note, which
 * `PagePreview` draws. In a window under 640px tall it scrolls with the page and the
 * frame is 320px. Hiding it is remembered. It reaches 24px into the padding under the
 * columns, or the page footer would push its first row under the header at the end of
 * the page.
 */
function PreviewRail({ reg }: { reg: PreviewRegistration }) {
	// Drawn only in the browser: a registration comes from an effect.
	const [collapsed, setCollapsed] = useState(isRemembered);
	const [mode, setMode] = usePreviewMode(reg);
	const { showsAlt, control: viewControl } = usePreviewView(reg);
	const showButton = useRef<HTMLButtonElement>(null);
	const hideButton = useRef<HTMLButtonElement>(null);
	const wasToggled = useRef(false);

	// The pressed button goes away: its counterpart gets the focus.
	useEffect(() => {
		if (!wasToggled.current) return;
		wasToggled.current = false;
		(collapsed ? showButton : hideButton).current?.focus({ preventScroll: true });
	}, [collapsed]);
	const toggle = () => {
		wasToggled.current = true;
		setCollapsed(!collapsed);
		try {
			localStorage.setItem(COLLAPSED_KEY, collapsed ? "0" : "1");
		} catch {}
	};

	const showsPage = !showsAlt && !reg.preview;

	return (
		<aside
			aria-label="Preview"
			className={cn(
				"sticky top-24 -mb-6 h-[calc(100dvh-7.5rem)] shrink-0 overflow-clip [overflow-clip-margin:6px] transition-[width] duration-base ease-out [@media(max-height:639.98px)]:static [@media(max-height:639.98px)]:mb-0 [@media(max-height:639.98px)]:h-auto",
				collapsed
					? "w-10 pointer-coarse:w-11"
					: reg.size === "wide"
						? "w-[320px] xl:w-[425px]"
						: "w-[300px] xl:w-[390px]",
			)}
		>
			{collapsed && (
				<TooltipHint content="Show preview" side="left">
					<button
						ref={showButton}
						type="button"
						onClick={toggle}
						className="flex h-10 w-full cursor-pointer items-center justify-center rounded-md border border-input-border bg-card text-muted-foreground transition-colors duration-fast state-layer focus-ring hover:text-foreground pointer-coarse:h-11"
						aria-label="Show preview"
					>
						<PanelRightOpen className="size-4" aria-hidden="true" />
					</button>
				</TooltipHint>
			)}
			<div className={cn("flex h-full min-w-0 flex-col", collapsed && "hidden")}>
				{/* With large text the buttons go under the title, together. */}
				<div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2">
					<h2 className={cn("grow font-display text-heading", viewControl && "sr-only")}>
						Preview
					</h2>
					{viewControl && <div className="min-w-0 grow basis-32">{viewControl}</div>}
					<div className="ms-auto flex items-center gap-2">
						{showsPage && <PreviewModeControl mode={mode} onModeChange={setMode} />}
						<TooltipHint content="Hide preview" side="left">
							<Button
								ref={hideButton}
								variant="ghost"
								size="icon"
								onClick={toggle}
								aria-label="Hide preview"
							>
								<PanelRightClose aria-hidden="true" />
							</Button>
						</TooltipHint>
					</div>
				</div>
				{!collapsed && (
					<div
						className={cn(
							// With large text in a short window the parts can be taller than the column: then this
							// scrolls, and no words are cut. The margin keeps focus outlines whole.
							"-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-1",
							// The page preview is never wider than the column. Another view's own content decides its height.
							showsPage ? "overflow-x-hidden" : "pb-1",
							// Its first label belongs to the card under it, not to the switch above.
							showsAlt && "pt-3",
						)}
					>
						{showsAlt
							? reg.altView?.node
							: (reg.preview ?? (
									<PreviewFrameContext value={{ place: "rail", mode }}>
										<LazyPagePreview overrides={reg.overrides} focusBlockId={reg.focusBlockId} />
									</PreviewFrameContext>
								))}
					</div>
				)}
			</div>
		</aside>
	);
}
