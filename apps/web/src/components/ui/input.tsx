import { Input as InputPrimitive } from "@base-ui/react/input";
import type * as React from "react";

import { fieldControl } from "@/components/ui/field-control";
import { cn } from "@/lib/utils";

type InputProps = Omit<React.ComponentProps<"input">, "size"> & {
	/** `lg` is 44px everywhere: sign-in and setup. */
	size?: "default" | "lg";
};

/**
 * Callers set `name`, `type`, `inputMode` and `autoComplete`, and turn
 * `spellCheck` off for emails, addresses and codes.
 */
function Input({ className, size = "default", ...props }: InputProps) {
	const isDate = props.type === "date" || props.type === "datetime-local";
	return (
		<InputPrimitive
			data-slot="input"
			data-empty={(isDate && props.value === "") || undefined}
			className={cn(
				fieldControl,
				// Not `read-only:`, which also matches a disabled field.
				"[&[readonly]]:bg-muted",
				// An empty date shows the browser's stand-in, in Safari today's date, as a placeholder.
				"data-empty:not-focus:text-muted-foreground",
				size === "lg" ? "h-11" : "h-(--control-height)",
				className,
			)}
			{...props}
		/>
	);
}

export type { InputProps };
export { Input };
