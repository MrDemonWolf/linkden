"use client";

import { Eye, PanelRightClose, PanelRightOpen } from "lucide-react";
import { isValidElement, useEffect, useRef, useState } from "react";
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

/**
 * As tall as the window under the 64px header, less 32px above and 24px below, and
 * sticky there: one 44px row, then the caption, the frame and the note, which
 * `PagePreview` draws. In a window under 640px tall it scrolls with the page and the
 * frame is 320px. Hiding it is remembered.
 */
function PreviewRail({ reg }: { reg: PreviewRegistration }) {
	const [collapsed, setCollapsed] = useState(false);
	const [mode, setMode] = usePreviewMode(reg);
	const { showsAlt, control: viewControl } = usePreviewView(reg);
	const showButton = useRef<HTMLButtonElement>(null);
	const hideButton = useRef<HTMLButtonElement>(null);
	const wasToggled = useRef(false);

	useEffect(() => {
		// Storage can throw (site data blocked); this column sits in the layout,
		// where a throw would take down the whole console.
		try {
			setCollapsed(localStorage.getItem(COLLAPSED_KEY) === "1");
		} catch {}
	}, []);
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

	// `panel` is the old place of the block editor, which moves to the work column.
	// It goes in the closing pass. Peek belongs to one panel: opening another block,
	// or closing the editor, ends it.
	const panelKey = reg.panel
		? isValidElement(reg.panel) && reg.panel.key != null
			? reg.panel.key
			: "panel"
		: null;
	const [peekFor, setPeekFor] = useState<string | null>(null);
	if (panelKey === null && peekFor !== null) setPeekFor(null);
	const showsPanel = panelKey !== null && peekFor !== panelKey;

	const showsPage = !showsPanel && !showsAlt && !reg.preview;

	return (
		<aside
			aria-label="Preview"
			className={cn(
				"sticky top-24 h-[calc(100dvh-7.5rem)] shrink-0 overflow-clip [overflow-clip-margin:6px] transition-[width] duration-base ease-out [@media(max-height:639.98px)]:static [@media(max-height:639.98px)]:h-auto",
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
						className="flex h-28 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-input-border bg-card text-muted-foreground transition-colors duration-fast state-layer focus-ring hover:text-foreground"
						aria-label="Show preview"
					>
						<PanelRightOpen className="size-4" aria-hidden="true" />
						<Eye className="size-4" aria-hidden="true" />
					</button>
				</TooltipHint>
			)}
			{/* Hidden, not removed, while collapsed: the panel holds unsaved text. */}
			<div className={cn("flex h-full min-w-0 flex-col", collapsed && "hidden")}>
				<div className="flex min-h-11 shrink-0 items-center gap-2">
					<h2
						className={cn(
							"min-w-0 flex-1 font-display text-heading",
							viewControl && !showsPanel && "sr-only",
						)}
					>
						Preview
					</h2>
					{!showsPanel && viewControl && <div className="min-w-0 flex-1">{viewControl}</div>}
					{reg.panel && (
						<Button
							variant="ghost"
							size="sm"
							onClick={() => setPeekFor(showsPanel ? panelKey : null)}
						>
							{showsPanel ? "Show preview" : "Back to editor"}
						</Button>
					)}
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
				{reg.panel && (
					<div className={showsPanel ? "min-h-80 flex-1 overflow-y-auto pt-1" : "hidden"}>
						{reg.panel}
					</div>
				)}
				{!collapsed && !showsPanel && (
					<div
						className={cn(
							"min-h-0 flex-1 pt-1",
							// Its own content decides the height; the margin keeps focus outlines whole.
							!showsPage && "-mx-1 overflow-y-auto px-1 pb-1",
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
