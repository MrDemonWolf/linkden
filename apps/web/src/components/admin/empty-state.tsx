"use client";

import type { LucideIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty";

type EmptyStateAction = { label: string; primary?: boolean } & (
	| { onClick: () => void; href?: undefined }
	| { href: Route; onClick?: undefined }
);

type EmptyStateProps = {
	title: string;
	description?: string;
	/** `href` renders a link, `onClick` a button. Filled on a first run, unless `primary` says otherwise. */
	action?: EmptyStateAction;
} & (
	| { kind?: "first-run"; icon: LucideIcon }
	/** `filtered`: a filter hides everything. `pane`: a detail pane with nothing chosen, one line only. */
	| { kind: "filtered" | "pane"; icon?: LucideIcon }
);

/** Nothing to show, and what to do about it. */
export function EmptyState({
	kind = "first-run",
	icon: Icon,
	title,
	description,
	action,
}: EmptyStateProps) {
	if (kind === "pane") {
		return <p className="px-4 py-12 text-center text-ui text-muted-foreground">{title}</p>;
	}
	const variant = (action?.primary ?? kind === "first-run") ? "default" : "outline";
	return (
		<Card>
			<CardContent>
				<Empty className="py-6 sm:py-8">
					<EmptyHeader className="max-w-md">
						{Icon && (
							<EmptyMedia variant="icon">
								<Icon aria-hidden="true" />
							</EmptyMedia>
						)}
						<EmptyTitle>{title}</EmptyTitle>
						{description && <EmptyDescription>{description}</EmptyDescription>}
					</EmptyHeader>
					{action && (
						<EmptyContent>
							{action.href !== undefined ? (
								<Link href={action.href} className={buttonVariants({ variant })}>
									{action.label}
								</Link>
							) : (
								<Button variant={variant} onClick={action.onClick}>
									{action.label}
								</Button>
							)}
						</EmptyContent>
					)}
				</Empty>
			</CardContent>
		</Card>
	);
}
