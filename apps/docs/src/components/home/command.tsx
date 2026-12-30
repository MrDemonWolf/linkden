"use client";

import { Check, Clipboard } from "lucide-react";
import { Fragment } from "react";
import { useCopy } from "../copy";

/** One block of commands for one terminal, with its own copy button. */
export function Command({
	label,
	code,
	copyLabel,
}: {
	/** What the commands do. Needed when a step has more than one block. */
	label?: string;
	code: string;
	/** Name of the copy button, such as "Copy the commands for step 1". */
	copyLabel: string;
}) {
	const { message, copy } = useCopy(code);

	return (
		<figure className="ld-command">
			{label ? <figcaption>{label}</figcaption> : null}
			<div>
				<pre>
					{/* Words such as --local and linkden-db stay whole when a line wraps. */}
					<code>
						{code.split(/(\S*-\S*)/).map((part, index) =>
							index % 2 ? (
								<span key={index}>{part}</span>
							) : (
								// A web address may break after "//" or a later slash. A file path stays whole.
								part.split(/(?<=:\/\/(?:\S*\/)?)(?!\/)/).map((piece, at) => (
									<Fragment key={`${index}-${at}`}>
										{at > 0 && <wbr />}
										{piece}
									</Fragment>
								))
							),
						)}
					</code>
				</pre>
				<button
					type="button"
					data-ld-needs-js=""
					aria-label={copyLabel}
					title="Copy"
					onClick={copy}
				>
					{message === "Copied" ? <Check aria-hidden="true" /> : <Clipboard aria-hidden="true" />}
				</button>
			</div>
			<p role="status">{message}</p>
		</figure>
	);
}
