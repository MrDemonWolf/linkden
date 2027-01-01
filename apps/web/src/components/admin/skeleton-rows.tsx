"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** A fast answer shows no skeleton at all. */
const DELAY_MS = 150;

const InRegion = createContext(false);

/**
 * Wraps a loading screen. The status comes first and stays outside the busy part,
 * because screen readers may ignore everything inside that. The skeleton takes
 * its space at once and shows after 150ms, so nothing jumps.
 */
export function LoadingRegion({
	label,
	page,
	children,
}: {
	label: string;
	/** Stands for a whole page on its first load: `AdminFooter` hides meanwhile. */
	page?: boolean;
	children: React.ReactNode;
}) {
	const [isShown, setIsShown] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setIsShown(true), DELAY_MS);
		return () => clearTimeout(timer);
	}, []);
	return (
		<>
			<span role="status" className="sr-only">
				{isShown ? label : ""}
			</span>
			<div
				aria-busy="true"
				aria-hidden="true"
				data-page-loading={page ? "" : undefined}
				className={cn(!isShown && "invisible")}
			>
				<InRegion value={true}>{children}</InRegion>
			</div>
		</>
	);
}

/** A part used by itself still needs a status of its own. */
function EnsureRegion({ children }: { children: React.ReactNode }) {
	return useContext(InRegion) ? (
		children
	) : (
		<LoadingRegion label="Loading…">{children}</LoadingRegion>
	);
}

interface SkeletonRowsProps {
	rows?: number;
	/** One frame around rows with lines between them, like a list. */
	variant?: "panel";
}

export function SkeletonRows({ rows = 3, variant }: SkeletonRowsProps) {
	const list = Array.from({ length: rows }, (_, i) => `row-${i}`);
	return (
		<EnsureRegion>
			{variant === "panel" ? (
				<div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-surface">
					{list.map((key) => (
						<div
							key={key}
							className="flex min-h-16 items-center gap-3 px-4 py-3 pointer-coarse:min-h-18"
						>
							<Skeleton className="size-8 shrink-0" />
							<div className="min-w-0 flex-1 space-y-2">
								<Skeleton className="h-3.5 w-2/5" />
								<Skeleton className="h-3 w-3/5" />
							</div>
						</div>
					))}
				</div>
			) : (
				<div className="space-y-2">
					{list.map((key) => (
						<Skeleton key={key} className="h-14" />
					))}
				</div>
			)}
		</EnsureRegion>
	);
}

/** Section cards with fields, for the settings forms. */
export function SettingsSkeleton({ cards = 2 }: { cards?: number }) {
	return (
		<EnsureRegion>
			<div className="space-y-6">
				{Array.from({ length: cards }, (_, i) => `card-${i}`).map((key) => (
					<Card key={key}>
						<CardHeader>
							<Skeleton className="h-5 w-full max-w-36" />
							<Skeleton className="mt-1 h-3.5 w-3/5" />
						</CardHeader>
						<CardContent className="space-y-4">
							{["first", "second"].map((field) => (
								<div key={field} className="space-y-2">
									<Skeleton className="h-4 w-full max-w-28" />
									<Skeleton className="h-(--control-height) w-full" />
								</div>
							))}
						</CardContent>
					</Card>
				))}
			</div>
		</EnsureRegion>
	);
}
