import { useEffect, useState } from "react";
import { formatInTimeZone } from "@/components/admin/analytics/admin-time-zone";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** The time now, new each minute. Hand it to what is drawn from it: a clock read there is cached. */
export function useMinute(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), MINUTE_MS);
		return () => clearInterval(timer);
	}, []);
	return now;
}

/** Calendar days between two moments. Swedish writes dates as 2026-12-27. */
export function daysBetween(from: Date, to: Date, timeZone: string | undefined): number {
	const day = (date: Date, zone: string | undefined) =>
		Date.parse(date.toLocaleDateString("sv-SE", { timeZone: zone })) / DAY_MS;
	try {
		return day(to, timeZone) - day(from, timeZone);
	} catch {
		// A zone this browser doesn't know: its own, as `formatInTimeZone` does.
		return day(to, undefined) - day(from, undefined);
	}
}

/**
 * When a message came, as short as it can be read without thinking: "Just now",
 * "12 min ago" for the last hour, the time for today, "Yesterday", then the date.
 */
export function receivedLabel(
	createdAt: string | Date,
	timeZone: string | undefined,
	now: Date,
): string {
	const date = new Date(createdAt);
	const minutes = Math.floor((now.getTime() - date.getTime()) / MINUTE_MS);
	if (minutes < 1) return "Just now";
	if (minutes < 60) return `${minutes} min ago`;
	const days = daysBetween(date, now, timeZone);
	if (days === 0) return formatInTimeZone(date, timeZone, { hour: "numeric", minute: "2-digit" });
	if (days === 1) return "Yesterday";
	const year = (moment: Date) => formatInTimeZone(moment, timeZone, { year: "numeric" });
	return formatInTimeZone(date, timeZone, {
		month: "short",
		day: "numeric",
		...(year(date) !== year(now) && { year: "numeric" }),
	});
}
