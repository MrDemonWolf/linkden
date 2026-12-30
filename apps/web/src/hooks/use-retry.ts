import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/** Long enough to see that the button did something when the retry fails at once. */
const MIN_PENDING_MS = 400;
/** A failed retry brings the error page back at once. Gone for longer than this, it worked or the reader left. */
const FORGET_RETRY_MS = 1_000;

/** A retry that fails mounts a new boundary, so the attempt is remembered outside it. */
let lastRetry = { path: "", at: 0 };
let forgetRetry: ReturnType<typeof setTimeout> | undefined;

/** "Try again" of an error boundary: busy long enough to see, and `failed` once the page broke again. */
export function useRetry(pathname: string | null, reset: () => void) {
	const router = useRouter();
	const [transitioning, startTransition] = useTransition();
	const [attemptedAt, setAttemptedAt] = useState(() =>
		lastRetry.path === pathname ? lastRetry.at : 0,
	);
	// After a fast failure the button stays busy a little longer, and the result waits for it.
	const [holding, setHolding] = useState(() => Date.now() - attemptedAt < MIN_PENDING_MS);
	const retryButton = useRef<HTMLButtonElement>(null);
	const pending = transitioning || holding;
	// Never beside "Trying again…": a new press takes the last result away until its own is in.
	const failed = attemptedAt > 0 && !pending;

	// The boundary of a failed retry mounts as this one leaves, and stops the clock.
	useEffect(() => {
		clearTimeout(forgetRetry);
		// Another page's attempt has no clock left to end it, so it ends here.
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
		lastRetry = { path: pathname ?? "", at: Date.now() };
		setAttemptedAt(lastRetry.at);
		setHolding(true);
		startTransition(() => {
			// A server-component error only clears once the server is asked again.
			router.refresh();
			reset();
		});
	};

	return { attemptedAt, pending, failed, retry, retryButton };
}
