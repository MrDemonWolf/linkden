"use client";

import { CodeBlock } from "fumadocs-ui/components/codeblock";
import { buttonVariants } from "fumadocs-ui/components/ui/button";
import { Check, Clipboard } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";

/** Copies the text, and holds the line that says whether it worked. */
export function useCopy(text: string) {
	const [message, setMessage] = useState("");
	const timer = useRef<number>(undefined);
	useEffect(() => () => window.clearTimeout(timer.current), []);

	async function copy() {
		window.clearTimeout(timer.current);
		// Empty first, so a second copy is read out too.
		setMessage("");
		try {
			await navigator.clipboard.writeText(text);
			setMessage("Copied");
			timer.current = window.setTimeout(() => setMessage(""), 4000);
		} catch {
			setMessage("Couldn't copy. Select the text instead.");
		}
	}

	return { message, copy };
}

/** The code block of Fumadocs, with a copy button that says whether it worked. */
export function CopyBlock({
	text,
	children,
	...props
}: ComponentProps<typeof CodeBlock> & { text: string }) {
	const { message, copy } = useCopy(text);
	return (
		<>
			<CodeBlock
				{...props}
				allowCopy={false}
				Actions={({ className }) => (
					<div className={className}>
						<button
							type="button"
							data-ld-needs-js=""
							aria-label="Copy code"
							title="Copy"
							onClick={copy}
							className={buttonVariants({
								size: "icon-xs",
								className: "hover:text-fd-accent-foreground",
							})}
						>
							{message === "Copied" ? (
								<Check aria-hidden="true" />
							) : (
								<Clipboard aria-hidden="true" />
							)}
						</button>
					</div>
				)}
			>
				{children}
			</CodeBlock>
			<p role="status" className="not-prose ld-copied">
				{message}
			</p>
		</>
	);
}
