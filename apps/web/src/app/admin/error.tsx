"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useErrorTitle } from "@/components/page-load-error";
import { Button } from "@/components/ui/button";
import { useRetry } from "@/hooks/use-retry";

/** An editor page that threw. The frame around it stays. */
export default function AdminError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	const { pending, failed, retry, retryButton } = useRetry(usePathname(), reset);

	useErrorTitle("This page didn't load · LinkDen");

	useEffect(() => {
		// In production the details are in the server's log, under the reference below.
		console.error("[admin error boundary]", error);
	}, [error]);

	return (
		<div className="flex max-w-[60ch] flex-col items-start gap-4">
			<div role="alert">
				<h1 className="font-display text-title-sm md:text-title">This page didn't load</h1>
				<p className="mt-1 text-helper text-pretty text-muted-foreground sm:text-ui">
					{failed
						? "That didn't work. Try again in a few minutes, or go to another part of the editor."
						: "Try again. If it keeps failing, go to another part of the editor."}
				</p>
			</div>
			<Button ref={retryButton} onClick={retry} loading={pending} loadingText="Trying again…">
				Try again
			</Button>
			{error.digest && (
				<p className="text-helper text-muted-foreground">
					Error reference: <span className="font-mono select-all">{error.digest}</span>
				</p>
			)}
		</div>
	);
}
