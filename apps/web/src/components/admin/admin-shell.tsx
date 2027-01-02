"use client";

import { env } from "@linkden/env/web";
import { useQuery } from "@tanstack/react-query";
import {
	ArrowUpRight,
	ChevronsUpDown,
	LogOut,
	Monitor,
	Moon,
	Smartphone,
	Sun,
	UserCog,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { signInFrom } from "@/app/admin/login/redirect";
import { AdminFooter } from "@/components/admin/admin-footer";
import { AuthFrame, AuthView, WIDE_BUTTON } from "@/components/admin/auth-form";
import { DiscardDialogHost } from "@/components/admin/discard-dialog";
import { MobilePreviewSheet } from "@/components/admin/mobile-preview-sheet";
import { activeNavItem, activeSection, isNavActive, NAV_ITEMS } from "@/components/admin/nav-list";
import { OfflineNotice } from "@/components/admin/offline-notice";
import { PreviewColumn } from "@/components/admin/preview-column";
import {
	type PreviewRegistration,
	PreviewSlotSetter,
	PreviewSlotState,
	usePreviewRegistration,
} from "@/components/admin/preview-slot";
import { SharePopover } from "@/components/admin/share-popover";
import { LoadingRegion, SettingsSkeleton } from "@/components/admin/skeleton-rows";
import { StatePill } from "@/components/admin/state-pill";
import { BrandMark } from "@/components/brand-mark";
import { OwnerAvatar } from "@/components/ui/avatar";
import {
	Breadcrumb,
	BreadcrumbItem,
	BreadcrumbLink,
	BreadcrumbList,
	BreadcrumbPage,
	BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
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
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Tooltip,
	TooltipContent,
	TooltipHint,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAdminSession } from "@/hooks/use-admin-session";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import { LG_QUERY, useMediaQuery } from "@/hooks/use-media-query";
import { requestDiscard, useAnyUnsaved } from "@/hooks/use-unsaved-changes";
import { isPublicAdminRoute } from "@/lib/admin-routes";
import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";

/** The signed-in person as the account button and menu show them. */
interface Account {
	/** Empty when there is none, or when it only repeats the email address. */
	name: string;
	email: string;
	/** The saved profile photo. Undefined until the settings have answered. */
	photo: string | undefined;
	/** Stands in for the initials when the account name has no letter. */
	profileName: string | undefined;
}

const unreadBadge = (count: number) => (count > 99 ? "99+" : count);

const THEMES = [
	{ value: "light", label: "Light", icon: Sun },
	{ value: "dark", label: "Dark", icon: Moon },
	{ value: "system", label: "Match device", icon: Monitor },
] as const;

/** Who is signed in, their settings, the editor's own light or dark, and Sign out. */
function AccountMenu({
	account,
	onSignOut,
	side,
	children,
}: {
	account: Account;
	onSignOut: () => void;
	/** "top" from the sidebar footer, "bottom" from the header. */
	side: "top" | "bottom";
	children: React.ReactNode;
}) {
	const { theme, setTheme } = useTheme();
	return (
		<DropdownMenu>
			{children}
			<DropdownMenuContent align="end" side={side} sideOffset={8} className="w-64">
				<DropdownMenuGroup>
					<DropdownMenuLabel>
						<span className="block truncate text-ui font-semibold text-foreground">
							{account.name || account.email}
						</span>
						{account.name && <span className="block truncate font-normal">{account.email}</span>}
					</DropdownMenuLabel>
					<DropdownMenuItem render={<Link href="/admin/settings" />}>
						<UserCog aria-hidden="true" />
						Account settings
					</DropdownMenuItem>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
					<DropdownMenuLabel>Editor theme</DropdownMenuLabel>
					{THEMES.map(({ value, label, icon: Icon }) => (
						<DropdownMenuRadioItem key={value} value={value}>
							<Icon aria-hidden="true" />
							{label}
						</DropdownMenuRadioItem>
					))}
				</DropdownMenuRadioGroup>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={onSignOut}>
					<LogOut aria-hidden="true" />
					Sign out
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Where only the picture shows. The tooltip says the same as the button's name. */
const shortAccountLabel = ({ name, email }: Account) => `${name || email}, account menu`;

function SidebarAccount({ account, onSignOut }: { account: Account; onSignOut: () => void }) {
	const compact = useSidebar().state === "collapsed";
	const { name, email, photo, profileName } = account;
	const shortLabel = shortAccountLabel(account);
	const fullLabel = name && email ? `${name}, ${email}, account menu` : shortLabel;
	return (
		<AccountMenu account={account} onSignOut={onSignOut} side="top">
			<Tooltip disabled={!compact}>
				<TooltipTrigger
					render={
						<DropdownMenuTrigger
							aria-label={compact ? shortLabel : fullLabel}
							render={
								<SidebarMenuButton
									size="lg"
									className={compact ? "h-14 w-16 justify-center p-0" : undefined}
								/>
							}
						/>
					}
				>
					<OwnerAvatar
						src={photo}
						name={name}
						fallbackName={profileName}
						size={compact ? "lg" : "default"}
					/>
					{!compact && (
						<>
							<span className="grid min-w-0 flex-1 text-left">
								<span className="truncate font-medium">{name || email}</span>
								{name && (
									<span className="truncate text-caption font-normal text-muted-foreground">
										{email}
									</span>
								)}
							</span>
							<ChevronsUpDown className="ml-auto" aria-hidden="true" />
						</>
					)}
				</TooltipTrigger>
				<TooltipContent side="right">{shortLabel}</TooltipContent>
			</Tooltip>
		</AccountMenu>
	);
}

/**
 * Pixels: in the phone header only words grow with the text. The touch rule in
 * index.css asks for 2.75rem.
 */
const HEADER_ICON = "size-[44px]! min-h-[44px]! min-w-[44px]!";

/** The phone's way to the same menu: there is no sidebar below 768px. */
function HeaderAccount({ account, onSignOut }: { account: Account; onSignOut: () => void }) {
	const label = shortAccountLabel(account);
	return (
		<AccountMenu account={account} onSignOut={onSignOut} side="bottom">
			<TooltipHint content={label} side="bottom">
				<DropdownMenuTrigger
					aria-label={label}
					// The picture, not the touch target around it, ends with the cards below.
					render={<Button variant="ghost" size="icon" className={cn(HEADER_ICON, "-me-[6px]")} />}
				>
					<OwnerAvatar
						src={account.photo}
						name={account.name}
						fallbackName={account.profileName}
						className="size-[32px] [&_[data-slot=avatar-fallback]]:text-[12px]"
					/>
				</DropdownMenuTrigger>
			</TooltipHint>
		</AccountMenu>
	);
}

/** The four destinations. On the rail each item is an icon over its label. */
function SidebarNav({ pathname, unreadCount }: { pathname: string; unreadCount: number }) {
	const compact = useSidebar().state === "collapsed";
	return (
		<nav aria-label="Main navigation" className={compact ? "py-2" : "p-2"}>
			<SidebarMenu className={compact ? "items-center" : undefined}>
				{NAV_ITEMS.map(({ href, label, icon: Icon }) => {
					const isActive = isNavActive(href, pathname);
					const unread = href === "/admin/inbox" ? unreadCount : 0;
					return (
						<SidebarMenuItem key={href}>
							<SidebarMenuButton
								isActive={isActive}
								aria-label={unread > 0 ? `${label}, ${unread} unread` : undefined}
								className={cn(
									"rounded-lg",
									compact
										? "h-14 w-16 flex-col justify-center gap-1 p-0 text-caption"
										: "min-h-11 px-3",
									isActive &&
										"before:absolute before:top-1/2 before:left-0 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-sidebar-primary [&_svg]:text-sidebar-primary",
								)}
								render={<Link href={href} />}
							>
								<Icon className={compact ? "size-5" : undefined} aria-hidden="true" />
								<span>{label}</span>
							</SidebarMenuButton>
							{unread > 0 && (
								<SidebarMenuBadge aria-hidden="true">{unreadBadge(unread)}</SidebarMenuBadge>
							)}
						</SidebarMenuItem>
					);
				})}
			</SidebarMenu>
		</nav>
	);
}

/**
 * From 768px. The mark, the destinations and the account button: an 80px rail up
 * to 1279px, a sidebar that folds to the same rail above that. The site name is
 * for screen readers only while folded. Without an account the session is still
 * being checked: the same frame, with nothing private in it.
 */
function AdminSidebar({
	pathname,
	unreadCount,
	logoUrl,
	siteName,
	account,
	onSignOut,
}: {
	pathname: string;
	unreadCount: number;
	logoUrl: string;
	siteName: string;
	account: Account | null;
	onSignOut: () => void;
}) {
	return (
		// A landmark, so the site name and the account menu are inside one too, not only the links.
		<Sidebar
			role="complementary"
			aria-label="Sidebar"
			collapsible="icon"
			className="z-20 border-sidebar-border"
		>
			<SidebarHeader className="h-16 shrink-0 justify-center border-b border-sidebar-border px-4 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0 max-xl:items-center max-xl:px-0">
				<div className="flex min-w-0 items-center gap-2">
					{account && logoUrl ? (
						<img src={logoUrl} alt="" className="size-8 shrink-0 rounded-md object-cover" />
					) : (
						<BrandMark ground="dark" className="size-8 shrink-0" />
					)}
					{account && (
						<span className="truncate font-display text-ui font-semibold group-data-[collapsible=icon]:sr-only">
							{siteName}
						</span>
					)}
				</div>
			</SidebarHeader>
			{account ? (
				<>
					<SidebarContent>
						<SidebarNav pathname={pathname} unreadCount={unreadCount} />
					</SidebarContent>
					<SidebarFooter className="border-t border-sidebar-border group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
						<SidebarAccount account={account} onSignOut={onSignOut} />
					</SidebarFooter>
					<SidebarRail />
				</>
			) : (
				<>
					<SidebarContent aria-hidden="true" className="gap-1 px-2 py-2">
						{NAV_ITEMS.map((item) => (
							<Skeleton
								key={item.href}
								className="h-14 shrink-0 rounded-lg bg-sidebar-accent xl:h-11 xl:group-data-[collapsible=icon]:h-14"
							/>
						))}
					</SidebarContent>
					<SidebarFooter className="border-t border-sidebar-border group-data-[collapsible=icon]:items-center max-xl:items-center">
						<div className="flex h-14 items-center px-2 group-data-[collapsible=icon]:px-0 max-xl:px-0 xl:h-12 xl:group-data-[collapsible=icon]:h-14">
							<Skeleton className="size-10 rounded-full bg-sidebar-accent xl:size-8 xl:group-data-[collapsible=icon]:size-10" />
						</div>
					</SidebarFooter>
				</>
			)}
		</Sidebar>
	);
}

const TAB_BAR =
	"fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-card px-[4px] pb-[env(safe-area-inset-bottom)] in-data-keyboard:hidden md:hidden";

/**
 * The phone's navigation. Each tab takes an equal share, and more when enlarged
 * text needs it, so a label is never cut. It leaves while the keyboard is open.
 */
export function BottomTabBar({
	pathname,
	unreadCount,
	ref,
}: {
	pathname: string;
	unreadCount: number;
	ref?: React.Ref<HTMLElement>;
}) {
	return (
		<nav ref={ref} aria-label="Main navigation" className={TAB_BAR}>
			{NAV_ITEMS.map(({ href, label, icon: Icon }) => {
				const isActive = isNavActive(href, pathname);
				const unread = href === "/admin/inbox" ? unreadCount : 0;
				return (
					<Link
						key={href}
						href={href}
						aria-current={isActive ? "page" : undefined}
						aria-label={unread > 0 ? `${label}, ${unread} unread` : undefined}
						className={cn(
							// The top padding is 0 at normal size, and room for the badge as text grows.
							"flex min-h-14 min-w-fit flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-[4px] pt-[max(0px,1rem-16px)] text-caption whitespace-nowrap state-layer focus-ring-inset",
							isActive ? "font-semibold text-accent-foreground" : "text-muted-foreground",
						)}
					>
						<span
							className={cn(
								// Pixels: the picture must not grow with the text, or four tabs outgrow the screen.
								// The badge does grow, and moves above the icon to stay in its own tab.
								// At normal size it starts where the icon ends.
								"relative flex h-[26px] w-[48px] items-center justify-center rounded-full",
								isActive && "bg-accent",
							)}
						>
							<Icon className="size-[20px]" aria-hidden="true" />
							{unread > 0 && (
								<span className="absolute bottom-[calc(100%-max(3px,28px-1rem,22px-0.6875rem))] left-[calc(50%+max(0px,32px-1rem))] flex h-4 min-w-4 translate-x-[max(-50%,90px-6rem)] items-center justify-center rounded-full bg-primary px-1 text-caption text-primary-foreground tabular-nums">
									{unreadBadge(unread)}
								</span>
							)}
						</span>
						<span>{label}</span>
					</Link>
				);
			})}
		</nav>
	);
}

/** "Page > Blocks", and below 768px "Page" alone: the h1 has the section. */
function HeaderTrail({ pathname }: { pathname: string }) {
	const item = activeNavItem(pathname);
	const section = activeSection(pathname);
	if (!item)
		return (
			<Breadcrumb className="shrink-0">
				<BreadcrumbList className="flex-nowrap whitespace-nowrap">
					<BreadcrumbItem>
						<BreadcrumbPage className="font-semibold">Page not found</BreadcrumbPage>
					</BreadcrumbItem>
				</BreadcrumbList>
			</Breadcrumb>
		);
	/** The Inbox itself. At a missing address below it, "Inbox" is the link back. */
	const isAlone = item.sections.length === 1 && !!section;
	return (
		<Breadcrumb className="shrink-0">
			<BreadcrumbList className="flex-nowrap whitespace-nowrap">
				<BreadcrumbItem>
					{isAlone ? (
						<BreadcrumbPage className="font-semibold">{item.label}</BreadcrumbPage>
					) : (
						<BreadcrumbLink
							className="flex min-h-[44px] min-w-[44px] items-center font-semibold text-foreground md:font-normal md:text-muted-foreground md:pointer-fine:min-h-6 md:pointer-fine:min-w-0"
							render={<Link href={item.href} />}
						>
							{item.label}
						</BreadcrumbLink>
					)}
				</BreadcrumbItem>
				{!isAlone && section && (
					<>
						<BreadcrumbSeparator className="hidden md:block" />
						<BreadcrumbItem className="hidden md:inline-flex">
							<BreadcrumbPage className="font-semibold">{section.label}</BreadcrumbPage>
						</BreadcrumbItem>
					</>
				)}
			</BreadcrumbList>
		</Breadcrumb>
	);
}

/** The preview below 1024px, for any page that registers one. From there it is beside the work. */
function MobilePreview() {
	const hasPreview = usePreviewRegistration() !== null;
	const isBeside = useMediaQuery(LG_QUERY, true);
	const [open, setOpen] = useState(false);
	const canOpen = hasPreview && !isBeside;
	if (open && !canOpen) setOpen(false);
	useBackToClose(open, () => setOpen(false));
	if (!canOpen) return null;
	return (
		<>
			<TooltipHint content="Show preview" side="bottom">
				<Button
					size="icon-sm"
					variant="ghost"
					// The word shows from 360px. In rem, so with larger text it is the icon alone.
					// The icon alone too on the narrowest tablets, where Share and View page need the row.
					className={cn(
						// The phone header's size. From 768px it is as high as Share beside it.
						"max-md:size-[44px]! max-md:min-h-[44px]! max-md:min-w-[44px]!",
						"@min-[22.5rem]:w-auto! @min-[22.5rem]:gap-2 @min-[22.5rem]:px-2",
						// Square when it is the icon alone: half a rem less the border.
						"md:@max-[46rem]:px-[calc(0.5rem-1px)]!",
					)}
					aria-label="Show preview"
					onClick={(event) => {
						// Safari doesn't focus a pressed button, and focus comes back to it on close.
						event.currentTarget.focus();
						setOpen(true);
					}}
				>
					<Smartphone className="size-[20px] md:size-4" aria-hidden="true" />
					<span className="hidden @min-[22.5rem]:inline md:@max-[46rem]:hidden!">Preview</span>
				</Button>
			</TooltipHint>
			<MobilePreviewSheet open={open} onOpenChange={setOpen} />
		</>
	);
}

/**
 * The work column and the preview beside it, always left aligned and together:
 * from 1280px at most 760 + 32 + 390px, or 425px for a wide preview. Without a
 * preview, a form column in Settings and a wider one for the Inbox.
 */
function MainGrid({ pathname, children }: { pathname: string; children: React.ReactNode }) {
	const reg = usePreviewRegistration();
	const alone = isNavActive("/admin/settings", pathname) ? "max-w-[760px]" : "max-w-[1120px]";
	return (
		<div
			className={cn(
				reg
					? // The preview's track is `auto`: PreviewColumn owns its width, folded or not.
						"lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start lg:gap-6 xl:grid-cols-[minmax(0,760px)_auto] xl:justify-start xl:gap-8"
					: alone,
				reg && (reg.size === "wide" ? "xl:max-w-[1217px]" : "xl:max-w-[1182px]"),
			)}
		>
			<div className="min-w-0">{children}</div>
			<PreviewColumn />
		</div>
	);
}

/** The first check got no answer. The person may well be signed in, so nobody is sent away. */
function SessionError({ isRetrying, onRetry }: { isRetrying: boolean; onRetry: () => void }) {
	const box = useRef<HTMLDivElement>(null);
	// When the retry works this screen leaves with the button that has focus.
	useLayoutEffect(() => {
		const element = box.current;
		return () => {
			if (!element?.contains(document.activeElement)) return;
			queueMicrotask(() => document.getElementById("main-content")?.focus({ preventScroll: true }));
		};
	}, []);
	return (
		<AuthFrame logoUrl={null}>
			<div ref={box}>
				<AuthView
					title="Can't check your sign-in"
					description="Try again in a moment. You may still be signed in."
					focus="heading"
				>
					<Button
						size="lg"
						className={WIDE_BUTTON}
						onClick={onRetry}
						loading={isRetrying}
						loadingText="Trying again…"
					>
						Try again
					</Button>
				</AuthView>
			</div>
		</AuthFrame>
	);
}

/**
 * The editor's frame: who may see it, the navigation for each width, the header,
 * the work column with its preview, and the parts there is exactly one of
 * (tooltips, the discard question, the offline notice). `app/admin/layout.tsx`
 * renders it and owns the metadata.
 */
export function AdminShell({
	children,
	fontClassName = "",
}: {
	children: React.ReactNode;
	fontClassName?: string;
}) {
	// Also for sign-in, setup and reset, so it stays above every return.
	useKeyboardInset();
	const router = useRouter();
	const pathname = usePathname();
	const { status, user, hadSession, isRetrying, retry } = useAdminSession();
	const isUnsaved = useAnyUnsaved();
	/** "pending" until sign-out has an answer: the page stays as it is, so a failure loses nothing. */
	const [leaving, setLeaving] = useState<"pending" | "done" | null>(null);
	const signingOut = useRef(false);
	const [registration, setRegistration] = useState<PreviewRegistration | null>(null);
	const isShort = useMediaQuery("(max-height: 30rem)");
	const headerRef = useRef<HTMLElement>(null);
	const tabBarRef = useRef<HTMLElement>(null);
	const [isTall, setIsTall] = useState(false);

	/** Not once sign-out has its answer: from then on nothing private is drawn or read. */
	const isReady = status === "ready" && leaving !== "done";
	const unreadQuery = useQuery({
		...trpc.forms.unreadCount.queryOptions(),
		enabled: isReady,
		refetchInterval: 30_000,
	});
	const settingsQuery = useQuery({ ...trpc.settings.getAll.queryOptions(), enabled: isReady });
	const settings = settingsQuery.data;
	const unreadCount = unreadQuery.data?.count ?? 0;

	// The same list proxy.ts lets through (exact path or a sub-path only).
	const isPublicRoute = isPublicAdminRoute(pathname);
	if (leaving && isPublicRoute) setLeaving(null);

	/** The session ended, but there is work on screen that a redirect would throw away. */
	const keepsWork = status === "signed-out" && hadSession && isUnsaved && leaving !== "done";
	const mustSignIn = status === "signed-out" && !keepsWork && !leaving && !isPublicRoute;
	const hasAccount = isReady || keepsWork;

	// Menus, popovers, tooltips, dialogs and sheets open inside <body>, outside the
	// frame. The class there gives them the editor's palette, radii and fonts.
	useEffect(() => {
		const classes = ["admin-scope", ...fontClassName.split(" ").filter(Boolean)];
		document.body.classList.add(...classes);
		return () => document.body.classList.remove(...classes);
	}, [fontClassName]);

	// The sticky header and the tab bar would cover a field that focus or an anchor
	// scrolls to (WCAG 2.4.11), so <html>, the scroller, is padded by their real
	// heights. A header taller than a quarter of the window, such as one with
	// enlarged text and a notice, scrolls with the page. The save bar's height is in
	// each control's own scroll margin (index.css).
	// biome-ignore lint/correctness/useExhaustiveDependencies: with an account, and after a failed check, other elements are in the page
	useEffect(() => {
		const header = headerRef.current;
		if (isPublicRoute || !header) return;
		const root = document.documentElement.style;
		const measure = () => {
			const height = header.offsetHeight;
			const tall = height > window.innerHeight / 4;
			setIsTall(tall);
			root.scrollPaddingTop = `${(isShort || tall ? 0 : height) + 12}px`;
			root.setProperty("--shell-header-height", `${isShort || tall ? 0 : height}px`);
			root.scrollPaddingBottom = `${(tabBarRef.current?.offsetHeight ?? 0) + 12}px`;
		};
		measure();
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
		observer?.observe(header);
		if (tabBarRef.current) observer?.observe(tabBarRef.current);
		window.addEventListener("resize", measure);
		return () => {
			observer?.disconnect();
			window.removeEventListener("resize", measure);
			root.scrollPaddingTop = "";
			root.removeProperty("--shell-header-height");
			root.scrollPaddingBottom = "";
		};
	}, [isPublicRoute, isShort, hasAccount, status]);

	const redirected = useRef(false);
	useEffect(() => {
		if (!mustSignIn) {
			redirected.current = false;
			return;
		}
		if (redirected.current) return;
		redirected.current = true;
		// Same `?from=` as proxy.ts, so signing in returns to this page.
		const from = signInFrom(pathname, new URLSearchParams(window.location.search));
		router.replace(`/admin/login?from=${encodeURIComponent(from)}`);
	}, [mustSignIn, pathname, router]);

	async function handleSignOut() {
		if (signingOut.current || !(await requestDiscard()) || signingOut.current) return;
		signingOut.current = true;
		setLeaving("pending");
		try {
			// HTTP failures resolve with `error`; only a network failure throws.
			const { error } = await authClient.signOut();
			// A session that had already ended is what was asked for.
			if (error && error.status !== 401 && isReady) throw error;
			setLeaving("done");
			router.push("/admin/login");
		} catch {
			setLeaving(null);
			notify.error("Couldn't sign out. Check your connection and try again.");
		} finally {
			signingOut.current = false;
		}
	}

	if (isPublicRoute) {
		return <div className={cn("admin-scope min-h-dvh", fontClassName)}>{children}</div>;
	}

	if (status === "error") {
		return (
			<div className={cn("admin-scope bg-background", fontClassName)}>
				<SessionError isRetrying={isRetrying} onRetry={() => void retry()} />
			</div>
		);
	}

	let account: Account | null = null;
	if (user && hasAccount) {
		const email = (user.email ?? "").trim();
		const typed = (user.name ?? "").trim();
		account = {
			email,
			name: typed.toLowerCase() === email.toLowerCase() ? "" : typed,
			// Never the account's own image: no screen shows it or can change it.
			photo: settings ? settings.avatar_url || "" : settingsQuery.isError ? "" : undefined,
			profileName: settings?.profile_name,
		};
	}

	return (
		<TooltipProvider delay={400} closeDelay={0}>
			<PreviewSlotSetter value={setRegistration}>
				<PreviewSlotState value={registration}>
					<SidebarProvider
						className={cn("admin-scope min-h-dvh bg-background", fontClassName)}
						style={{ "--sidebar-width": "14rem" } as React.CSSProperties}
					>
						{/* Light on dark in both modes: from md it appears over the sidebar. */}
						<a
							href="#main-content"
							className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:rounded-md focus:bg-sidebar-foreground focus:px-4 focus:py-3 focus:text-ui focus:font-medium focus:text-sidebar focus:shadow-overlay focus-ring"
						>
							Skip to main content
						</a>

						{/* One navigation per width: below 768px the tab bar, above it this. */}
						<div className="hidden md:contents">
							<AdminSidebar
								pathname={pathname}
								unreadCount={unreadCount}
								logoUrl={settings?.branding_logo_url || ""}
								siteName={settings?.branding_site_name || "LinkDen"}
								account={account}
								onSignOut={handleSignOut}
							/>
						</div>

						<SidebarInset className="min-w-0">
							<header
								ref={headerRef}
								className={cn(
									"@container sticky top-0 z-30 border-b border-border bg-card short:static",
									isTall && "static",
								)}
							>
								{/* Contents that don't fit wrap to a second line, the destination first. On a
								    phone the space around them is in px, so only the words grow. */}
								<div className="flex min-h-16 flex-wrap items-center gap-x-[4px] px-[16px] py-1 max-md:min-h-[64px] max-md:py-[4px] sm:px-6 md:gap-x-2 lg:px-8">
									{account ? (
										<>
											<SidebarTrigger className="-ms-2 hidden xl:inline-flex" />
											<HeaderTrail pathname={pathname} />
											<div className="ms-auto flex max-w-full min-w-0 flex-wrap items-center justify-end gap-[4px] md:gap-2">
												<StatePill />
												<MobilePreview />
												<SharePopover />
												<a
													href={env.NEXT_PUBLIC_SITE_URL}
													target="_blank"
													rel="noopener noreferrer"
													className={cn(
														buttonVariants({ size: "sm", variant: "outline" }),
														// Share has the same link, so it leaves first when there is little room.
														"max-md:hidden @max-[32rem]:hidden",
													)}
												>
													<ArrowUpRight aria-hidden="true" />
													View page
													<span className="sr-only"> (opens in new tab)</span>
												</a>
												<span className="contents md:hidden">
													<HeaderAccount account={account} onSignOut={handleSignOut} />
												</span>
											</div>
										</>
									) : (
										// Where the account button will be: 32px in the middle of its 44px.
										<Skeleton
											aria-hidden="true"
											className="ms-auto me-[6px] size-[32px] rounded-full md:hidden"
										/>
									)}
								</div>
								{account && <OfflineNotice />}
							</header>

							<main
								id="main-content"
								tabIndex={-1}
								className="w-full flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 lg:py-8"
							>
								{account ? (
									<MainGrid pathname={pathname}>{children}</MainGrid>
								) : (
									<div className="max-w-[760px]">
										<LoadingRegion
											label={leaving === "done" ? "Signing out…" : "Loading the editor…"}
										>
											<Skeleton className="mb-2 h-8 w-40 max-w-full" />
											<Skeleton className="mb-6 h-5 w-64 max-w-full" />
											<SettingsSkeleton />
										</LoadingRegion>
									</div>
								)}
							</main>
							{account && (
								<AdminFooter brandingEnabled={settings?.admin_branding_enabled !== "false"} />
							)}
						</SidebarInset>

						{account ? (
							<BottomTabBar ref={tabBarRef} pathname={pathname} unreadCount={unreadCount} />
						) : (
							<div aria-hidden="true" className={cn(TAB_BAR, "min-h-14")} />
						)}
					</SidebarProvider>
				</PreviewSlotState>
			</PreviewSlotSetter>
			<DiscardDialogHost />
		</TooltipProvider>
	);
}
