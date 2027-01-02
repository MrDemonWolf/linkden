import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import * as React from "react";
import { cn } from "../utils";

/**
 * One tab, for the triggers below and for real links styled as tabs, which mark
 * the current one with `aria-current="page"`. Every tab is medium weight, so
 * choosing one never shifts its neighbours. The focus outline is inset because a
 * scrolling strip would clip one drawn outside.
 */
const tabTriggerClass = cn(
	"inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border-b-2 border-transparent px-3 text-ui font-medium text-muted-foreground no-underline transition-[color,border-color] duration-fast focus-ring-inset md:pointer-fine:min-h-10",
	"hover:border-input-border hover:text-foreground",
	"data-[active]:border-primary data-[active]:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground",
	"data-[disabled]:cursor-not-allowed data-[disabled]:border-transparent data-[disabled]:text-muted-foreground",
);

const Tabs = TabsPrimitive.Root;

const TabsList = React.forwardRef<
	React.ComponentRef<typeof TabsPrimitive.List>,
	React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
	<TabsPrimitive.List
		ref={ref}
		data-slot="tabs-list"
		className={cn(
			// `relative` makes the list its tabs' offsetParent. Base UI scrolls the
			// active tab into view on mount by its offsetLeft, which is measured from
			// the nearest positioned ancestor; without this a scrolling strip measures
			// from a far-off ancestor and opens scrolled to its end.
			// The line is a background, so the current tab covers it. Firefox loses a 1px inset shadow at 125% zoom.
			"relative flex min-w-0 gap-1 overflow-x-auto [background:linear-gradient(var(--border),var(--border))_bottom/100%_1px_no-repeat] [scrollbar-width:none] forced-colors:border-b",
			className,
		)}
		{...props}
	/>
));
TabsList.displayName = "TabsList";

const TabsTrigger = React.forwardRef<
	React.ComponentRef<typeof TabsPrimitive.Tab>,
	React.ComponentPropsWithoutRef<typeof TabsPrimitive.Tab>
>(({ className, ...props }, ref) => (
	<TabsPrimitive.Tab
		ref={ref}
		data-slot="tabs-trigger"
		className={cn(tabTriggerClass, className)}
		{...props}
	/>
));
TabsTrigger.displayName = "TabsTrigger";

const TabsContent = React.forwardRef<
	React.ComponentRef<typeof TabsPrimitive.Panel>,
	React.ComponentPropsWithoutRef<typeof TabsPrimitive.Panel>
>(({ className, ...props }, ref) => (
	<TabsPrimitive.Panel
		ref={ref}
		data-slot="tabs-content"
		className={cn("mt-2 focus-ring", className)}
		{...props}
	/>
));
TabsContent.displayName = "TabsContent";

export { Tabs, TabsContent, TabsList, TabsTrigger, tabTriggerClass };
