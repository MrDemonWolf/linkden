import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import * as React from "react";
import { cn } from "../utils";

/**
 * On is a primary edge and thumb on the accent fill, never a primary track: a
 * list of switches must not outshine the one main button. The switch has its own
 * hover and pressed look, so it never takes `state-layer`. Keep 16px between it
 * and the next control.
 */
const Switch = React.forwardRef<
	React.ComponentRef<typeof SwitchPrimitive.Root>,
	React.ComponentPropsWithoutRef<typeof SwitchPrimitive.Root>
>(({ className, ...props }, ref) => (
	<SwitchPrimitive.Root
		ref={ref}
		data-slot="switch"
		className={cn(
			"peer group/switch relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 transition-[background-color,border-color] duration-fast focus-ring",
			// The 36x20 switch takes 44x44 on touch and 36x32 with a mouse. The insets
			// start inside the 2px border.
			"after:absolute after:-inset-x-1.5 after:-inset-y-3.5 after:content-[''] md:pointer-fine:after:-inset-x-0.5 md:pointer-fine:after:-inset-y-2",
			"data-unchecked:border-input-border data-unchecked:bg-card data-checked:border-primary data-checked:bg-accent",
			"data-unchecked:not-data-disabled:hover:border-muted-foreground data-unchecked:not-data-disabled:active:border-muted-foreground",
			"data-checked:not-data-disabled:hover:border-primary-hover data-checked:not-data-disabled:active:border-primary-hover",
			// Base UI renders a <span>, which `:disabled` never matches.
			"data-disabled:cursor-not-allowed data-disabled:bg-muted data-unchecked:data-disabled:border-border data-checked:data-disabled:border-muted-foreground",
			"aria-invalid:border-destructive!",
			className,
		)}
		{...props}
	>
		<SwitchPrimitive.Thumb
			className={cn(
				"pointer-events-none flex size-4 items-center justify-center rounded-full transition-[translate,background-color] duration-fast ease-out",
				"data-unchecked:translate-x-0 data-unchecked:bg-input-border data-checked:translate-x-4 data-checked:bg-primary data-checked:text-primary-foreground",
				"data-unchecked:not-data-disabled:group-hover/switch:bg-muted-foreground data-unchecked:not-data-disabled:group-active/switch:bg-muted-foreground",
				"data-checked:not-data-disabled:group-hover/switch:bg-primary-hover data-checked:not-data-disabled:group-active/switch:bg-primary-hover",
				"data-disabled:bg-muted-foreground data-disabled:text-muted",
				// Forced colours paints thumb and track alike, so the thumb needs an edge.
				"forced-colors:border-2",
			)}
		>
			{/* On is a check as well as a colour and a position. */}
			<svg
				aria-hidden="true"
				className="size-2.5 opacity-0 group-data-checked/switch:opacity-100"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth="4"
				strokeLinecap="round"
				strokeLinejoin="round"
			>
				<path d="M20 6 9 17l-5-5" />
			</svg>
		</SwitchPrimitive.Thumb>
	</SwitchPrimitive.Root>
));
Switch.displayName = "Switch";

export { Switch };
export default Switch;
