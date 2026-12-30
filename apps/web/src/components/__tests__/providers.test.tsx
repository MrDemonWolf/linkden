import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/utils/trpc", async () => {
	const { QueryClient } = await import("@tanstack/react-query");
	return { queryClient: new QueryClient(), trpcClient: {} };
});
vi.mock("@tanstack/react-query-devtools", () => ({ ReactQueryDevtools: () => null }));
vi.mock("next/font/google", () => ({
	Montserrat: () => ({ variable: "heading" }),
	Roboto: () => ({ variable: "body" }),
}));
vi.mock("@/components/admin/admin-shell", () => ({
	AdminShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/admin/admin-theme-color", () => ({ AdminThemeColor: () => null }));

import { useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import AdminLayout, { viewport } from "@/app/admin/layout";
import Providers from "../providers";
import { COLOR_MODE_COOKIE, PublicRouteModeScript } from "../public/color-mode-script";

const root = document.documentElement;
const html = () => [root.className, root.style.colorScheme];

function AdminToggle() {
	const { setTheme } = useTheme();
	useQueryClient();
	return (
		<button type="button" onClick={() => setTheme("light")}>
			Light
		</button>
	);
}

describe("Providers", () => {
	beforeEach(() => {
		localStorage.clear();
		vi.stubGlobal("matchMedia", () => ({
			matches: false,
			addListener: () => {},
			removeListener: () => {},
			addEventListener: () => {},
			removeEventListener: () => {},
		}));
		root.removeAttribute("class");
		root.removeAttribute("style");
	});
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it("starts the editor in dark and keeps the owner's choice", () => {
		render(
			<Providers>
				<AdminToggle />
			</Providers>,
		);
		expect(html()).toEqual(["dark", "dark"]);
		act(() => screen.getByRole("button", { name: "Light" }).click());
		expect(html()).toEqual(["light", "light"]);
		expect(localStorage.getItem("theme")).toBe("light");
	});

	it("shows toasts in the editor's own look", async () => {
		render(<Providers>page</Providers>);
		act(() => void toast.success("Saved"));
		const row = (await screen.findByText("Saved")).closest("[data-sonner-toast]");
		expect(row).toBeInTheDocument();
		// Sonner leaves the attribute off unless a caller asks for its tinted look.
		expect(row).not.toHaveAttribute("data-rich-colors", "true");
	});

	it("the admin layout mounts them; the root layout, which visitors get, does not", () => {
		// The toggle throws without the data library.
		render(
			<AdminLayout>
				<AdminToggle />
			</AdminLayout>,
		);
		expect(screen.getByRole("main")).toContainElement(screen.getByRole("button"));
		const rootLayout = readFileSync(path.resolve(__dirname, "../../app/layout.tsx"), "utf8");
		expect(rootLayout).not.toMatch(/components\/providers/);
	});

	it("lets the on-screen keyboard shrink the editor on Android", () => {
		expect(viewport.interactiveWidget).toBe("resizes-content");
	});
});

describe("PublicRouteModeScript", () => {
	const paint = (path: string, systemDark = false) => {
		root.removeAttribute("class");
		root.removeAttribute("style");
		vi.stubGlobal("matchMedia", () => ({ matches: systemDark }));
		window.history.replaceState(null, "", path);
		const { container } = render(<PublicRouteModeScript />);
		// biome-ignore lint/security/noGlobalEval: runs the component's own inline script
		window.eval(container.querySelector("script")?.textContent ?? "");
		return html();
	};
	beforeEach(() => localStorage.clear());
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		localStorage.clear();
		// biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
		document.cookie = `${COLOR_MODE_COOKIE}=; path=/; max-age=0`;
		window.history.replaceState(null, "", "/");
	});

	it("paints a public route from the visitor's cookie, else the system", () => {
		localStorage.setItem("theme", "light");
		expect(paint("/missing", true)).toEqual(["dark", "dark"]);
		expect(paint("/missing")).toEqual(["light", "light"]);
		// biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
		document.cookie = `${COLOR_MODE_COOKIE}=dark; path=/`;
		expect(paint("/missing")).toEqual(["dark", "dark"]);
	});

	it("paints an /admin route from the admin's stored theme", () => {
		// biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
		document.cookie = `${COLOR_MODE_COOKIE}=light; path=/`;
		expect(paint("/admin/x")).toEqual(["dark", "dark"]);
		localStorage.setItem("theme", "light");
		expect(paint("/admin/x", true)).toEqual(["light", "light"]);
		localStorage.setItem("theme", "system");
		expect(paint("/admin/x", true)).toEqual(["dark", "dark"]);
		expect(paint("/admin/x")).toEqual(["light", "light"]);
	});

	it("still paints a mode where cookies and storage are refused", () => {
		const refuse = () => {
			throw new DOMException("refused", "SecurityError");
		};
		vi.spyOn(document, "cookie", "get").mockImplementation(refuse);
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
		expect(paint("/missing", true)).toEqual(["dark", "dark"]);
		expect(paint("/admin/x")).toEqual(["dark", "dark"]);
	});
});
