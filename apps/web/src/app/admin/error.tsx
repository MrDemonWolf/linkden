"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useErrorTitle } from "@/components/page-load-error";
import { Button } from "@/components/ui/button";

/** Long enough to see that the button did something when the retry fails at once. */
const MIN_PENDING_MS = 400;
/** A failed retry brings this page back at once. Gone for longer than this, it worked or the reader left. */
const FORGET_RETRY_MS = 1_000;

/** A retry that fails mounts a new boundary, so the attempt is remembered outside it. */
let lastRetry = { path: "", at: 0 };
let forgetRetry: ReturnType<typeof setTimeout> | undefined;

/** An editor page that threw. The frame around it stays. */
export default function AdminError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	const router = useRouter();
	const pathname = usePathname();
	const [transitioning, startTransition] = useTransition();
	const [attemptedAt, setAttemptedAt] = useState(() =>
		lastRetry.path === pathname ? lastRetry.at : 0,
	);
	const [holding, setHolding] = useState(() => Date.now() - attemptedAt < MIN_PENDING_MS);
	const retryButton = useRef<HTMLButtonElement>(null);
	const pending = transitioning || holding;

	useErrorTitle("This page didn't load · LinkDen");

	useEffect(() => {
		// In production the details are in the server's log, under the reference below.
		console.error("[admin error boundary]", error);
	}, [error]);

	// The boundary of a failed retry mounts as this one leaves, and stops the clock.
	useEffect(() => {
		clearTimeout(forgetRetry);
		if (lastRetry.path !== pathname) lastRetry = { path: "", at: 0 };
		return () => {
			forgetRetry = setTimeout(() => {
				lastRetry = { path: "", at: 0 };
			}, FORGET_RETRY_MS);
		};
	}, [pathname]);

	useEffect(() => {
		if (!attemptedAt) return;
		// The new boundary replaced the button that was pressed, so give focus back.
		if (document.activeElement === document.body) retryButton.current?.focus();
		const timer = setTimeout(
			() => setHolding(false),
			Math.max(0, attemptedAt + MIN_PENDING_MS - Date.now()),
		);
		return () => clearTimeout(timer);
	}, [attemptedAt]);

	const retry = () => {
		if (pending) return;
		lastRetry = { path: pathname, at: Date.now() };
		setAttemptedAt(lastRetry.at);
		setHolding(true);
		startTransition(() => {
			// A server-component error only clears once the server is asked again.
			router.refresh();
			reset();
		});
	};

	return (
		<div className="flex max-w-[60ch] flex-col items-start gap-4">
			<div role="alert">
				<h1 className="font-display text-title-sm md:text-title">This page didn't load</h1>
				<p className="mt-1 text-helper text-pretty text-muted-foreground sm:text-ui">
					Try again. If it keeps failing, go to another part of the editor.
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
