"use client";

import { LoadError } from "@/components/admin/load-error";

interface QueryErrorProps {
	message?: string;
	onRetry?: () => void;
	/** A retry is running: the button label says so. */
	isRetrying?: boolean;
	className?: string;
}

/** @deprecated Use `LoadError`. Kept until the last screen has moved. */
export function QueryError({
	message = "Couldn't load this",
	onRetry,
	isRetrying,
	className,
}: QueryErrorProps) {
	return (
		<LoadError title={message} onRetry={onRetry} isRetrying={isRetrying} className={className} />
	);
}
