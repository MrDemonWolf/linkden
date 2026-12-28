import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox";
import * as React from "react";
import { cn } from "../utils";

export interface CheckboxProps
	extends React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root> {
	/** Kept for older callers. New code wraps the box and its text in one `<label>`. */
	label?: string;
}

const Checkbox = React.forwardRef<React.ComponentRef<typeof CheckboxPrimitive.Root>, CheckboxProps>(
	({ className, label, id, ...props }, ref) => {
		const generatedId = React.useId();
		const checkboxId = id || generatedId;

		const checkbox = (
			<CheckboxPrimitive.Root
				ref={ref}
				id={checkboxId}
				data-slot="checkbox"
				className={cn(
					// The border is the whole unchecked control, so it takes the 3:1
					// control boundary token (WCAG 1.4.11), not the hairline.
					"peer relative inline-flex size-4.5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-input-border bg-card transition-[background-color,border-color,color] duration-fast focus-ring",
					// The 18px box takes a 44px target on touch and 24px with a mouse.
					"after:absolute after:-inset-3.5 after:content-[''] md:pointer-fine:after:-inset-1",
					"not-data-[disabled]:not-aria-invalid:hover:border-muted-foreground",
					"data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground",
					"data-indeterminate:border-primary data-indeterminate:bg-primary data-indeterminate:text-primary-foreground",
					"data-checked:not-data-[disabled]:hover:border-primary-hover data-checked:not-data-[disabled]:hover:bg-primary-hover data-indeterminate:not-data-[disabled]:hover:border-primary-hover data-indeterminate:not-data-[disabled]:hover:bg-primary-hover",
					"aria-invalid:border-destructive aria-invalid:shadow-[inset_0_0_0_1px_var(--destructive)]",
					// Base UI renders a <span>: `:disabled` never matches, `data-disabled` does.
					"data-[disabled]:cursor-not-allowed data-[disabled]:border-border data-[disabled]:bg-muted data-[disabled]:text-muted-foreground",
					className,
				)}
				{...props}
			>
				<CheckboxPrimitive.Indicator className="flex items-center justify-center text-current">
					<svg
						aria-hidden="true"
						xmlns="http://www.w3.org/2000/svg"
						width="14"
						height="14"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="3"
						strokeLinecap="round"
						strokeLinejoin="round"
					>
						<path d={props.indeterminate ? "M6 12h12" : "M20 6 9 17l-5-5"} />
					</svg>
				</CheckboxPrimitive.Indicator>
			</CheckboxPrimitive.Root>
		);

		if (label) {
			return (
				<div className="flex items-center gap-2">
					{checkbox}
					<label
						htmlFor={checkboxId}
						className="text-ui font-medium leading-none text-foreground peer-data-disabled:cursor-not-allowed"
					>
						{label}
					</label>
				</div>
			);
		}

		return checkbox;
	},
);
Checkbox.displayName = "Checkbox";

export { Checkbox };
export default Checkbox;
