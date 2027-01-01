import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({ value: "/some-page" }));
vi.mock("@linkden/env/web", () => ({ env: { NEXT_PUBLIC_SITE_URL: "https://page.example.test" } }));
vi.mock("next/font/google", () => ({
	Montserrat: () => ({ variable: "heading__variable" }),
	Roboto: () => ({ variable: "body__variable" }),
}));
vi.mock("next/navigation", () => ({
	usePathname: () => pathname.value,
	useRouter: () => ({ refresh: vi.fn() }),
}));

import RootError from "@/app/error";
import NotFound, { metadata as notFoundMetadata } from "@/app/not-found";
import OfflinePage, { metadata as offlineMetadata } from "@/app/offline/page";
import { BrandPage } from "../brand-page";

const rootError = () => <RootError error={new Error("boom")} reset={vi.fn()} />;

describe("404, root error and offline pages", () => {
	beforeAll(() => import("../branded-error"), 60_000);
	beforeEach(() => {
		pathname.value = "/some-page";
		vi.spyOn(console, "error").mockImplementation(() => {});
	});
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it.each([
		["404", () => <NotFound />, "Page not found (404)", "The trail ends here"],
		["root error", rootError, "Something went wrong", "The lights went out"],
		["offline", () => <OfflinePage />, "No connection to this site", "Can't reach this page"],
	])(
		"the %s page has the editor's palette, fonts and a hidden scene",
		async (_, page, label, title) => {
			render(page());
			// The root error page loads its message on demand.
			const main = await screen.findByRole("main");
			expect(main.className.split(" ")).toEqual(
				expect.arrayContaining([
					"admin-scope",
					"bg-background",
					"text-foreground",
					"heading__variable",
					"body__variable",
				]),
			);
			// Safari on iPhone takes the color of its own top and bottom bar from these two.
			expect(main.className).toContain("sticky top-[-9999px]");
			expect(main.lastElementChild?.className).toContain("sticky bottom-[-9999px]");
			expect(main.querySelectorAll("svg.den-scene[aria-hidden='true']")).toHaveLength(1);
			// A list of headings still carries the plain fact.
			expect(screen.getByRole("heading").textContent).toBe(`${label} ${title}`);
			expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
		},
	);

	it("keeps the tab titles plain", () => {
		expect(notFoundMetadata.title).toBe("Page not found");
		expect(offlineMetadata.title).toBe("Can't reach this page");
	});

	it("never blames the reader's connection when only this site may be down", () => {
		const { container } = render(<OfflinePage />);
		expect(container.textContent).toContain(
			"Check your Wi-Fi or mobile data, then try again. If other sites open, this one may be down for now.",
		);
		expect(container.textContent).not.toMatch(/offline/i);
		// With enlarged text a line must not end in "Wi-".
		expect(screen.getByText("Wi-Fi").className).toContain("whitespace-nowrap");
	});

	it("lets the sky shrink before the message moves", () => {
		const { container } = render(<NotFound />);
		const classes = screen.getByRole("main").className.split(" ");
		expect(classes).toEqual(expect.arrayContaining(["flex-col", "before:min-h-4"]));
		expect(classes.filter((name) => name.includes("grid-rows-"))).toEqual([]);
		expect(container.querySelector(".den-scene + div")!.className).toContain("min-h-max");
	});

	it("lets the outage card's button wrap", () => {
		pathname.value = "/";
		render(rootError());
		const classes = screen.getByRole("button", { name: "Try again" }).className.split(" ");
		expect(classes).toEqual(
			expect.arrayContaining(["whitespace-normal", "max-w-full", "min-h-11"]),
		);
		expect(classes).not.toContain("whitespace-nowrap");
		expect(classes).not.toContain("h-11");
	});

	it("only pages that appear without a page load are read out at once", async () => {
		render(<NotFound />);
		expect(screen.queryByRole("alert")).toBeNull();
		cleanup();
		render(<OfflinePage />);
		expect(screen.queryByRole("alert")).toBeNull();
		cleanup();
		render(rootError());
		expect(
			within(await screen.findByRole("alert")).getByRole("heading", { level: 1 }),
		).toBeTruthy();
	});

	it("gives way to the message at 400% zoom, and lets a long button wrap", () => {
		const { container } = render(<NotFound />);
		// The browser applies these; here they only must not get lost.
		expect(container.querySelector(".den-scene")!.getAttribute("class")).toContain(
			"[@media(max-height:380px)_and_(max-width:480px)]:hidden!",
		);
		expect(screen.getByRole("link").parentElement!.className).toContain(
			"[@media(max-height:380px)_and_(max-width:480px)]:mt-3",
		);
		expect(screen.getByRole("link").parentElement!.className).toContain(
			"[&>:is(a,button)]:whitespace-normal",
		);
	});

	it("announces the message without its buttons", () => {
		render(
			<BrandPage
				scene="trail"
				label="Label"
				title="Title"
				announce
				actions={<button type="button">Go</button>}
			>
				Body
			</BrandPage>,
		);
		const alert = screen.getByRole("alert");
		expect(alert.textContent).toBe("Label TitleBody");
		expect(within(alert).queryByRole("button")).toBeNull();
	});

	it("the card that stands in for the owner's page stays unbranded", () => {
		pathname.value = "/";
		render(rootError());
		const main = screen.getByRole("main");
		expect(main.className).not.toContain("admin-scope");
		expect(main.querySelector(".den-scene, img, svg title")).toBeNull();
		expect(main.textContent).not.toMatch(/linkden|wolf|den\b|connection/i);
		expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("This page didn't load");
		expect(within(screen.getByRole("alert")).queryByRole("button")).toBeNull();
		expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
		expect(document.title).toBe("This page didn't load");
	});
});
