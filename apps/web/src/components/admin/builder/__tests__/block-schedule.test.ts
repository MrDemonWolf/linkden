import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
	isInSchedule,
	nextScheduleChange,
	scheduleChipText,
	scheduleNotes,
	schedulePreviewText,
	scheduleSummary,
	scheduleZoneText,
	useScheduleNow,
} from "../block-schedule";

const now = new Date(2027, 0, 4, 12, 0);
const at = (day: number, hour = 9, year = 2027) => new Date(year, 0, day, hour, 0);

describe("schedule words", () => {
	it.each([
		["nothing set", {}, null, undefined, null, true],
		[
			"a start ahead",
			{ scheduledStart: at(5) },
			"Starts Jan 5, 9:00 AM",
			"Starts Jan 5, 9:00 AM",
			"Preview only. This block starts Jan 5, 9:00 AM.",
			false,
		],
		[
			"a start and an end ahead",
			{ scheduledStart: at(5), scheduledEnd: at(9, 17) },
			"Starts Jan 5, 9:00 AM",
			"Jan 5, 9:00 AM to Jan 9, 5:00 PM",
			"Preview only. This block starts Jan 5, 9:00 AM.",
			false,
		],
		["only a past start", { scheduledStart: at(3) }, null, "Started Jan 3", null, true],
		[
			"an end ahead",
			{ scheduledStart: at(3), scheduledEnd: at(9, 17) },
			"Until Jan 9, 5:00 PM",
			"Until Jan 9, 5:00 PM",
			null,
			true,
		],
		[
			"a past end",
			{ scheduledEnd: at(3, 17) },
			"Ended Jan 3",
			"Ended Jan 3",
			"Preview only. This block ended Jan 3, 5:00 PM.",
			false,
		],
	])("%s", (_, block, chip, summary, caption, shows) => {
		expect(scheduleChipText(block, now)).toBe(chip);
		expect(scheduleSummary(block, now)).toBe(summary);
		expect(schedulePreviewText(block, now)).toBe(caption);
		expect(isInSchedule(block, now)).toBe(shows);
	});

	it("adds the year only when it isn't this year", () => {
		expect(scheduleChipText({ scheduledEnd: at(3, 9, 2026) }, now)).toBe("Ended Jan 3, 2026");
		expect(scheduleChipText({ scheduledStart: at(5, 9, 2028) }, now)).toBe(
			"Starts Jan 5, 2028, 9:00 AM",
		);
	});

	it("counts both ends as showing, like the public page", () => {
		expect(isInSchedule({ scheduledStart: now, scheduledEnd: now }, now)).toBe(true);
	});
});

describe("nextScheduleChange", () => {
	it("finds the next start or end", () => {
		const past = { scheduledStart: at(1), scheduledEnd: at(3) };
		expect(nextScheduleChange([past, {}], now)).toBeNull();
		expect(
			nextScheduleChange([past, { scheduledStart: at(9) }, { scheduledStart: at(5) }], now),
		).toBe(at(5).getTime());
		// The end counts to its last moment.
		expect(nextScheduleChange([{ scheduledStart: at(3), scheduledEnd: now }], now)).toBe(
			now.getTime() + 1,
		);
	});
});

describe("useScheduleNow", () => {
	it("moves its value on at the next start or end, and not before", () => {
		vi.useFakeTimers({ now });
		try {
			const block = { scheduledEnd: new Date(now.getTime() + 60_000) };
			const { result } = renderHook(() => useScheduleNow([block]));
			act(() => vi.advanceTimersByTime(59_000));
			expect(result.current).toEqual(now);
			act(() => vi.advanceTimersByTime(2_000));
			expect(isInSchedule(block, result.current)).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it("moves on at New Year too, when the dates get or lose their year", () => {
		vi.useFakeTimers({ now: new Date(2026, 11, 31, 23, 59) });
		try {
			const ended = { scheduledEnd: new Date(2026, 11, 30, 18, 0) };
			const ahead = { scheduledStart: at(5) };
			const { result } = renderHook(() => useScheduleNow([ended, ahead]));
			const chips = () => [ended, ahead].map((block) => scheduleChipText(block, result.current));
			expect(chips()).toEqual(["Ended Dec 30", "Starts Jan 5, 2027, 9:00 AM"]);
			act(() => vi.advanceTimersByTime(61_000));
			expect(chips()).toEqual(["Ended Dec 30, 2026", "Starts Jan 5, 9:00 AM"]);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("scheduleZoneText", () => {
	const device = "Times are in Eastern Time (New York), this device's time zone.";

	it.each([
		["America/New_York", device],
		// These have no words of their own.
		["UTC", "Times are in UTC, this device's time zone."],
		["Etc/GMT+5", "Times are in Etc/GMT+5, this device's time zone."],
	])("names the device's zone %s", (zone, text) => {
		expect(scheduleZoneText(undefined, zone)).toBe(text);
	});

	it("adds the saved zone only when it differs", () => {
		expect(scheduleZoneText("America/New_York", "America/New_York")).toBe(device);
		expect(scheduleZoneText("Asia/Tokyo", "America/New_York")).toBe(
			`${device} The time zone in Settings, Japan Standard Time (Tokyo), isn't used here.`,
		);
	});

	it("ignores a saved zone the browser doesn't know, and an older name for the same one", () => {
		expect(scheduleZoneText("Mars/Base", "America/New_York")).toBe(device);
		expect(scheduleZoneText("US/Eastern", "America/New_York")).toBe(device);
	});
});

describe("scheduleNotes", () => {
	const live = { status: "published", isEnabled: true, scheduledStart: at(5) };
	const notes = (
		block: Partial<typeof live>,
		mode: "direct" | "static" | undefined,
		canPublish = false,
		schedulerConfigured = false,
	) =>
		scheduleNotes({ block: { ...live, ...block }, mode, canPublish, schedulerConfigured }).map(
			({ text, tone }) => `${tone}: ${text}`,
		);

	it("says nothing in direct mode, while the mode is unknown, or without a time", () => {
		expect(notes({}, "direct")).toEqual([]);
		expect(notes({}, undefined)).toEqual([]);
		expect(
			scheduleNotes({
				block: { status: "draft", isEnabled: false },
				mode: "static",
				canPublish: false,
				schedulerConfigured: false,
			}),
		).toEqual([]);
	});

	it("shows every line that applies", () => {
		expect(notes({ status: "draft", isEnabled: false }, "static")).toEqual([
			"warning: This is a draft. Add it to your page, or it won't show at these times.",
			"warning: This block is hidden. Turn it on in the blocks list, or it won't show at these times.",
			"warning: Your page can't follow these times until publishing works. Open the publishing status to see why.",
		]);
	});

	it("depends on the scheduler when the page can publish", () => {
		expect(notes({}, "static", true, false)).toEqual([
			"warning: Publish again at each time. Your page won't change by itself.",
		]);
		expect(notes({}, "static", true, true)).toEqual([
			"info: Publish after you save. A scheduled change can show later than the time you set.",
		]);
	});
});
