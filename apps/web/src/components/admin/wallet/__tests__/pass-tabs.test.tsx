import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Tabs } from "@/components/ui/tabs";
import { PassTabs } from "../pass-tabs";
import type { WalletTab } from "../wallet-validation";

afterEach(cleanup);

const define = (element: HTMLElement, sizes: Record<string, number>) => {
	for (const [name, value] of Object.entries(sizes)) {
		Object.defineProperty(element, name, { configurable: true, value });
	}
};

it("brings the selected tab into view without moving focus", () => {
	const view = (active: WalletTab) => (
		<>
			<Tabs value={active}>
				<PassTabs active={active} invalid={new Set()} />
			</Tabs>
			<input aria-label="A field" />
		</>
	);
	const { rerender } = render(view("details"));
	const list = screen.getByRole("tablist", { name: "Pass design" });
	define(list, { clientWidth: 324, scrollWidth: 540 });
	define(screen.getByRole("tab", { name: "Details" }), { offsetLeft: 0, offsetWidth: 90 });
	define(screen.getByRole("tab", { name: "Background" }), { offsetLeft: 418, offsetWidth: 110 });
	const field = screen.getByLabelText("A field");
	field.focus();

	rerender(view("background"));
	// The whole tab and the 24px of the fade: 418 + 110 + 24 - 324.
	expect(list.scrollLeft).toBe(228);
	rerender(view("details"));
	expect(list.scrollLeft).toBe(0);
	expect(document.activeElement).toBe(field);

	// Text at 200% on a phone: the tab needs all the room before the 24px fade.
	define(list, { clientWidth: 190, scrollWidth: 640 });
	define(screen.getByRole("tab", { name: "When to show" }), { offsetLeft: 235, offsetWidth: 166 });
	list.scrollLeft = 450;
	rerender(view("when"));
	expect(list.scrollLeft).toBe(235);
});
