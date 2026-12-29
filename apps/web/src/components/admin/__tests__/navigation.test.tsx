import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BottomTabBar } from "../admin-shell";
import {
	activeNavItem,
	activeSection,
	destinationMetadata,
	isNavActive,
	NAV_ITEMS,
	sectionMetadata,
} from "../nav-list";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/links", useRouter: () => ({}) }));
vi.mock("@linkden/env/web", () => ({
	env: {
		NEXT_PUBLIC_SERVER_URL: "http://localhost:3000",
		NEXT_PUBLIC_SITE_URL: "http://localhost:3001",
	},
}));
afterEach(cleanup);

describe("shared admin navigation", () => {
	it("holds every destination and section, in order", () => {
		expect(NAV_ITEMS.map((item) => [item.label, item.sections.map((s) => s.label)])).toEqual([
			["Page", ["Blocks", "Profile", "Social links"]],
			["Design", ["Theme", "Banner", "Branding", "Sharing"]],
			["Inbox", ["Inbox"]],
			["Settings", ["Account", "Email", "Spam protection", "Wallet pass", "Data"]],
		]);
		for (const item of NAV_ITEMS) expect(item.sections[0]?.href).toBe(item.href);
	});

	it("finds the destination and section of an address", () => {
		expect(activeNavItem("/admin/links/social")?.label).toBe("Page");
		expect(activeSection("/admin/links/social")?.label).toBe("Social links");
		expect(activeSection("/admin/links")?.label).toBe("Blocks");
		expect(activeNavItem("/admin/insights")).toBeUndefined();
		// A made-up address inside Settings is not the Account page.
		expect(activeNavItem("/admin/settings/nope")?.label).toBe("Settings");
		expect(activeSection("/admin/settings/nope")).toBeUndefined();
		for (const [pathname, label] of [
			["/admin/links/profile/nope", "Page"],
			["/admin/settings/email/nope", "Settings"],
			["/admin/inbox/nope", "Inbox"],
		] as const) {
			expect(activeNavItem(pathname)?.label).toBe(label);
			expect(activeSection(pathname)).toBeUndefined();
		}
		expect(isNavActive("/admin/links", "/admin/links-extra")).toBe(false);
	});

	it("titles each browser tab '{Section} · {Destination} · LinkDen'", () => {
		// The editor's own layout adds "· LinkDen" to `default`.
		expect(destinationMetadata("/admin/links").title).toEqual({
			template: "%s · Page · LinkDen",
			default: "Blocks · Page",
		});
		expect(destinationMetadata("/admin/inbox").title).toBe("Inbox");
		expect(sectionMetadata("/admin/design/seo").title).toBe("Sharing");
		expect(sectionMetadata("/admin/settings/integrations").title).toBe("Spam protection");
	});
});

describe("phone tabs", () => {
	it("shows all four destinations with their words, and no More menu", () => {
		render(<BottomTabBar pathname="/admin/design/banner" unreadCount={2} />);
		const links = screen.getAllByRole("link");
		expect(links.map((link) => link.getAttribute("href"))).toEqual([
			"/admin/links",
			"/admin/design",
			"/admin/inbox",
			"/admin/settings",
		]);
		expect(screen.queryByRole("button")).toBeNull();
		for (const link of links) {
			expect(link.className).toContain("min-h-14");
			expect(link.innerHTML).not.toContain("truncate");
			expect(link.className).toContain("px-[4px] pt-[max(0px,1rem-16px)]");
		}
		// Beside the icon, and above it as text grows, so it stays inside the Inbox tab.
		const badge = screen.getByText("2").className;
		expect(badge).toContain("translate-x-[max(-50%,90px-6rem)]");
		expect(badge).toContain("bottom-[calc(100%-max(3px,28px-1rem,22px-0.6875rem))]");
		expect(badge).not.toContain("left-[28px]");
		const design = screen.getByRole("link", { name: "Design" });
		expect(design.getAttribute("aria-current")).toBe("page");
		expect(design.className).toContain("font-semibold");
		expect(screen.getByRole("link", { name: "Inbox, 2 unread" }).textContent).toContain("Inbox");
	});

	it("leaves while the on-screen keyboard is open", () => {
		render(<BottomTabBar pathname="/admin/links" unreadCount={0} />);
		expect(screen.getByRole("navigation").className).toContain("in-data-keyboard:hidden");
	});
});
