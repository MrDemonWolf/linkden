"use client";

import { useQuery } from "@tanstack/react-query";
import { Moon, Sun } from "lucide-react";
import {
	type ComponentType,
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { LoadError } from "@/components/admin/load-error";
import type { PagePreviewProps } from "@/components/admin/page-preview";
import type { PreviewRegistration } from "@/components/admin/preview-slot";
import type { ColorMode } from "@/components/public/color-mode-script";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useMediaQuery } from "@/hooks/use-media-query";
import { prefersReducedMotion } from "@/hooks/use-reduced-motion";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";

// What stands around the page picture. This file never imports the page itself, so
// a screen without a preview doesn't download it.

/**
 * Set by the preview column and the preview sheets, which have the "Preview" title
 * and the light and dark control in their own header row. The page preview inside
 * then draws neither, fills the height it gets and shows the note under the frame.
 */
export const PreviewFrameContext = createContext<{
	place: "rail" | "sheet";
	mode: ColorMode;
} | null>(null);

const MODES = [
	{ value: "light", label: "Preview in light mode", icon: Sun },
	{ value: "dark", label: "Preview in dark mode", icon: Moon },
] as const;

export function PreviewModeControl({
	mode,
	onModeChange,
}: {
	mode: ColorMode;
	onModeChange: (mode: ColorMode) => void;
}) {
	return (
		<SegmentedControl
			aria-label="Preview color mode"
			size="sm"
			iconOnly
			value={mode}
			onValueChange={onModeChange}
			options={MODES}
		/>
	);
}

/** The preview's mode: the page's own choice, else what was picked here, else the page's default. */
export function usePreviewMode({
	mode,
	onModeChange,
	overrides,
}: Pick<PreviewRegistration, "mode" | "onModeChange" | "overrides">): [
	ColorMode,
	(mode: ColorMode) => void,
] {
	const [picked, setPicked] = useState<ColorMode | null>(null);
	const page = useQuery(trpc.public.getPage.queryOptions()).data;
	const isSystemDark = useMediaQuery("(prefers-color-scheme: dark)");
	const byDefault = overrides?.settings?.defaultColorMode ?? page?.settings.defaultColorMode;
	const isDark = byDefault === "dark" || (byDefault === "system" && isSystemDark);
	return [
		mode ?? picked ?? (isDark ? "dark" : "light"),
		(next) => {
			setPicked(next);
			onModeChange?.(next);
		},
	];
}

/**
 * Which of the two views shows on a screen that registers an `altView`: that one, or
 * the page. `control` picks between them and stands in the place of the title.
 */
export function usePreviewView({
	altView,
	altDefault = false,
}: Pick<PreviewRegistration, "altView" | "altDefault">): {
	showsAlt: boolean;
	control: ReactNode;
} {
	const [picked, setPicked] = useState<"alt" | "page" | null>(null);
	// The next screen with an alternate view starts on its own default.
	if (!altView && picked !== null) setPicked(null);
	if (!altView) return { showsAlt: false, control: null };
	const view = picked ?? (altDefault ? "alt" : "page");
	return {
		showsAlt: view === "alt",
		control: (
			<SegmentedControl
				aria-label="Preview shows"
				size="sm"
				value={view}
				onValueChange={setPicked}
				options={[
					{ value: "alt", label: altView.label },
					{ value: "page", label: "Page" },
				]}
			/>
		),
	};
}

// Behind the check, so the server bundle can leave the page preview out.
const load =
	typeof window === "undefined"
		? null
		: () => import("@/components/admin/page-preview").then((part) => part.PagePreview);

/**
 * `PagePreview`, downloaded when it is first shown. A failed download says so in
 * place and can be tried again: React.lazy would remember the failure for good.
 */
export function LazyPagePreview(props: PagePreviewProps) {
	const frame = useContext(PreviewFrameContext);
	const [Part, setPart] = useState<ComponentType<PagePreviewProps> | null>(null);
	const [state, setState] = useState<"loading" | "failed" | "retrying">("loading");
	const isMounted = useRef(false);

	const fetchPart = useCallback(() => {
		load?.().then(
			(part) => isMounted.current && setPart(() => part),
			() => isMounted.current && setState("failed"),
		);
	}, []);
	useEffect(() => {
		isMounted.current = true;
		fetchPart();
		return () => {
			isMounted.current = false;
		};
	}, [fetchPart]);

	if (Part) return <Part {...props} />;
	if (state === "loading") {
		// The shape of what is coming: the caption's line, then the frame.
		return (
			<div
				className={cn(
					frame && "flex h-full min-h-0 flex-col",
					frame?.place === "sheet" && "mx-auto w-full max-w-[390px]",
					props.className,
				)}
			>
				<p className="mb-3 min-h-5 shrink-0" />
				<PagePreviewViewport isLoading fill={!!frame} maxHeight={props.maxHeight} />
			</div>
		);
	}
	return (
		<LoadError
			title="Couldn't load the preview"
			isRetrying={state === "retrying"}
			onRetry={() => {
				setState("retrying");
				fetchPart();
			}}
		/>
	);
}

const FULL_WIDTH = 390;
const INITIAL_SCREEN_WIDTH = FULL_WIDTH - 2; // One-pixel border; observed after mount.
const INITIAL_HEIGHT = 570;
/** Space above the open block after scrolling to it. */
const SCROLL_MARGIN = 24;
/** How long the page may still move after a block opens. */
const SETTLE_MS = 1000;

interface Box {
	top: number;
	left: number;
	width: number;
	height: number;
}

/** Where a block sits on the page at full size, whatever entrance animation it is in. */
function blockBox(content: HTMLElement, id: string): Box | null {
	// Not a selector: an imported block's id can hold any character.
	const block = [...content.querySelectorAll<HTMLElement>("[data-ld-block]")].find(
		(element) => element.getAttribute("data-ld-block") === id,
	);
	if (!block) return null;
	const box = { top: 0, left: 0, width: block.offsetWidth, height: block.offsetHeight };
	let node: Element | null = block;
	while (node instanceof HTMLElement && node !== content) {
		box.top += node.offsetTop;
		box.left += node.offsetLeft;
		node = node.offsetParent;
	}
	return box;
}

const isSameBox = (a: Box | null, b: Box | null) =>
	a === b ||
	(a !== null &&
		b !== null &&
		a.top === b.top &&
		a.left === b.left &&
		a.width === b.width &&
		a.height === b.height);

interface PagePreviewViewportProps {
	children?: ReactNode;
	isLoading?: boolean;
	/**
	 * Take all the height the parent gives, at least 320px, or 160px in a sheet, where the whole
	 * frame has to fit between the header and the footer. The page's background fills the rest.
	 */
	fill?: boolean;
	/** Without `fill`: the most height the scrolling box takes. */
	maxHeight?: string;
	/** The caption's id. */
	describedBy?: string;
	/** Straight after the picture: its text version for screen readers. */
	textVersion?: ReactNode;
	/** The block that is open in the editor: outlined, and scrolled into this box. */
	focusBlockId?: string;
}

/**
 * The real public page as a picture: drawn 390px wide, scaled down to fit, never
 * up. The scrolling box around it takes focus, so the keyboard can scroll it;
 * nothing inside does.
 */
export function PagePreviewViewport({
	children,
	isLoading = false,
	fill = false,
	maxHeight,
	describedBy,
	textVersion,
	focusBlockId,
}: PagePreviewViewportProps) {
	const place = useContext(PreviewFrameContext)?.place;
	const scrollerRef = useRef<HTMLDivElement>(null);
	const pictureRef = useRef<HTMLDivElement>(null);
	const contentRef = useRef<HTMLDivElement>(null);
	const [screenWidth, setScreenWidth] = useState(INITIAL_SCREEN_WIDTH);
	const scale = Math.min(1, screenWidth / FULL_WIDTH);
	const [contentHeight, setContentHeight] = useState(INITIAL_HEIGHT / scale);
	const [frameHeight, setFrameHeight] = useState(0);
	const [openBox, setOpenBox] = useState<Box | null>(null);

	const measureOpenBlock = useCallback(() => {
		const content = contentRef.current;
		const next = content && focusBlockId ? blockBox(content, focusBlockId) : null;
		setOpenBox((box) => (isSameBox(box, next) ? box : next));
	}, [focusBlockId]);
	// Hidden behind the fields of the sheet it has no height, and some browsers then forget how far
	// it was scrolled. This effect runs again each time the picture comes back.
	const scrollTop = useRef(0);
	useLayoutEffect(() => {
		if (scrollerRef.current) scrollerRef.current.scrollTop = scrollTop.current;
	}, []);

	// Every render on purpose: typing moves the blocks. It settles, because the same
	// box is no new state.
	useLayoutEffect(measureOpenBlock);

	useEffect(() => {
		const scroller = scrollerRef.current;
		const picture = pictureRef.current;
		const content = contentRef.current;
		if (!scroller || !picture || !content || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver((entries) => {
			for (const { target, contentRect } of entries) {
				if (target === picture && contentRect.width > 0) setScreenWidth(contentRect.width);
				if (target === content) setContentHeight(contentRect.height);
				if (target === scroller) setFrameHeight(contentRect.height);
			}
			measureOpenBlock();
		});
		for (const element of [scroller, picture, content]) observer.observe(element);
		return () => observer.disconnect();
	}, [measureOpenBlock]);

	// Once for each block that opens, not on every key typed into it. The page is still
	// finding its height in the first moment, so a scroll then may have stopped short.
	const scrolledTo = useRef<{ id: string; at: number } | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new height gives the scroll more room
	useEffect(() => {
		if (focusBlockId === undefined) scrolledTo.current = null;
		const scroller = scrollerRef.current;
		if (!scroller || !openBox || isLoading || !focusBlockId) return;
		if (scrolledTo.current?.id !== focusBlockId) {
			scrolledTo.current = { id: focusBlockId, at: Date.now() };
		} else if (Date.now() - scrolledTo.current.at > SETTLE_MS) return;
		const top = openBox.top * scale;
		const isInView =
			top >= scroller.scrollTop &&
			top + openBox.height * scale <= scroller.scrollTop + scroller.clientHeight;
		if (isInView) return;
		// Only this box moves, never the window. jsdom has no scrollTo on elements.
		scroller.scrollTo?.({
			top: Math.max(0, top - SCROLL_MARGIN),
			behavior: prefersReducedMotion() ? "auto" : "smooth",
		});
	}, [focusBlockId, openBox, isLoading, scale, contentHeight, frameHeight]);

	return (
		<div
			className={cn(
				"relative mx-auto w-full overflow-hidden rounded-xl border border-border bg-background",
				fill && "flex flex-col",
				// A basis of 0% would let the page inside decide the height.
				// In the rail the frame gives way to the words around it down to 240px: large text needs the room.
				fill && (place === "sheet" ? "shrink-0 grow basis-[160px]" : "min-h-[240px] flex-1"),
				// In a short window the rail has no height of its own to fill.
				place === "rail" &&
					"[@media(max-height:639.98px)]:h-80 [@media(max-height:639.98px)]:flex-none",
			)}
			style={{ maxWidth: FULL_WIDTH }}
			aria-busy={isLoading || undefined}
		>
			<section
				ref={scrollerRef}
				aria-label="Page preview"
				aria-describedby={describedBy}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling box has to take focus, or the arrow keys can't scroll it
				tabIndex={0}
				onScroll={({ currentTarget }) => {
					if (currentTarget.clientHeight > 0) scrollTop.current = currentTarget.scrollTop;
				}}
				className={cn(
					"peer relative overflow-x-hidden overflow-y-auto focus-ring-inset",
					fill && "min-h-0 flex-1",
				)}
				style={fill ? undefined : { maxHeight }}
			>
				{/* A picture of the real public page: its own tokens, one accessible name
				    and inert content. */}
				<div
					ref={pictureRef}
					className="public-scope overflow-hidden"
					role="img"
					aria-label="Picture of your page"
					aria-hidden={isLoading || undefined}
					style={{ height: isLoading ? 0 : contentHeight * scale }}
				>
					<div
						ref={contentRef}
						inert
						aria-hidden="true"
						className="pointer-events-none grid origin-top-left"
						style={{
							width: FULL_WIDTH,
							minHeight: fill && frameHeight > 0 ? frameHeight / scale : undefined,
							transform: `scale(${scale})`,
						}}
					>
						{children}
					</div>
				</div>
				{!isLoading && textVersion}
				{/* A block that shows nothing has no height, and its rings would draw a bar. */}
				{!isLoading && openBox && openBox.height > 0 && (
					<div
						aria-hidden="true"
						data-open-block=""
						// Two tones, so one of them stands out on any page background.
						className="pointer-events-none absolute rounded-lg ring-2 ring-card outline-2 outline-offset-2 outline-accent-foreground"
						style={{
							top: openBox.top * scale,
							left: openBox.left * scale,
							width: openBox.width * scale,
							height: openBox.height * scale,
						}}
					/>
				)}
				{isLoading && (
					<div
						role="status"
						// In px like the setup preview box: in rem, large text would push the words out of it.
						className="flex min-h-[240px] items-center justify-center px-4 text-center text-ui text-muted-foreground"
					>
						Loading preview…
					</div>
				)}
			</section>
			{/* The scaled page paints over the box's own outline, so it is drawn again on top. */}
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 rounded-[inherit] outline-ring peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2"
			/>
		</div>
	);
}
