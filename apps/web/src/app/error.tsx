"use client";

import { env } from "@linkden/env/web";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { BrandPage } from "@/components/brand-page";
import { PageLoadError, useErrorTitle } from "@/components/page-load-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Long enough to see that the button did something when the retry fails at once. */
const MIN_PENDING_MS = 400;
/** A failed retry brings the error page back at once. Gone for longer than this, it worked or the reader left. */
const FORGET_RETRY_MS = 1_000;

/** A retry that fails mounts a new boundary, so the attempt is remembered outside it. */
let lastRetry = { path: "", at: 0 };
let forgetRetry: ReturnType<typeof setTimeout> | undefined;

function BrandedError({
	error,
	reset,
	pathname,
}: {
	error: Error & { digest?: string };
	reset: () => void;
	pathname: string | null;
}) {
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

	useErrorTitle("Something went wrong");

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

	return (
		<BrandPage
			scene="lights-out"
			label="Something went wrong"
			title="The lights went out"
			announce
			// The lights already went out before the retry, so they must not come on again.
			still={attemptedAt > 0}
			actions={
				<>
					<Button
						ref={retryButton}
						onClick={retry}
						size="lg"
						loading={pending}
						loadingText="Trying again…"
					>
						Try again
					</Button>
					{/* The public address, because "/" is the owner's sign-in when the editor has its own.
					    A full load, not a client navigation: it clears whatever broke. */}
					{env.NEXT_PUBLIC_SITE_URL ? (
						<a
							href={env.NEXT_PUBLIC_SITE_URL}
							className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
						>
							Go to the home page
						</a>
					) : null}
				</>
			}
			footnote={
				error.digest ? (
					<p className="font-mono text-[0.8125rem]">
						Error reference: <span className="select-all">{error.digest}</span>
					</p>
				) : null
			}
		>
			<p>
				{failed
					? "That didn't work. The site is still having trouble, so try again in a few minutes."
					: "The site hit a problem while loading this page. Try again in a moment."}
			</p>
		</BrandPage>
	);
}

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
