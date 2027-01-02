import { describe, expect, it } from "vitest";
import { cn } from "../utils";

describe("cn", () => {
	it("preserves custom font sizes beside semantic text colors", () => {
		for (const size of ["h1", "h2", "body", "small", "micro"]) {
			expect(cn(`text-${size}`, "text-muted-foreground")).toBe(
				`text-${size} text-muted-foreground`,
			);
		}
	});

	it("keeps the editor's type roles beside a text color, in either order", () => {
		for (const size of ["title", "title-sm", "heading", "ui", "helper", "caption"]) {
			expect(cn(`text-${size}`, "text-muted-foreground")).toBe(
				`text-${size} text-muted-foreground`,
			);
			expect(cn("text-destructive", `text-${size}`)).toBe(`text-destructive text-${size}`);
			expect(cn("text-sm", `text-${size}`)).toBe(`text-${size}`);
		}
	});

	it.each([
		[
			"text-sm",
			["title", "title-sm", "heading", "ui", "helper", "caption"].map((s) => `text-${s}`),
		],
		["shadow-md", ["shadow-card", "shadow-surface", "shadow-overlay", "shadow-modal"]],
		["duration-150", ["duration-fast", "duration-base", "duration-slow"]],
		["ease-in-out", ["ease-drawer"]],
	])("the last of %s and one of the kit's own wins", (builtIn, names) => {
		for (const name of names) {
			expect(cn(builtIn, name)).toBe(name);
			expect(cn(name, builtIn)).toBe(builtIn);
		}
	});

	it("keeps one focus outline, and leaves an outline color beside it", () => {
		expect(cn("focus-ring", "focus-ring-inset")).toBe("focus-ring-inset");
		expect(cn("focus-ring-inset", "focus-ring")).toBe("focus-ring");
		expect(cn("focus-ring", "outline-sidebar-ring")).toBe("focus-ring outline-sidebar-ring");
		expect(cn("outline-sidebar-ring", "focus-ring")).toBe("outline-sidebar-ring focus-ring");
	});

	it("merges font size and color independently, including responsive overrides", () => {
		expect(cn("text-small text-primary", "text-sm text-foreground")).toBe(
			"text-sm text-foreground",
		);
		expect(cn("md:text-xs md:text-primary", "md:text-body md:text-muted-foreground")).toBe(
			"md:text-body md:text-muted-foreground",
		);
	});

	it("retains conditional classes and ordinary utility conflict handling", () => {
		expect(cn("px-2", false, ["py-3"], { "px-4": true, hidden: false })).toBe("py-3 px-4");
	});
});
