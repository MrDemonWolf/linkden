/** What the finish screen could find out. */
export interface FinishFacts {
	/** Null when the publishing status could not be read. */
	publishing: {
		mode: "direct" | "static";
		available: boolean;
		unavailableReason: string | null;
	} | null;
	/** Whether a block is on the page. Null when that could not be read. */
	hasLink: boolean | null;
}

type FinishAction = "view" | "add-first" | "add-more" | "editor" | "retry";

export interface FinishView {
	title: string;
	text: string;
	/** The page's address stands in the text and works for other people: "Copy link" shows under it. */
	canCopy: boolean;
	primary: FinishAction | null;
	secondary: FinishAction | null;
}

/**
 * The words and buttons of the finish screen. `null` facts: still being read. It
 * never says that the page is live, because nothing here opens the address.
 */
export function finishView(
	facts: FinishFacts | null,
	{ address, isLocal }: { address: string; isLocal: boolean },
): FinishView {
	// Both steps can be skipped, so it does not say that anything was saved.
	const finished = { title: "Setup is finished", canCopy: false } as const;
	if (!facts) {
		return {
			...finished,
			text: "Checking your publishing setup…",
			primary: null,
			secondary: "editor",
		};
	}
	const { publishing, hasLink } = facts;
	if (!publishing) {
		return {
			...finished,
			text: "Couldn't check your publishing setup.",
			primary: "retry",
			secondary: "editor",
		};
	}
	const isEmpty = hasLink === false;
	if (publishing.mode === "direct") {
		return {
			title: "Your page is ready",
			text: isLocal
				? `It runs on this computer at ${address}. Other people can't open it yet.`
				: `Open ${address} to see what visitors see.`,
			canCopy: !isLocal,
			primary: isEmpty ? "add-first" : "view",
			secondary: isEmpty ? "view" : "add-more",
		};
	}
	const later = isEmpty
		? "Add a link, then publish from the editor."
		: "Visitors will see your page after you publish it from the editor.";
	return {
		...finished,
		text: publishing.available
			? later
			: ["Visitors won't see your page yet.", publishing.unavailableReason]
					.filter(Boolean)
					.join(" "),
		primary: isEmpty ? "add-first" : "editor",
		secondary: null,
	};
}
