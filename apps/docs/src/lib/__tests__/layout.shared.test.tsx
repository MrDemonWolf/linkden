// @vitest-environment node
import { expect, it } from "vitest";
import { docsOptions } from "../layout.shared";

it("says that the GitHub link in the guides opens a new tab", () => {
	expect(docsOptions().githubUrl).toBeUndefined();
	expect(docsOptions().links).toContainEqual(
		expect.objectContaining({
			type: "icon",
			external: true,
			label: "GitHub (opens in new tab)",
		}),
	);
});
