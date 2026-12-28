"use client";

import { useState } from "react";
import { LegalTextDialog } from "@/components/public/legal-text-dialog";

const LINK =
	"inline-flex min-h-11 cursor-pointer items-center rounded-sm text-helper text-muted-foreground decoration-1 underline-offset-4 focus-ring hover:text-foreground hover:underline md:pointer-fine:min-h-6";

function LegalLink({
	title,
	url,
	text,
}: {
	title: string;
	url: string | null;
	text: string | null;
}) {
	const [open, setOpen] = useState(false);
	if (url) {
		return (
			<a href={url} target="_blank" rel="noopener noreferrer" className={LINK}>
				{title}
				<span className="sr-only"> (opens in a new tab)</span>
			</a>
		);
	}
	if (!text) return null;
	return (
		<>
			<button
				type="button"
				aria-haspopup="dialog"
				className={LINK}
				onClick={(event) => {
					// Safari does not focus a pressed button, and the dialog gives focus back
					// to whatever had it.
					event.currentTarget.focus();
					setOpen(true);
				}}
			>
				{title}
			</button>
			<LegalTextDialog open={open} onOpenChange={setOpen} title={title} text={text} />
		</>
	);
}

export interface LegalBranding {
	ppUrl: string | null;
	ppText: string | null;
	tosUrl: string | null;
	tosText: string | null;
}

/** The API sends only the link or the text that is in use, so the mode is not read here. */
export function LegalLinks({ branding }: { branding: LegalBranding | undefined }) {
	if (!branding) return null;
	const { ppUrl, ppText, tosUrl, tosText } = branding;
	if (!ppUrl && !ppText && !tosUrl && !tosText) return null;
	return (
		<div className="flex flex-wrap gap-x-4">
			<LegalLink title="Privacy Policy" url={ppUrl} text={ppText} />
			<LegalLink title="Terms of Service" url={tosUrl} text={tosText} />
		</div>
	);
}
