/** The box alone. InputGroup uses it and draws the other states through `has-[…]`. */
export const fieldFrame =
	"w-full min-w-0 rounded-md border border-input-border bg-card transition-[border-color,background-color] duration-fast hover:border-muted-foreground";

/**
 * The look every text-like control shares: Input, Textarea and the Select
 * trigger. Set a height beside it.
 */
export const fieldControl = [
	fieldFrame,
	"px-3 text-[length:var(--field-font-size)] text-foreground placeholder:text-muted-foreground focus-ring",
	// A second, inset line, so an error is more than a change of colour and
	// nothing moves when it appears.
	"aria-invalid:border-destructive aria-invalid:shadow-[inset_0_0_0_1px_var(--destructive)]",
	"disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100",
].join(" ");
