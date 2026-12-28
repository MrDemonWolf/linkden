import { cn } from "@/lib/utils";

interface PageHeaderProps {
	title: React.ReactNode;
	/** @deprecated Ignored: the header bar reads the section from the address. */
	kicker?: string;
	actions?: React.ReactNode;
	badge?: React.ReactNode;
	/** The description, and lines like it. */
	children?: React.ReactNode;
	className?: string;
	style?: React.CSSProperties;
}

/** Page heading and description. Actions sit right of them, or under them on a phone. */
export function PageHeader({
	title,
	kicker: _kicker,
	actions,
	badge,
	children,
	className,
	style,
}: PageHeaderProps) {
	return (
		<header
			style={style}
			className={cn(
				"grid gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start",
				className,
			)}
		>
			<div className="min-w-0">
				<div className="flex min-w-0 flex-wrap items-center gap-2">
					<h1 className="min-w-0 font-display text-title-sm md:text-title">{title}</h1>
					{badge}
				</div>
				{children && (
					<div className="mt-1 text-helper text-pretty text-muted-foreground sm:text-ui [&>p]:max-w-[60ch]">
						{children}
					</div>
				)}
			</div>
			{actions && <div className="flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
		</header>
	);
}
