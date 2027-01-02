import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import AdminLayout, { metadata } from "../layout";

vi.mock("next/font/google", () => ({
	Montserrat: () => ({ variable: "heading__variable" }),
	Roboto: () => ({ variable: "body__variable" }),
}));
vi.mock("@/components/admin/admin-shell", () => ({
	AdminShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/admin/admin-theme-color", () => ({ AdminThemeColor: () => null }));
vi.mock("@/components/providers", () => ({
	default: ({ children }: { children: React.ReactNode }) => children,
}));

it("says that the editor needs JavaScript, and hides the rest without it", () => {
	// jsdom runs scripts, so it reads what is inside a noscript as text: give it another name.
	const html = renderToStaticMarkup(<AdminLayout>editor</AdminLayout>);
	const page = new DOMParser().parseFromString(
		html.replaceAll("noscript>", "x-notice>"),
		"text/html",
	);
	const notice = page.querySelector("x-notice");
	expect([...(notice?.querySelectorAll("h1") ?? [])].map((title) => title.textContent)).toEqual([
		"The editor needs JavaScript",
	]);
	expect(notice?.textContent).toContain("Turn it on in your browser, then load this page again.");
	expect(notice?.closest("[data-ld-needs-js]")).toBeNull();
	const mains = [...page.querySelectorAll("main")];
	expect(mains.map((main) => main.textContent)).toEqual(["editor"]);
	expect(mains[0]?.closest("[data-ld-needs-js]")).toBeTruthy();
	expect(notice?.querySelector('[role="main"] h1')).toBeTruthy();
});

it("leaves the iPhone's status bar to the system", () => {
	expect(metadata.appleWebApp).toMatchObject({ statusBarStyle: "default" });
});
