import { describe, expect, it, vi } from "vitest";

vi.mock("@/utils/trpc", () => ({ trpc: {} }));

import { receivedLabel } from "../received";

const ZONE = "America/Chicago";
const NOW = new Date("2026-12-28T06:30:00Z"); // 12:30 AM in Chicago

describe("receivedLabel", () => {
	it.each([
		["2026-12-28T06:31:00Z", "Just now"],
		["2026-12-28T06:29:30Z", "Just now"],
		// Before midnight, and still "min ago".
		["2026-12-28T05:45:00Z", "45 min ago"],
		["2026-12-28T05:30:00Z", "Yesterday"],
		["2026-12-27T06:00:00Z", "Yesterday"],
		["2026-12-27T05:59:00Z", "Dec 26"],
		["2026-01-01T07:00:00Z", "Jan 1"],
		["2025-12-28T07:00:00Z", "Dec 28, 2025"],
	])("shows %s as %s", (iso, label) => {
		expect(receivedLabel(iso, ZONE, NOW)).toBe(label);
	});

	it("shows the time for earlier today, in the zone of the owner", () => {
		const evening = new Date("2026-12-28T23:00:00Z");
		expect(receivedLabel("2026-12-28T15:40:00Z", ZONE, evening).replace("\u202f", " ")).toBe(
			"9:40 AM",
		);
	});

	it("finds yesterday across a day of 23 hours", () => {
		const now = new Date("2026-03-09T05:30:00Z");
		expect(receivedLabel("2026-03-08T07:00:00Z", ZONE, now)).toBe("Yesterday");
		expect(receivedLabel("2026-03-08T05:45:00Z", ZONE, now)).toBe("Mar 7");
	});

	it("falls back to this browser's zone for one it doesn't know", () => {
		expect(receivedLabel(NOW, "Not/AZone", new Date(NOW.getTime() + 60_000))).toBe("1 min ago");
		expect(() => receivedLabel("2026-12-01T12:00:00Z", "Not/AZone", NOW)).not.toThrow();
	});
});
