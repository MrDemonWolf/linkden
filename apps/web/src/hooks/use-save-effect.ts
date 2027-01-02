"use client";

import { useQuery } from "@tanstack/react-query";
import type { SaveEffect } from "@/lib/save-result";
import { trpc } from "@/utils/trpc";

/**
 * What a save does for visitors: it changes the page at once ("direct"), or waits
 * for Publish ("static"). Reads the same query as the publishing status in the header.
 */
export function useSaveEffect(): SaveEffect {
	const { data, isError } = useQuery({
		...trpc.publication.status.queryOptions(),
		meta: { skipErrorToast: true },
		retry: false,
		staleTime: 30_000,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
	});
	const mode = isError ? undefined : data?.mode;
	return { mode, canPublish: mode === "static" && data?.available === true };
}
