"use client";

import { env } from "@linkden/env/web";
import { BrandPage } from "@/components/brand-page";
import { useErrorTitle } from "@/components/page-load-error";
import { Button, buttonVariants } from "@/components/ui/button";
import { useRetry } from "@/hooks/use-retry";
import { cn } from "@/lib/utils";

// The two error pages in LinkDen's look. app/error.tsx and app/global-error.tsx load this file
// only when something broke: they travel with every page, and these parts are 38 KB of script.

export function BrandedError({
	error,
	reset,
	pathname,
}: {
	error: Error & { digest?: string };
	reset: () => void;
	pathname: string | null;
}) {
	const { attemptedAt, pending, failed, retry, retryButton } = useRetry(pathname, reset);

	useErrorTitle("Something went wrong");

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

/** The message of app/global-error.tsx. Reloading is the only way back. */
export function GlobalErrorMessage({ error }: { error: Error & { digest?: string } }) {
	return (
		<BrandPage
			scene="lights-out"
			label="Something went wrong"
			title="The lights went out"
			announce
			actions={
				<Button size="lg" onClick={() => window.location.reload()}>
					Try again
				</Button>
			}
			footnote={
				error.digest ? (
					<p className="font-mono text-[0.8125rem]">
						Error reference: <span className="select-all">{error.digest}</span>
					</p>
				) : null
			}
		>
			<p>The site hit a problem while loading this page. Try again in a moment.</p>
		</BrandPage>
	);
}
