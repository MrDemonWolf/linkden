// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { clampRange, TypeScale } from "../design-tokens";

describe("type scale", () => {
	it("reads clamp() bounds, through var() and its fallback too", () => {
		const fluid = "clamp(var(--min, 0.75rem), 0.72rem + 0.1cqw, 0.8125rem)";
		expect(clampRange("clamp(1rem, 0.9rem + 1cqw, 1.5rem)", new Map())).toBe("16px–24px");
		expect(clampRange(fluid, new Map())).toBe("12px–13px");
		expect(clampRange(fluid, new Map([["--min", "0.625rem"]]))).toBe("10px–13px");
	});

	it("sits in the box that scrolls and takes the keyboard", () => {
		expect(renderToStaticMarkup(<TypeScale />)).toMatch(/^<div class="ld-table"><table/);
	});

	it("shows a px range for every step in index.css", () => {
		const rows = renderToStaticMarkup(<TypeScale />)
			.split("<tr>")
			.slice(2);
		expect(rows).toHaveLength(5);
		for (const row of rows)
			expect(row).toMatch(/<td class="whitespace-nowrap">[\d.]+px–[\d.]+px<\/td>/);
	});
});
