import { describe, expect, it } from "vitest";
import { getAccessibleIconFill } from "../color-contrast";

describe("getAccessibleIconFill", () => {
	it("rejects a brand color that passes on the card but not on the tinted circle", () => {
		const linkedIn = "#0A66C2";
		expect(getAccessibleIconFill(linkedIn, "#18181b", "#f4f4f5")).toBe(linkedIn);
		// #262629 is the card under the icon circle's 6% white overlay.
		expect(getAccessibleIconFill(linkedIn, "#262629", "#f4f4f5")).toBe("#f4f4f5");
	});
});
