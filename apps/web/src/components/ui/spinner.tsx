import { Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Decorative by itself, so put words beside it. With `label` it brings its own,
 * announced as a status.
 */
function Spinner({
	className,
	label,
	...props
}: React.ComponentProps<"svg"> & {
	/** Visible text, such as "Checking your sign-in…". */
	label?: string;
}) {
	const icon = (
		<Loader2Icon
			data-slot="spinner"
			aria-hidden="true"
			className={cn("size-4 shrink-0 animate-spin", className)}
			{...props}
		/>
	);
	if (!label) return icon;
	return (
		<span role="status" className="inline-flex items-center gap-2 text-ui text-muted-foreground">
			{icon}
			{label}
		</span>
	);
}

export { Spinner };
