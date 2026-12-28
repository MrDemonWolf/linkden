"use client";

import { CircleAlert } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ATTEMPTS_BEFORE_HELP = 3;

interface LoadErrorProps {
	title: string;
	description?: string;
	onRetry?: () => void;
	/** Pass the query's `isFetching`, and keep this mounted while it is true. */
	isRetrying?: boolean;
	size?: "inline" | "page";
	className?: string;
	/** @deprecated Nothing passes it. It goes in the closing pass, with `QueryError`. */
	retryLabel?: string;
}

/**
 * Stands in for content that didn't load. When a retry works and focus was on the
 * button, focus moves to the first heading of the nearest `data-pane`, else to
 * `#main-content`.
 */
export function LoadError({
	title,
	description,
	onRetry,
	isRetrying = false,
	size = "inline",
	className,
	retryLabel = "Try again",
}: LoadErrorProps) {
	const box = useRef<HTMLDivElement>(null);
	const [failures, setFailures] = useState(1);
	const [wasRetrying, setWasRetrying] = useState(isRetrying);
	if (isRetrying !== wasRetrying) {
		setWasRetrying(isRetrying);
		if (!isRetrying) setFailures(failures + 1);
	}

	const hasRetried = useRef(false);
	useLayoutEffect(() => {
		const element = box.current;
		const pane = element?.closest<HTMLElement>("[data-pane]");
		return () => {
			// Runs while the button is still in the page.
			if (!hasRetried.current || !element?.contains(document.activeElement)) return;
			queueMicrotask(() => {
				if (document.activeElement !== document.body) return;
				const heading = pane?.isConnected && pane.querySelector<HTMLElement>("h1, h2, h3");
				const target = heading || document.getElementById("main-content");
				if (!target) return;
				if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
				target.focus({ preventScroll: true });
			});
		};
	}, []);

	const text = [
		description,
		failures >= ATTEMPTS_BEFORE_HELP && "If it keeps failing, check that the server is running.",
	]
		.filter(Boolean)
		.join(" ");

	return (
		<div
			ref={box}
			role="alert"
			className={cn(
				"flex flex-col items-center justify-center gap-3 px-4 text-center",
				size === "page" ? "min-h-64 py-10" : "py-6",
				className,
			)}
		>
			<div className="flex max-w-md flex-col items-center gap-1">
				<CircleAlert className="mb-1 size-5 text-destructive" aria-hidden="true" />
				<p
					className={cn(
						"text-balance text-foreground",
						size === "page" ? "font-display text-heading" : "text-ui font-medium",
					)}
				>
					{title}
				</p>
				{text && <p className="text-helper text-pretty text-muted-foreground">{text}</p>}
			</div>
			{onRetry && (
				<Button
					variant="outline"
					loading={isRetrying}
					loadingText="Trying again…"
					onClick={() => {
						hasRetried.current = true;
						onRetry();
					}}
				>
					{retryLabel}
				</Button>
			)}
		</div>
	);
}
