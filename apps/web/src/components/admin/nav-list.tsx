import { Inbox, type LucideIcon, Palette, PanelTop, Settings } from "lucide-react";
import type { Metadata, Route } from "next";

export interface NavSection {
	href: Route;
	label: string;
	description: string;
	/** Saves here reach visitors, so the header says when they see a change. */
	saves?: "blocks" | "form";
}

export interface NavItem {
	href: Route;
	label: string;
	icon: LucideIcon;
	/** The first one is the destination's own address. */
	sections: readonly NavSection[];
}

/** The one source for the sidebar, phone tabs, breadcrumb, section tabs, h1 and browser tab. */
export const NAV_ITEMS: readonly NavItem[] = [
	{
		href: "/admin/links",
		label: "Page",
		icon: PanelTop,
		sections: [
			{
				href: "/admin/links",
				label: "Blocks",
				description: "Add, order and hide what's on your page.",
				saves: "blocks",
			},
			{
				href: "/admin/links/profile",
				label: "Profile",
				description: "Your photo, name and bio.",
				saves: "form",
			},
			{
				href: "/admin/links/social",
				label: "Social links",
				description: "Icons that link to your accounts.",
				saves: "form",
			},
		],
	},
	{
		href: "/admin/design",
		label: "Design",
		icon: Palette,
		sections: [
			{
				href: "/admin/design",
				label: "Theme",
				description: "Colors and layout for your page.",
				saves: "form",
			},
			{
				href: "/admin/design/banner",
				label: "Banner",
				description: "The image or pattern at the top of your page.",
				saves: "form",
			},
			{
				href: "/admin/design/branding",
				label: "Branding",
				description: "Site name, logo, footer, privacy and contact card.",
				saves: "form",
			},
			{
				href: "/admin/design/seo",
				label: "Sharing",
				description: "How your page looks in search and when shared.",
				saves: "form",
			},
		],
	},
	{
		href: "/admin/inbox",
		label: "Inbox",
		icon: Inbox,
		sections: [
			{
				href: "/admin/inbox",
				label: "Inbox",
				description: "Messages from your contact form.",
			},
		],
	},
	{
		href: "/admin/settings",
		label: "Settings",
		icon: Settings,
		sections: [
			{
				href: "/admin/settings",
				label: "Account",
				description: "Your sign-in and time zone.",
			},
			{
				href: "/admin/settings/email",
				label: "Email",
				description: "How LinkDen sends you email.",
			},
			{
				href: "/admin/settings/integrations",
				label: "Spam protection",
				description: "Help keep bots out of your contact form.",
				saves: "form",
			},
			{
				href: "/admin/settings/wallet",
				label: "Wallet pass",
				description: "Design and download your Apple Wallet pass.",
			},
			{
				href: "/admin/settings/data",
				label: "Data",
				description: "Back up, restore or delete your content.",
			},
		],
	},
];

export function isNavActive(href: string, pathname: string) {
	return pathname === href || pathname.startsWith(`${href}/`);
}

/** The destination that owns `pathname` (section routes included), if any. */
export function activeNavItem(pathname: string) {
	return NAV_ITEMS.find((item) => isNavActive(item.href, pathname));
}

/** The section `pathname` shows. None for an address inside a destination that doesn't exist. */
export function activeSection(pathname: string) {
	return activeNavItem(pathname)?.sections.find((section) => section.href === pathname);
}

/**
 * "{Section} · {Destination} · LinkDen" for a destination layout. The editor's
 * layout adds the last part to `default`; `template` serves the layouts below.
 */
export function destinationMetadata(href: string): Metadata {
	const item = activeNavItem(href);
	const first = item?.sections[0];
	if (!item || !first) return {};
	if (first.label === item.label) return { title: item.label };
	return {
		title: {
			template: `%s · ${item.label} · LinkDen`,
			default: `${first.label} · ${item.label}`,
		},
	};
}

/** The section's own word. The destination's template adds the rest. */
export function sectionMetadata(href: string): Metadata {
	return { title: activeSection(href)?.label };
}
