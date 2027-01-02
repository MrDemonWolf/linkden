import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { PanelLeftIcon } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipHint, TooltipTrigger } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

const SIDEBAR_COOKIE_NAME = "sidebar_state";
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const SIDEBAR_WIDTH = "16rem";
const SIDEBAR_WIDTH_MOBILE = "18rem";
const SIDEBAR_WIDTH_ICON = "5rem";
const SIDEBAR_KEYBOARD_SHORTCUT = "b";
const MOBILE_QUERY = "(max-width: 767px)";
/** From here up the sidebar opens and folds. Between the two it is always the rail.
 * In rem too, so with larger text set in the browser it changes where the layout does. */
const FOLDS_QUERY = "(min-width: 1280px) and (min-width: 80rem)";

/** The open state `setOpen` persisted, or undefined when none (valid) is saved. */
function readSidebarCookie(): boolean | undefined {
	const match = new RegExp(`(?:^|;\\s*)${SIDEBAR_COOKIE_NAME}=(true|false)(?:;|$)`).exec(
		document.cookie,
	);
	return match ? match[1] === "true" : undefined;
}

/** The server can't read the cookie, so the page does, before the sidebar's first paint. */
const RESTORE_FOLDED = `(function(){try{if(/(?:^|;\\s*)${SIDEBAR_COOKIE_NAME}=false(?:;|$)/.test(document.cookie)){var s=document.currentScript.parentElement;s.dataset.state="collapsed";s.dataset.collapsible="icon"}}catch(e){}})()`;
const noSubscribe = () => () => {};

/**
 * Targets where Ctrl/Cmd+B is a text-editing key, not ours: macOS binds Ctrl+B
 * to "cursor back one character" in every text field (CodeMirror's standard
 * keymap included), and rich editors use Cmd/Ctrl+B for bold.
 */
function isEditableTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		target.isContentEditable ||
		target.closest(".cm-editor") !== null
	);
}

/** Apple platforms use Cmd for app shortcuts; everywhere else uses Ctrl. */
function isApplePlatform(): boolean {
	const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
	return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform || nav.platform || "");
}

type SidebarContextProps = {
	state: "expanded" | "collapsed";
	open: boolean;
	setOpen: (open: boolean) => void;
	openMobile: boolean;
	setOpenMobile: (open: boolean) => void;
	isMobile: boolean;
	/** Wide enough to open and fold. When false the toggle does nothing. */
	canFold: boolean;
	toggleSidebar: () => void;
};

const SidebarContext = React.createContext<SidebarContextProps | null>(null);

function useSidebar() {
	const context = React.useContext(SidebarContext);
	if (!context) {
		throw new Error("useSidebar must be used within a SidebarProvider.");
	}

	return context;
}

function SidebarProvider({
	defaultOpen = true,
	open: openProp,
	onOpenChange: setOpenProp,
	className,
	style,
	children,
	...props
}: React.ComponentProps<"div"> & {
	defaultOpen?: boolean;
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
}) {
	const isMobile = useMediaQuery(MOBILE_QUERY);
	const canFold = useMediaQuery(FOLDS_QUERY, true);
	const [openMobile, setOpenMobile] = React.useState(false);

	// This is the internal state of the sidebar.
	// We use openProp and setOpenProp for control from outside the component.
	const [_open, _setOpen] = React.useState(defaultOpen);
	const open = openProp ?? _open;

	// Restore the state `setOpen` persists below. Read after mount rather than in
	// the useState initializer: the server render can't see document.cookie, so
	// reading it there would make hydration disagree with the server HTML. A
	// layout effect applies it before the first paint of a client-side mount
	// (the admin shell mounts the provider only once the session resolves).
	React.useLayoutEffect(() => {
		const saved = readSidebarCookie();
		if (saved !== undefined) _setOpen(saved);
	}, []);
	const setOpen = React.useCallback(
		(value: boolean | ((value: boolean) => boolean)) => {
			const openState = typeof value === "function" ? value(open) : value;
			if (setOpenProp) {
				setOpenProp(openState);
			} else {
				_setOpen(openState);
			}

			// Secure only on https: a preview on a local network would lose the cookie.
			const secure = window.location.protocol === "https:" ? "; Secure" : "";
			// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is missing in some supported browsers and on plain http
			document.cookie = `${SIDEBAR_COOKIE_NAME}=${openState}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
		},
		[setOpenProp, open],
	);

	// Helper to toggle the sidebar.
	const toggleSidebar = React.useCallback(() => {
		if (isMobile) setOpenMobile((open) => !open);
		else if (canFold) setOpen((open) => !open);
	}, [isMobile, canFold, setOpen]);

	// Adds a keyboard shortcut to toggle the sidebar: Cmd+B on Apple platforms,
	// Ctrl+B elsewhere. Never inside an editable target (see isEditableTarget),
	// and only while the sidebar can fold: below that there is a rail or no sidebar.
	React.useEffect(() => {
		const apple = isApplePlatform();
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key !== SIDEBAR_KEYBOARD_SHORTCUT) return;
			const modifier = apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
			if (!modifier || event.altKey || event.shiftKey) return;
			if (!canFold || isEditableTarget(event.target)) return;
			event.preventDefault();
			toggleSidebar();
		};

		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [canFold, toggleSidebar]);

	// We add a state so that we can do data-state="expanded" or "collapsed".
	// This makes it easier to style the sidebar with Tailwind classes.
	const state = open && canFold ? "expanded" : "collapsed";

	const contextValue = React.useMemo<SidebarContextProps>(
		() => ({
			state,
			open,
			setOpen,
			isMobile,
			canFold,
			openMobile,
			setOpenMobile,
			toggleSidebar,
		}),
		[state, open, setOpen, isMobile, canFold, openMobile, toggleSidebar],
	);

	return (
		<SidebarContext.Provider value={contextValue}>
			<div
				data-slot="sidebar-wrapper"
				style={
					{
						"--sidebar-width": SIDEBAR_WIDTH,
						"--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
						...style,
					} as React.CSSProperties
				}
				className={cn(
					"group/sidebar-wrapper flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar",
					className,
				)}
				{...props}
			>
				{children}
			</div>
		</SidebarContext.Provider>
	);
}

function Sidebar({
	side = "left",
	variant = "sidebar",
	collapsible = "offcanvas",
	className,
	children,
	dir,
	...props
}: React.ComponentProps<"div"> & {
	side?: "left" | "right";
	variant?: "sidebar" | "floating" | "inset";
	collapsible?: "offcanvas" | "icon" | "none";
}) {
	const { isMobile, state, openMobile, setOpenMobile } = useSidebar();
	// True for the server's HTML only, so React never creates the script itself.
	const isServerHtml = React.useSyncExternalStore(
		noSubscribe,
		() => false,
		() => true,
	);

	if (collapsible === "none") {
		return (
			<div
				data-slot="sidebar"
				className={cn(
					"flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground",
					className,
				)}
				{...props}
			>
				{children}
			</div>
		);
	}

	if (isMobile) {
		return (
			<Sheet open={openMobile} onOpenChange={setOpenMobile} {...props}>
				<SheetContent
					dir={dir}
					data-sidebar="sidebar"
					data-slot="sidebar"
					data-mobile="true"
					className="w-(--sidebar-width) bg-sidebar p-0 text-sidebar-foreground [&>button]:hidden"
					style={
						{
							"--sidebar-width": SIDEBAR_WIDTH_MOBILE,
						} as React.CSSProperties
					}
					side={side}
				>
					<SheetHeader className="sr-only">
						<SheetTitle>Sidebar</SheetTitle>
						<SheetDescription>Displays the mobile sidebar.</SheetDescription>
					</SheetHeader>
					<div className="flex h-full w-full flex-col">{children}</div>
				</SheetContent>
			</Sheet>
		);
	}

	return (
		<div
			className="group peer hidden text-sidebar-foreground md:block"
			data-state={state}
			data-collapsible={state === "collapsed" ? collapsible : ""}
			data-variant={variant}
			data-side={side}
			data-slot="sidebar"
			suppressHydrationWarning
		>
			{collapsible === "icon" && isServerHtml && (
				// biome-ignore lint/security/noDangerouslySetInnerHtml: static script
				<script dangerouslySetInnerHTML={{ __html: RESTORE_FOLDED }} />
			)}
			{/* This is what handles the sidebar gap on desktop */}
			<div
				data-slot="sidebar-gap"
				className={cn(
					"relative w-(--sidebar-width) bg-transparent transition-[width] duration-base ease-out",
					// The server can't know the window, so the rail's width is a CSS rule too.
					collapsible === "icon" && "max-xl:w-(--sidebar-width-icon)",
					"group-data-[collapsible=offcanvas]:w-0",
					"group-data-[side=right]:rotate-180",
					variant === "floating" || variant === "inset"
						? "group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))]"
						: "group-data-[collapsible=icon]:w-(--sidebar-width-icon)",
				)}
			/>
			<div
				data-slot="sidebar-container"
				data-side={side}
				className={cn(
					"fixed inset-y-0 z-10 hidden h-svh w-(--sidebar-width) transition-[left,right,width] duration-base ease-out data-[side=left]:left-0 data-[side=left]:group-data-[collapsible=offcanvas]:left-[calc(var(--sidebar-width)*-1)] data-[side=right]:right-0 data-[side=right]:group-data-[collapsible=offcanvas]:right-[calc(var(--sidebar-width)*-1)] md:flex",
					collapsible === "icon" && "max-xl:w-(--sidebar-width-icon)",
					// Adjust the padding for floating and inset variants.
					variant === "floating" || variant === "inset"
						? "p-2 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4))+2px)]"
						: "group-data-[collapsible=icon]:w-(--sidebar-width-icon) group-data-[side=left]:border-r group-data-[side=right]:border-l",
					className,
				)}
				{...props}
			>
				<div
					data-sidebar="sidebar"
					data-slot="sidebar-inner"
					className="flex size-full flex-col bg-sidebar group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:shadow-sm group-data-[variant=floating]:ring-1 group-data-[variant=floating]:ring-sidebar-border"
				>
					{children}
				</div>
			</div>
		</div>
	);
}

const foldLabel = (state: SidebarContextProps["state"]) =>
	state === "expanded" ? "Collapse sidebar" : "Expand sidebar";

function SidebarTrigger({ className, onClick, ...props }: React.ComponentProps<typeof Button>) {
	const { state, toggleSidebar } = useSidebar();
	const label = foldLabel(state);

	return (
		<TooltipHint
			side="bottom"
			content={
				<>
					{label} <ShortcutHint />
				</>
			}
		>
			<Button
				data-sidebar="trigger"
				data-slot="sidebar-trigger"
				variant="ghost"
				size="icon"
				// An open sidebar is the normal state, so it gets no pressed tint at rest.
				className={cn("aria-expanded:not-hover:not-active:bg-none", className)}
				aria-label={label}
				aria-expanded={state === "expanded"}
				onClick={(event) => {
					onClick?.(event);
					toggleSidebar();
				}}
				{...props}
			>
				<PanelLeftIcon aria-hidden="true" />
			</Button>
		</TooltipHint>
	);
}

/** Drawn only in an open tooltip, so the platform is known. */
function ShortcutHint() {
	return isApplePlatform() ? "\u2318B" : "Ctrl+B";
}

/**
 * The strip along the sidebar's outer edge: a mouse shortcut for the trigger, so
 * not a Tab stop. It lies beside the sidebar, never over an item.
 */
function SidebarRail({ className, ...props }: React.ComponentProps<"button">) {
	const { state, toggleSidebar } = useSidebar();

	return (
		<button
			type="button"
			data-sidebar="rail"
			data-slot="sidebar-rail"
			// The trigger in the header is the button with the name and the state.
			aria-hidden="true"
			tabIndex={-1}
			// Hidden from screen readers, so it must not take the focus from a press either.
			onMouseDown={(event) => event.preventDefault()}
			onClick={toggleSidebar}
			title={foldLabel(state)}
			className={cn(
				"absolute inset-y-0 z-20 hidden w-6 after:absolute after:inset-y-0 after:w-[2px] hover:after:bg-sidebar-border group-data-[side=left]:-right-6 group-data-[side=left]:after:left-0 group-data-[side=right]:-left-6 group-data-[side=right]:after:right-0 xl:pointer-fine:flex",
				"in-data-[side=left]:cursor-w-resize in-data-[side=right]:cursor-e-resize",
				"[[data-side=left][data-state=collapsed]_&]:cursor-e-resize [[data-side=right][data-state=collapsed]_&]:cursor-w-resize",
				className,
			)}
			{...props}
		/>
	);
}

function SidebarInset({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-inset"
			className={cn(
				"relative flex w-full flex-1 flex-col bg-background md:peer-data-[variant=inset]:m-2 md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-lg md:peer-data-[variant=inset]:shadow-sm md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-2",
				className,
			)}
			{...props}
		/>
	);
}

function SidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-header"
			data-sidebar="header"
			className={cn("flex flex-col gap-2 p-2", className)}
			{...props}
		/>
	);
}

function SidebarFooter({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-footer"
			data-sidebar="footer"
			className={cn("flex flex-col gap-2 p-2", className)}
			{...props}
		/>
	);
}

function SidebarContent({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-content"
			data-sidebar="content"
			className={cn("no-scrollbar flex min-h-0 flex-1 flex-col gap-0 overflow-auto", className)}
			{...props}
		/>
	);
}

function SidebarMenu({ className, ...props }: React.ComponentProps<"ul">) {
	return (
		<ul
			data-slot="sidebar-menu"
			data-sidebar="menu"
			className={cn("flex w-full min-w-0 flex-col gap-1", className)}
			{...props}
		/>
	);
}

function SidebarMenuItem({ className, ...props }: React.ComponentProps<"li">) {
	return (
		<li
			data-slot="sidebar-menu-item"
			data-sidebar="menu-item"
			className={cn("group/menu-item relative", className)}
			{...props}
		/>
	);
}

const sidebarMenuButtonVariants = cva(
	[
		"peer/menu-button group/menu-button relative flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-ui state-layer focus-ring-inset transition-[color] duration-fast",
		"hover:text-sidebar-accent-foreground active:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:font-semibold data-active:text-sidebar-accent-foreground",
		"disabled:pointer-events-none disabled:text-muted-foreground aria-disabled:pointer-events-none aria-disabled:text-muted-foreground",
		"[&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 [&>span:last-child]:truncate",
	],
	{
		variants: {
			variant: {
				default: "",
				outline: "bg-background shadow-[0_0_0_1px_var(--sidebar-border)]",
			},
			size: {
				default: "min-h-8",
				sm: "min-h-7",
				lg: "min-h-12",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

function SidebarMenuButton({
	render,
	isActive = false,
	variant = "default",
	size = "default",
	tooltip,
	className,
	...props
}: useRender.ComponentProps<"button"> &
	React.ComponentProps<"button"> & {
		isActive?: boolean;
		tooltip?: string | React.ComponentProps<typeof TooltipContent>;
	} & VariantProps<typeof sidebarMenuButtonVariants>) {
	const { isMobile, state } = useSidebar();
	const comp = useRender({
		defaultTagName: "button",
		props: mergeProps<"button">(
			{
				className: cn(sidebarMenuButtonVariants({ variant, size }), className),
				// `data-active` is styling only; this is what tells assistive tech
				// which destination is current. Callers can still override it.
				"aria-current": isActive ? "page" : undefined,
			},
			props,
		),
		render: !tooltip ? render : <TooltipTrigger render={render} />,
		state: {
			slot: "sidebar-menu-button",
			sidebar: "menu-button",
			size,
			active: isActive,
		},
	});

	if (!tooltip) {
		return comp;
	}

	if (typeof tooltip === "string") {
		tooltip = {
			children: tooltip,
		};
	}

	return (
		<Tooltip>
			{comp}
			<TooltipContent
				side="right"
				align="center"
				hidden={state !== "collapsed" || isMobile}
				{...tooltip}
			/>
		</Tooltip>
	);
}

function SidebarMenuBadge({ className, ...props }: React.ComponentProps<"div">) {
	return (
		<div
			data-slot="sidebar-menu-badge"
			data-sidebar="menu-badge"
			className={cn(
				"pointer-events-none absolute top-1/2 right-2 flex h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded-full bg-sidebar-primary px-1.5 text-caption whitespace-nowrap text-sidebar-primary-foreground tabular-nums select-none",
				// On the rail it starts where the icon ends, so the two never touch. 99+ ends 2px past the tile.
				"group-data-[collapsible=icon]:top-0.5 group-data-[collapsible=icon]:right-auto group-data-[collapsible=icon]:h-4 group-data-[collapsible=icon]:w-max group-data-[collapsible=icon]:min-w-4 group-data-[collapsible=icon]:px-0.5 group-data-[collapsible=icon]:left-[2.625rem] group-data-[collapsible=icon]:translate-y-0",
				className,
			)}
			{...props}
		/>
	);
}

export {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarHeader,
	SidebarInset,
	SidebarMenu,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarProvider,
	SidebarRail,
	SidebarTrigger,
	useSidebar,
};
