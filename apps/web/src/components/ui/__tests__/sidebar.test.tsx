import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	Sidebar,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarProvider,
	SidebarRail,
	SidebarTrigger,
	useSidebar,
} from "../sidebar";

function Probe() {
	const { state, openMobile } = useSidebar();
	return (
		<>
			<p data-testid="state">{state}</p>
			<p data-testid="mobile">{String(openMobile)}</p>
			<input aria-label="Bio" />
			<SidebarTrigger />
		</>
	);
}
const renderProbe = () =>
	render(
		<SidebarProvider>
			<Probe />
		</SidebarProvider>,
	);
const state = () => screen.getByTestId("state").textContent;
const pressShortcut = () =>
	act(() => {
		fireEvent.keyDown(document.body, { key: "b", ctrlKey: true });
	});

/** Answers width queries the way a window this wide would. */
function setWidth(width: number) {
	vi.stubGlobal("matchMedia", (query: string) => {
		const min = /min-width: (\d+)px/.exec(query);
		const max = /max-width: (\d+)px/.exec(query);
		return {
			matches: min ? width >= Number(min[1]) : max ? width <= Number(max[1]) : false,
			media: query,
			addEventListener: () => {},
			removeEventListener: () => {},
		};
	});
}

function clearCookie() {
	// biome-ignore lint/suspicious/noDocumentCookie: test fixture reset
	document.cookie = "sidebar_state=; path=/; max-age=0";
}
function seedCookie(value: string) {
	// biome-ignore lint/suspicious/noDocumentCookie: seeding the persisted state
	document.cookie = `sidebar_state=${value}; path=/`;
}

beforeEach(() => {
	setWidth(1280);
	clearCookie();
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	clearCookie();
});

describe("SidebarProvider", () => {
	it("restores the persisted collapsed state on mount", () => {
		seedCookie("false");
		renderProbe();
		expect(state()).toBe("collapsed");
	});

	it("starts from defaultOpen when nothing was saved", () => {
		renderProbe();
		expect(state()).toBe("expanded");
	});

	it("toggles on Ctrl+B outside text fields and persists the result", () => {
		renderProbe();
		pressShortcut();
		expect(state()).toBe("collapsed");
		expect(document.cookie).toContain("sidebar_state=false");
	});

	it("leaves Ctrl+B to the text field when typing", () => {
		renderProbe();
		const event = new KeyboardEvent("keydown", { key: "b", ctrlKey: true, bubbles: true });
		act(() => {
			screen.getByLabelText("Bio").dispatchEvent(event);
		});
		expect(event.defaultPrevented).toBe(false);
		expect(state()).toBe("expanded");
	});

	it("is always the rail from 768 to 1279px, whatever was saved, and does not fold", () => {
		seedCookie("true");
		setWidth(1279);
		renderProbe();
		expect(state()).toBe("collapsed");
		pressShortcut();
		expect(state()).toBe("collapsed");
		expect(document.cookie).toContain("sidebar_state=true");
	});

	it("ignores the shortcut below 768px, where only the button opens the drawer", () => {
		setWidth(767);
		renderProbe();
		pressShortcut();
		expect(screen.getByTestId("mobile").textContent).toBe("false");
		fireEvent.click(screen.getByRole("button", { name: /sidebar$/ }));
		expect(screen.getByTestId("mobile").textContent).toBe("true");
	});

	it("names the trigger after what it does", () => {
		renderProbe();
		const trigger = screen.getByRole("button", { name: "Collapse sidebar" });
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(trigger);
		expect(screen.getByRole("button", { name: "Expand sidebar" })).toBe(trigger);
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
	});

	it.each(["http:", "https:"])("saves the state for this site only (%s)", (protocol) => {
		const write = vi.spyOn(document, "cookie", "set");
		const { location } = window;
		vi.stubGlobal(
			"location",
			new Proxy(location, {
				get: (target, key) => (key === "protocol" ? protocol : Reflect.get(target, key)),
			}),
		);
		renderProbe();
		pressShortcut();
		const written = write.mock.calls.at(-1)?.[0] ?? "";
		expect(written).toContain("sidebar_state=false; path=/");
		expect(written).toContain("SameSite=Lax");
		expect(written.includes("Secure")).toBe(protocol === "https:");
	});
});

describe("the server's HTML", () => {
	const ui = (
		<SidebarProvider>
			<Sidebar collapsible="icon" />
		</SidebarProvider>
	);

	it.each([
		["false", "collapsed", "icon"],
		["true", "expanded", ""],
	])("is drawn as saved before the first paint (%s)", async (saved, dataState, collapsible) => {
		seedCookie(saved);
		const container = document.body.appendChild(document.createElement("div"));
		container.innerHTML = renderToString(ui);
		const sidebar = container.querySelector<HTMLElement>('[data-slot="sidebar"]')!;
		const script = sidebar.querySelector("script")!;
		vi.spyOn(document, "currentScript", "get").mockReturnValue(script);
		// The parser runs it as it meets it. innerHTML doesn't.
		new Function(script.textContent ?? "")();
		expect([sidebar.dataset.state, sidebar.dataset.collapsible]).toEqual([dataState, collapsible]);

		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const root = await act(async () => hydrateRoot(container, ui));
		expect(error).not.toHaveBeenCalled();
		expect(sidebar.isConnected).toBe(true);
		expect([sidebar.dataset.state, sidebar.dataset.collapsible]).toEqual([dataState, collapsible]);
		expect(container.querySelector("script")).toBeNull();
		act(() => root.unmount());
		container.remove();
	});
});

describe("SidebarRail", () => {
	it("the edge strip is for a mouse only and 24px wide", () => {
		render(
			<SidebarProvider>
				<SidebarRail />
			</SidebarProvider>,
		);
		// The header has the one button that screen readers get.
		expect(screen.queryByRole("button")).toBeNull();
		const strip = screen.getByTitle("Collapse sidebar");
		expect(fireEvent.mouseDown(strip)).toBe(false);
		const classes = [...strip.classList];
		expect(classes).toEqual(expect.arrayContaining(["hidden", "xl:pointer-fine:flex", "w-6"]));
		for (const old of ["sm:flex", "w-4", "ltr:-translate-x-1/2"])
			expect(classes).not.toContain(old);
		expect(strip.tabIndex).toBe(-1);
	});
});

describe("SidebarMenuBadge", () => {
	it("keeps the count clear of the icon on the rail", () => {
		render(<SidebarMenuBadge>42</SidebarMenuBadge>);
		const classes = [...screen.getByText("42").classList];
		expect(classes).toEqual(
			expect.arrayContaining([
				"group-data-[collapsible=icon]:left-[2.625rem]",
				"group-data-[collapsible=icon]:h-4",
				"group-data-[collapsible=icon]:px-0.5",
			]),
		);
		expect(classes).not.toContain("group-data-[collapsible=icon]:left-9");
	});
});

describe("SidebarMenuButton", () => {
	it("marks the active destination with aria-current", () => {
		render(
			<SidebarProvider>
				<SidebarMenuButton isActive>Links</SidebarMenuButton>
				<SidebarMenuButton>Design</SidebarMenuButton>
			</SidebarProvider>,
		);
		expect(screen.getByRole("button", { name: "Links" }).getAttribute("aria-current")).toBe("page");
		expect(screen.getByRole("button", { name: "Design" }).hasAttribute("aria-current")).toBe(false);
	});

	it("selected and disabled items keep their fill and full-strength text", () => {
		const source = readFileSync(join(__dirname, "../sidebar.tsx"), "utf8");
		expect(source).not.toMatch(
			/hover:bg-sidebar-accent|(?<!data-)active:bg-sidebar-accent|focus-visible:(ring)|transition-(all)|opacity-50|outline-(hidden|none)|size-8!/,
		);
		render(
			<SidebarProvider>
				<SidebarMenuButton isActive>Active</SidebarMenuButton>
				<SidebarMenuButton disabled>Off</SidebarMenuButton>
				<SidebarMenuButton size="lg">Account</SidebarMenuButton>
			</SidebarProvider>,
		);
		const classes = (name: string) => [...screen.getByRole("button", { name }).classList];
		for (const name of ["Active", "Off", "Account"]) {
			expect(classes(name)).toEqual(expect.arrayContaining(["state-layer", "focus-ring-inset"]));
			expect(classes(name).join(" ")).not.toMatch(/size-8!|opacity-/);
		}
		expect(classes("Active")).toContain("data-active:bg-sidebar-accent");
		expect(classes("Active")).toContain("data-active:font-semibold");
		expect(classes("Off")).toContain("disabled:text-muted-foreground");
	});
});
