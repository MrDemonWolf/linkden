import { describe, expect, it } from "vitest";
import { isLinkStackExport } from "../linkstack";

describe("isLinkStackExport", () => {
	it("requires a littlelink field and a links array", () => {
		expect(isLinkStackExport({ littlelink_name: "x", links: [] })).toBe(true);
		expect(isLinkStackExport({ littlelink_description: null, links: [] })).toBe(true);
		expect(isLinkStackExport({ littlelink_name: "x", links: {} })).toBe(false);
		expect(isLinkStackExport({ littlelink_name: "x" })).toBe(false);
		expect(isLinkStackExport({ links: [] })).toBe(false);
		expect(isLinkStackExport(null)).toBe(false);
	});
});
