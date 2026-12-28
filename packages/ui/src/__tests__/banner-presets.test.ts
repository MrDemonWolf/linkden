import { describe, expect, it } from "vitest";
import { getPresetById } from "../banner-presets";

const colors = { primary: "#0FACED", accent: "#38BDF8", bg: "#091533" };

describe("getPresetById", () => {
	it("still answers an old id with its new banner", () => {
		expect(getPresetById("theme-drift", colors)?.id).toBe("shader-mesh-gradient");
	});

	it.each(["constructor", "__proto__", "toString", "nope"])("has no banner for %s", (id) => {
		expect(getPresetById(id, colors)).toBeUndefined();
		expect(getPresetById(id)).toBeUndefined();
	});
});
