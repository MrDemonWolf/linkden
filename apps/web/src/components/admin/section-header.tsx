import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface SectionHeaderProps {
	icon?: LucideIcon;
	title: string;
	/** One line under the title. */
	description?: string;
	/** For a field that names the description with `aria-describedby`. */
	descriptionId?: string;
	/** A button or badge at the right. */
	action?: React.ReactNode;
	count?: number;
}

/** Heading only, for cards that lay out their own content. Looks the same as `SectionCard`'s. */
export function SectionHeader({
	icon: Icon,
	title,
	description,
	descriptionId,
	action,
	count,
}: SectionHeaderProps) {
	return (
		<CardHeader>
			<div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
				<div className="min-w-0 flex-1 basis-48 space-y-1">
					<div className="flex min-w-0 items-center gap-2">
						<CardTitle className="flex min-w-0 items-center gap-2">
							{/* Large text on a phone needs its room. rem, so at normal text size only under 304px. */}
							{Icon && (
								<Icon
									className="size-4 shrink-0 text-muted-foreground max-[19rem]:hidden"
									aria-hidden="true"
								/>
							)}
							<span className="min-w-0 wrap-anywhere">{title}</span>
						</CardTitle>
						{count ? <Badge>{count}</Badge> : null}
					</div>
					{description && (
						<p id={descriptionId} className="text-helper text-muted-foreground">
							{description}
						</p>
					)}
				</div>
				{action && <div className="flex min-h-6 shrink-0 items-center">{action}</div>}
			</div>
		</CardHeader>
	);
}

interface SectionCardProps {
	icon?: LucideIcon;
	title: string;
	description?: string;
	descriptionId?: string;
	action?: React.ReactNode;
	children: React.ReactNode;
	className?: string;
}

/** Shared form section: a quiet heading and aligned content gutters. */
export function SectionCard({ children, className, ...header }: SectionCardProps) {
	return (
		<Card className={className}>
			<SectionHeader {...header} />
			<CardContent>{children}</CardContent>
		</Card>
	);
}

/**
 * Group label inside a section: title + hairline rule. Renders as an `h3`
 * because it always sits under a `SectionCard` `h2`. It has no dash: the label
 * starts on the edge its fields share, and the editor draws no gradient.
 */
export function SectionLabel({
	children,
	className,
}: {
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("flex items-center gap-3 text-ui", className)}>
			<h3 className="min-w-0 font-medium">{children}</h3>
			<span aria-hidden className="h-px min-w-4 flex-1 bg-[color:var(--rule)]" />
		</div>
	);
}
