import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";

import { cn } from "@/lib/utils";

/** Replaces the shared disabled fill and border on the two variants that have neither at rest. */
const CLEAR_WHEN_DISABLED =
	"disabled:border-transparent disabled:bg-transparent aria-disabled:not-aria-busy:border-transparent aria-disabled:not-aria-busy:bg-transparent";

const buttonVariants = cva(
	[
		"group/button inline-flex shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-md border border-transparent text-ui leading-[calc(1.25/0.875)] font-medium whitespace-nowrap select-none md:text-[length:var(--control-font-size)]",
		"transition-[background-color,border-color,color,translate] duration-fast focus-ring active:not-aria-[haspopup]:not-disabled:not-aria-disabled:translate-y-px",
		// Off, not washed out: full opacity and readable text. A loading button is
		// `aria-disabled` and busy, so it keeps its own colours.
		"disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground aria-disabled:cursor-not-allowed aria-disabled:not-aria-busy:border-border aria-disabled:not-aria-busy:bg-muted aria-disabled:not-aria-busy:text-muted-foreground aria-busy:cursor-progress",
		"aria-invalid:border-destructive aria-invalid:shadow-[inset_0_0_0_1px_var(--destructive)]",
		"[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	],
	{
		variants: {
			// Filled variants paint under their transparent border, so the fill lines up
			// with the fields and cards around it. `bg-clip-padding` sits on the others
			// only: a bare `buttonVariants()` call joins classes without merging them,
			// so a padding clip in the base string would win over a variant's own.
			// `not-aria-disabled` as well as `not-disabled`: a loading button and one that
			// stays focusable to explain itself have no native `disabled`.
			variant: {
				default:
					"bg-primary text-primary-foreground hover:not-disabled:not-aria-disabled:bg-primary-hover active:not-disabled:not-aria-disabled:bg-primary-pressed",
				outline:
					"border-input-border bg-card bg-clip-padding text-foreground state-layer hover:not-disabled:not-aria-disabled:border-muted-foreground",
				secondary: "bg-secondary text-secondary-foreground state-layer",
				ghost: ["bg-clip-padding state-layer", CLEAR_WHEN_DISABLED],
				// Opens a confirmation. The last step inside one is `destructive-solid`.
				destructive:
					"bg-destructive-subtle text-destructive hover:not-disabled:not-aria-disabled:border-destructive-border active:not-disabled:not-aria-disabled:border-destructive-border",
				"destructive-solid":
					"bg-destructive text-destructive-foreground hover:not-disabled:not-aria-disabled:bg-destructive-hover active:not-disabled:not-aria-disabled:bg-destructive-hover",
				link: [
					"bg-clip-padding text-accent-foreground underline decoration-1 underline-offset-4",
					"hover:not-disabled:not-aria-disabled:decoration-2 active:not-disabled:not-aria-disabled:text-foreground active:not-disabled:not-aria-disabled:decoration-2",
					CLEAR_WHEN_DISABLED,
					"disabled:no-underline aria-disabled:not-aria-busy:no-underline",
				],
			},
			// SIZING RULE: do not let a `shadcn add button` overwrite flatten this.
			// The size tokens are 44px on touch at any width and shrink for a mouse
			// from md up (index.css), with their own values on the public page.
			size: {
				default:
					"h-(--control-height) gap-2 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
				/** An alias of `sm`, kept until its last callers move. */
				xs: "h-(--control-height-compact) gap-2 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
				sm: "h-(--control-height-compact) gap-2 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
				lg: "h-(--control-height-large) gap-2 px-5 has-data-[icon=inline-end]:pr-4 has-data-[icon=inline-start]:pl-4",
				icon: "size-(--control-height)",
				"icon-sm": "size-(--control-height-compact)",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

type ButtonProps = ButtonPrimitive.Props &
	VariantProps<typeof buttonVariants> & {
		/** A request is in flight. */
		loading?: boolean;
		/** The label while loading, such as "Saving…". Falls back to the children. */
		loadingText?: string;
	};

/**
 * A mouse press takes focus on release instead of at once. Leaving a field can show its
 * error, which moves the button, and the click would then miss it. A press that began
 * somewhere else, such as a text selection let go over the button, changes nothing.
 * Submit buttons have it already; spread it on any other button that can move this way.
 */
const FOCUS_ON_RELEASE = {
	onMouseDown: (event: React.MouseEvent<HTMLElement>) => {
		event.preventDefault();
		if (event.button !== 0) return;
		const button = event.currentTarget;
		// The next press ends it too: a native menu can keep the release from the page.
		const press = new AbortController();
		const { signal } = press;
		window.addEventListener("mousedown", () => press.abort(), { capture: true, signal });
		window.addEventListener(
			"mouseup",
			({ target }) => {
				press.abort();
				if (!(target instanceof Node) || !button.contains(target)) return;
				button.focus({ preventScroll: true, focusVisible: false });
			},
			{ capture: true, signal },
		);
	},
};

/**
 * A real button. For navigation, style a `<Link>` or `<a>` with `buttonVariants`
 * instead: rendering an anchor through Button (with `nativeButton` off) makes
 * Base UI add `role="button"`, so screen readers announce the link as a button.
 *
 * Pass `loading` (true or false, not left out) on a button that sends a request.
 * While it is true the button keeps its colours, its width and the focus, says it
 * is busy, and ignores further presses. Announce the result elsewhere, in a
 * status line or a toast. A submit button also takes focus only when the mouse is released.
 */
function Button({
	className,
	variant = "default",
	size = "default",
	loading,
	loadingText,
	disabled,
	focusableWhenDisabled,
	children,
	...props
}: ButtonProps) {
	return (
		<ButtonPrimitive
			data-slot="button"
			data-loading={loading || undefined}
			aria-busy={loading || undefined}
			disabled={disabled || loading}
			focusableWhenDisabled={loading || focusableWhenDisabled}
			className={cn(buttonVariants({ variant, size, className }))}
			{...(props.type === "submit" && FOCUS_ON_RELEASE)}
			{...props}
		>
			{loading === undefined ? (
				children
			) : (
				<LoadingLabel loading={loading} loadingText={loadingText}>
					{children}
				</LoadingLabel>
			)}
		</ButtonPrimitive>
	);
}

/** Both labels share one grid cell, so the button is always as wide as the longer one. */
function LoadingLabel({
	loading,
	loadingText,
	children,
}: Pick<ButtonProps, "loading" | "loadingText" | "children">) {
	const label = "inline-flex items-center justify-center gap-[inherit] [grid-area:1/1]";
	return (
		<span className="inline-grid gap-[inherit]">
			<span className={cn(label, loading && "invisible")} aria-hidden={loading || undefined}>
				{children}
			</span>
			{/* The spinner takes the place of the label's own icon. `wrap-normal`: beside it a short
			    word such as "Loading…" would break in the middle on a button that wraps. */}
			<span
				className={cn(
					label,
					"wrap-normal [&>svg:not([data-slot=spinner])]:hidden",
					!loading && "invisible",
				)}
				aria-hidden={!loading || undefined}
			>
				<LoaderCircle
					data-slot="spinner"
					className={cn(loading && "animate-spin")}
					aria-hidden="true"
				/>
				{loadingText ?? children}
			</span>
		</span>
	);
}

export type { ButtonProps };
export { Button, buttonVariants, FOCUS_ON_RELEASE };
