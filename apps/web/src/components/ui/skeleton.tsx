import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
	return (
		<div
			data-slot="skeleton"
			aria-hidden="true"
			className={cn("rounded-md bg-skeleton motion-safe:animate-pulse", className)}
			{...props}
		/>
	);
}

export { Skeleton };
