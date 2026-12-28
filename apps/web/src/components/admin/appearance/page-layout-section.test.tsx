import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PageLayoutSection } from "./page-layout-section";

afterEach(cleanup);

it("offers both layouts without changing the saved choice until the parent updates", () => {
	const onChange = vi.fn();
	const { rerender } = render(<PageLayoutSection value="split" onChange={onChange} />);
	expect(screen.getByRole("radiogroup", { name: "Page layout" })).toBeTruthy();
	const split = screen.getByRole("radio", { name: "Side by side" });
	const stacked = screen.getByRole("radio", { name: "Stacked" });
	expect(split.getAttribute("aria-checked")).toBe("true");
	fireEvent.click(stacked);
	expect(onChange).toHaveBeenCalledWith("stacked");
	expect(split.getAttribute("aria-checked")).toBe("true");
	rerender(<PageLayoutSection value="stacked" onChange={onChange} />);
	expect(stacked.getAttribute("aria-checked")).toBe("true");
	expect(split.getAttribute("aria-checked")).toBe("false");
});
