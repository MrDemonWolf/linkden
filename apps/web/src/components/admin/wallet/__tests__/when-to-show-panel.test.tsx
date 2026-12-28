import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { newPlace } from "../wallet-form";
import { WhenToShowPanel } from "../when-to-show-panel";

afterEach(cleanup);

it("says how to find a place's numbers and has no placeholder", () => {
	const panel = (places: ReturnType<typeof newPlace>[]) => (
		<WhenToShowPanel
			date=""
			places={places}
			onDateChange={vi.fn()}
			onPlacesChange={vi.fn()}
			errors={{}}
			touch={vi.fn()}
		/>
	);
	const { container, rerender } = render(panel([]));
	const help = /drop a pin in a maps app and copy them\. The first is the latitude/;
	expect(screen.queryByText(help)).toBeNull();
	rerender(panel([newPlace()]));
	expect(screen.getByText(help)).toBeTruthy();
	expect(screen.getByLabelText("Latitude")).toHaveAccessibleDescription(
		"From -90 to 90, like 37.7749.",
	);
	expect(screen.getByLabelText("Longitude")).toHaveAccessibleDescription(
		"From -180 to 180, like -122.4194.",
	);
	expect(container.querySelector("[placeholder]")).toBeNull();
});
