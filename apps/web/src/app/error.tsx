"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { lateErrorPage, PageLoadError } from "@/components/page-load-error";

const BrandedError = lateErrorPage(async () => {
	const part = await import("@/components/branded-error");
	return part.BrandedError;
});

// Root error boundary: catches uncaught errors in any public route under `/`.
// Must be a client component per Next.js App Router convention. The home page
// throws here when the API is unreachable, so the outage renders with a 500
// (not indexed, not cached by the service worker) as the retry card.
export default function RootError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	const pathname = usePathname();
	useEffect(() => {
		// Surface to console in dev; production logs go through Cloudflare Worker tail
		console.error("[root error boundary]", error);
	}, [error]);

	// "/" is the owner's page, so its stand-in carries none of LinkDen's look.
	if (pathname === "/") return <PageLoadError />;
	return <BrandedError error={error} reset={reset} pathname={pathname} />;
}
