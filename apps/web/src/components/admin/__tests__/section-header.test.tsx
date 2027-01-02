import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SectionLabel } from "../section-header";

afterEach(cleanup);

it("draws a group title in the text font", () => {
	render(<SectionLabel>Identity</SectionLabel>);
	const { classList } = screen.getByRole("heading", { level: 3, name: "Identity" });
	expect(classList).toContain("font-medium");
	expect(classList).not.toContain("font-display");
	expect(classList).not.toContain("font-semibold");
});
