import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/components/admin/image-upload-field", () => ({
	ImageUploadField: ({ label, hint }: { label: string; hint: string }) => (
		<p>
			{label}: {hint}
		</p>
	),
}));

import { PassImageSlots } from "../pass-image-slots";

afterEach(cleanup);

it.each([
	["Logo", "480 × 150"],
	["Icon", "87 × 87"],
	["Thumbnail", "270 × 270"],
	["Strip image", "1125 × 432"],
])("says the saved size of each picture before a file is chosen (%s)", (label, size) => {
	render(
		<PassImageSlots
			slots={["logoUrl", "iconUrl", "thumbnailUrl", "stripUrl"]}
			values={{ logoUrl: "", iconUrl: "", thumbnailUrl: "", stripUrl: "" }}
			onChange={vi.fn()}
		/>,
	);
	const hint = screen.getByText(new RegExp(`^${label}: .* Saved at ${size} pixels\\.$`));
	// With spaces that don't break, so the size stays on one line.
	expect(hint.textContent).toContain(size.replaceAll(" ", "\u00a0"));
});
