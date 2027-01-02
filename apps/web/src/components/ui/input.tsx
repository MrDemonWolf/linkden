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
	return (
		<InputPrimitive
			data-slot="input"
			className={cn(
				fieldControl,
				// Not `read-only:`, which also matches a disabled field.
				"[&[readonly]]:bg-muted",
				size === "lg" ? "h-11" : "h-(--control-height)",
				className,
			)}
			{...props}
		/>
	);
}

export type { InputProps };
export { Input };
