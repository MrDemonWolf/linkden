"use client";

import { env } from "@linkden/env/web";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { AuthView, WIDE_BUTTON } from "@/components/admin/auth-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { localHttpUrl } from "@/lib/local-development";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { type FinishFacts, finishView } from "../finish";
import { readBlocks, readPublishing } from "../requests";

const LINK_WORDS = {
	"add-first": "Add your first link",
	"add-more": "Add more links",
	editor: "Open the editor",
} as const;

async function copyAddress(address: string) {
	try {
		await navigator.clipboard.writeText(address);
		notify.success("Link copied");
	} catch {
		notify.error("Couldn't copy. Select the address and copy it yourself.");
	}
}

export function FinishStep() {
	const address = env.NEXT_PUBLIC_SITE_URL;
	const client = useQueryClient();
	const [facts, setFacts] = useState<FinishFacts | null>(null);
	/** Goes up with each "Try again". */
	const [attempt, setAttempt] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` reads again
	useEffect(() => {
		let isGone = false;
		void Promise.allSettled([readPublishing(client), readBlocks(client)]).then(
			([publishing, blocks]) => {
				if (isGone) return;
				setFacts({
					publishing: publishing.status === "fulfilled" ? publishing.value : null,
					hasLink:
						blocks.status === "fulfilled"
							? blocks.value.some((block) => block.status === "published")
							: null,
				});
			},
		);
		return () => {
			isGone = true;
		};
	}, [client, attempt]);

	const view = finishView(facts, { address, isLocal: localHttpUrl(address) !== null });

	const action = (kind: NonNullable<typeof view.primary>, variant: "default" | "outline") => {
		const look = cn(buttonVariants({ variant, size: "lg" }), WIDE_BUTTON);
		if (kind === "retry") {
			return (
				<Button
					key="retry"
					size="lg"
					className={WIDE_BUTTON}
					onClick={() => {
						setFacts(null);
						setAttempt((count) => count + 1);
					}}
				>
					Try again
				</Button>
			);
		}
		if (kind === "view") {
			return (
				<a key="view" href={address} target="_blank" rel="noopener" className={look}>
					View page
					<ArrowUpRight aria-hidden="true" />
					<span className="sr-only"> (opens in new tab)</span>
				</a>
			);
		}
		// One key for all three: the link keeps the focus when its words change. A full load, not a
		// client navigation: after a reset the editor must not show what it read before.
		return (
			<a key="editor" href="/admin/links" className={look}>
				{LINK_WORDS[kind]}
			</a>
		);
	};

	return (
		<AuthView
			// "Try again" takes its own button away, so the screen opens anew: focus on the heading.
			key={attempt}
			title={view.title}
			description={
				// A status, because the answer arrives after the screen has opened.
				<p role="status" className="wrap-anywhere">
					{view.text}
				</p>
			}
			focus="heading"
		>
			<div className="flex flex-col gap-3">
				{view.canCopy && (
					<Button
						key="copy"
						type="button"
						variant="link"
						className="-mt-3 -ml-1 self-start px-1"
						onClick={() => void copyAddress(address)}
					>
						<Copy aria-hidden="true" />
						Copy link
					</Button>
				)}
				{view.primary && action(view.primary, "default")}
				{view.secondary && action(view.secondary, "outline")}
			</div>
		</AuthView>
	);
}
