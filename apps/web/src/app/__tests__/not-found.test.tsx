import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
	NEXT_PUBLIC_SITE_URL: "https://page.example.test" as string | undefined,
}));
vi.mock("@linkden/env/web", () => ({ env }));
vi.mock("next/font/google", () => ({
	Montserrat: () => ({ variable: "heading__variable" }),
	Roboto: () => ({ variable: "body__variable" }),
}));

/** The address is worked out once, when the page's module loads. */
async function renderNotFound() {
	vi.resetModules();
	const { default: NotFound } = await import("../not-found");
	render(<NotFound />);
}

afterEach(() => {
	cleanup();
	vi.unstubAllEnvs();
	env.NEXT_PUBLIC_SITE_URL = "https://page.example.test";
});

describe("the 404 page's way home", () => {
	it("is a plain link to / while the page and the editor share an address", async () => {
		vi.stubEnv("LINKDEN_SERVING_MODE", "direct");
		await renderNotFound();
		const link = screen.getByRole("link", { name: "Go to the home page" });
		expect(link.tagName).toBe("A");
		expect(link.getAttribute("href")).toBe("/");
		// Pointing at it turns up the light in the den.
		expect(link.hasAttribute("data-home")).toBe(true);
	});

	it("is the public address when / is the owner's sign-in", async () => {
		vi.stubEnv("LINKDEN_SERVING_MODE", "split");
		await renderNotFound();
		expect(screen.getByRole("link").getAttribute("href")).toBe("https://page.example.test");
	});

	it("is left out when that address is unknown", async () => {
		vi.stubEnv("LINKDEN_SERVING_MODE", "split");
		env.NEXT_PUBLIC_SITE_URL = undefined;
		await renderNotFound();
		expect(screen.queryByRole("link")).toBeNull();
		expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
	});

	it("is a full page load: the public page's inline script runs only then", () => {
		const source = readFileSync(resolve(process.cwd(), "apps/web/src/app/not-found.tsx"), "utf8");
		expect(source).not.toMatch(/next\/(?:link|navigation|router)/);
	});
});
