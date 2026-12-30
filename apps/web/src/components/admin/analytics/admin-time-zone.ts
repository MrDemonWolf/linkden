"use client";

import { useQuery } from "@tanstack/react-query";
import { trpc } from "@/utils/trpc";

/**
 * The admin's `timezone` setting (Settings → Account), UTC when it isn't set,
 * or undefined until it has loaded. Insights buckets days in it server-side; Insights and Inbox
 * format their dates in it so both read the same calendar.
 */
export function useAdminTimeZone(): string | undefined {
	const query = useQuery(trpc.settings.get.queryOptions({ key: "timezone" }));
	// `null` is a loaded answer: the setting has no row yet.
	return query.data === undefined ? undefined : query.data?.value || "UTC";
}

/**
 * `toLocaleString` in English, as the page is, and in `timeZone`, falling back to the
 * viewer's zone when the zone is still loading or not one this browser knows.
 */
export function formatInTimeZone(
	value: string | Date,
	timeZone: string | undefined,
	options: Intl.DateTimeFormatOptions = {},
): string {
	const date = typeof value === "string" ? new Date(value) : value;
	try {
		return date.toLocaleString("en-US", { ...options, timeZone });
	} catch {
		return date.toLocaleString("en-US", options);
	}
}
