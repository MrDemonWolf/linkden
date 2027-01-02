import { useEffect, useState } from "react";
import { formatScheduleTime, type SaveEffect } from "@/lib/save-result";

/** The one place that says when a block shows: row chips, editor footer and preview caption. */
export interface Schedule {
	scheduledStart?: string | Date | null;
	scheduledEnd?: string | Date | null;
}

/** Null when there is no time, or a half-typed one. */
function dateOf(value: string | Date | null | undefined): Date | null {
	if (!value) return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Null without a schedule. Both ends count as showing, as on the public page.
 * "open" is a block that has started and never ends.
 */
export function scheduleState(
	block: Schedule,
	now: Date = new Date(),
): "ended" | "ahead" | "until" | "open" | null {
	const start = dateOf(block.scheduledStart);
	const end = dateOf(block.scheduledEnd);
	if (end && end < now) return "ended";
	if (start && start > now) return "ahead";
	if (end) return "until";
	return start ? "open" : null;
}

export function isInSchedule(block: Schedule, now: Date = new Date()): boolean {
	const state = scheduleState(block, now);
	return state !== "ended" && state !== "ahead";
}

/** When the first of these blocks next comes or goes, in ms; null when none will. */
export function nextScheduleChange(blocks: Schedule[], now: Date = new Date()): number | null {
	const times = blocks.flatMap((block) => {
		const start = dateOf(block.scheduledStart)?.getTime() ?? 0;
		const end = dateOf(block.scheduledEnd)?.getTime();
		// The end itself still counts as showing.
		return end === undefined ? [start] : [start, end + 1];
	});
	const ahead = times.filter((time) => time > now.getTime());
	return ahead.length > 0 ? Math.min(...ahead) : null;
}

/** The longest a browser timer waits, about 24 days. */
const MAX_TIMER = 2 ** 31 - 1;

/**
 * Now, as a value that moves on when one of these blocks starts or ends, and at New Year, when a
 * date gets or loses its year. Pass it on to every text about time: a clock read while drawing can
 * be kept by the React Compiler.
 */
export function useScheduleNow(blocks: Schedule[]): Date {
	const [now, setNow] = useState(() => new Date());
	const newYear = new Date(now.getFullYear() + 1, 0, 1).getTime();
	const next = Math.min(nextScheduleChange(blocks, now) ?? newYear, newYear);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `now` sets the next timer after one that was cut short
	useEffect(() => {
		const wait = Math.min(Math.max(0, next - Date.now()), MAX_TIMER);
		const timer = setTimeout(() => setNow(new Date()), wait);
		return () => clearTimeout(timer);
	}, [next, now]);
	return now;
}

/** "Jan 3". The year only when it isn't this year. */
function dayText(date: Date, now: Date): string {
	return date.toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }),
	});
}

/** The words of the chip in a block row, or null when a row has none. */
export function scheduleChipText(block: Schedule, now: Date = new Date()): string | null {
	const start = dateOf(block.scheduledStart);
	const end = dateOf(block.scheduledEnd);
	switch (scheduleState(block, now)) {
		case "ended":
			return end && `Ended ${dayText(end, now)}`;
		case "ahead":
			return start && `Starts ${formatScheduleTime(start, now)}`;
		case "until":
			return end && `Until ${formatScheduleTime(end, now)}`;
		default:
			return null;
	}
}

/**
 * Beside the closed Schedule group: the chip's words, "Started Jan 3", or both times while the
 * start is still ahead.
 */
export function scheduleSummary(block: Schedule, now: Date = new Date()): string | undefined {
	const start = dateOf(block.scheduledStart);
	const end = dateOf(block.scheduledEnd);
	const state = scheduleState(block, now);
	if (start && state === "open") return `Started ${dayText(start, now)}`;
	if (start && end && end > start && state === "ahead") {
		return `${formatScheduleTime(start, now)} to ${formatScheduleTime(end, now)}`;
	}
	return scheduleChipText(block, now) ?? undefined;
}

/** The preview's line for the open block while it is outside its schedule. */
export function schedulePreviewText(block: Schedule, now: Date = new Date()): string | null {
	const start = dateOf(block.scheduledStart);
	const end = dateOf(block.scheduledEnd);
	const state = scheduleState(block, now);
	if (state === "ahead" && start) {
		return `Preview only. This block starts ${formatScheduleTime(start, now)}.`;
	}
	if (state === "ended" && end) {
		return `Preview only. This block ended ${formatScheduleTime(end, now)}.`;
	}
	return null;
}

/** One name for a zone and its older aliases; null when this browser doesn't know it. */
function zoneName(zone: string | null | undefined): string | null {
	if (!zone) return null;
	try {
		return new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone;
	} catch {
		return null;
	}
}

const readable = (zone: string) => zone.replaceAll("_", " ");

/** "Central Time (Chicago)". The plain name where a zone has no words of its own, like UTC. */
function zoneWords(zone: string): string {
	const city = zone.split("/").slice(1).at(-1);
	try {
		const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longGeneric" })
			.formatToParts()
			.find(({ type }) => type === "timeZoneName")?.value;
		if (name && city && !name.startsWith("GMT")) return `${name} (${readable(city)})`;
	} catch {}
	return readable(zone);
}

/** Names the zone the two time fields use: always this device's. */
export function scheduleZoneText(
	savedZone: string | null | undefined,
	deviceZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
	const saved = zoneName(savedZone);
	const text = `Times are in ${zoneWords(deviceZone)}, this device's time zone.`;
	return saved && saved !== zoneName(deviceZone)
		? `${text} The time zone in Settings, ${zoneWords(saved)}, isn't used here.`
		: text;
}

export interface ScheduleNote {
	text: string;
	/** "info" is plain muted text with no icon. */
	tone: "warning" | "info";
}

/** What can keep a block from showing at the times that are set. */
export function scheduleNotes({
	block,
	mode,
	canPublish,
	schedulerConfigured,
}: SaveEffect & {
	block: Schedule & { status: string; isEnabled: boolean };
	schedulerConfigured: boolean;
}): ScheduleNote[] {
	if (scheduleState(block) === null) return [];
	const notes: ScheduleNote[] = [];
	const warn = (text: string) => notes.push({ text, tone: "warning" });
	if (block.status === "draft") {
		warn("This is a draft. Add it to your page, or it won't show at these times.");
	}
	if (!block.isEnabled) {
		warn("This block is hidden. Turn it on in the blocks list, or it won't show at these times.");
	}
	if (mode === "static") {
		if (!canPublish) {
			warn(
				"Your page can't follow these times until publishing works. Open the publishing status to see why.",
			);
		} else if (!schedulerConfigured) {
			warn("Publish again at each time. Your page won't change by itself.");
		} else {
			notes.push({
				text: "Publish after you save. A scheduled change can show later than the time you set.",
				tone: "info",
			});
		}
	}
	return notes;
}
