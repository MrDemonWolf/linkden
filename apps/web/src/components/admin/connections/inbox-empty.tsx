"use client";

import { env } from "@linkden/env/web";
import { ArrowUpRight, Inbox } from "lucide-react";
import { EmptyState } from "@/components/admin/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty";
import { cn } from "@/lib/utils";

/** Whether visitors can find a contact form on the page. Undefined when the blocks are not known. */
export type FormState = "none" | "hidden" | "live" | undefined;

export function contactFormState(
	blocks: readonly { type: string; status: string; isEnabled: boolean }[] | undefined,
): FormState {
	if (!blocks) return undefined;
	const forms = blocks.filter((block) => block.type === "connect");
	if (forms.length === 0) return "none";
	return forms.some((form) => form.isEnabled && form.status === "published") ? "live" : "hidden";
}

interface InboxEmptyProps {
	filter: "all" | "unread" | "read";
	isFormFiltered: boolean;
	/** Undefined when the settings are not known. */
	settings: Readonly<Record<string, string | undefined>> | undefined;
	/** The switch as it shows, which can be ahead of the saved setting. */
	isAccepting: boolean;
	form: FormState;
	/** A message is open beside this, and its Reply is the view's one filled button. */
	isBesideMessage: boolean;
	onShowAll: () => void;
	onTurnOn: () => void;
}

const NO_MATCH = { unread: "No unread messages", read: "No read messages" } as const;

/** Why there is nothing here, and what to do about it. The first case that is true wins. */
export function InboxEmpty({
	filter,
	isFormFiltered,
	settings,
	isAccepting,
	form,
	isBesideMessage,
	onShowAll,
	onTurnOn,
}: InboxEmptyProps) {
	const primary = !isBesideMessage;
	if (filter !== "all" || isFormFiltered) {
		return (
			<EmptyState
				kind="filtered"
				title={filter === "all" ? "No messages from this form" : NO_MATCH[filter]}
				action={{ label: "Show all messages", onClick: onShowAll }}
			/>
		);
	}
	if (settings && !isAccepting) {
		return (
			<EmptyState
				icon={Inbox}
				title="Messages are off"
				description="Visitors can't write to you right now."
				action={{ label: "Turn on messages", onClick: onTurnOn, primary }}
			/>
		);
	}
	if (settings && form === "none") {
		return (
			<EmptyState
				icon={Inbox}
				title="No contact form yet"
				description="Add one to your page so people can write to you."
				action={{ label: "Add a contact form", href: "/admin/links?add=connect", primary }}
			/>
		);
	}
	if (settings && form === "hidden") {
		return (
			<EmptyState
				icon={Inbox}
				title="Your contact form is hidden"
				description="Show it on your page so people can write to you."
				action={{ label: "Go to your blocks", href: "/admin/links", primary }}
			/>
		);
	}
	if (settings && form === "live" && settings.contact_delivery === "email") {
		return (
			<EmptyState
				icon={Inbox}
				title="Messages go to your email"
				description="Change this in Settings if you want them here too."
				action={{ label: "Email settings", href: "/admin/settings/email", primary }}
			/>
		);
	}
	const isReady = settings !== undefined && form === "live";
	if (!isReady) {
		return (
			<EmptyState icon={Inbox} title="No messages yet" description="New messages show up here." />
		);
	}
	// EmptyState links inside the editor. The page is outside it, so it takes a plain link.
	return (
		<Card>
			<CardContent>
				<Empty className="py-6 sm:py-8">
					<EmptyHeader className="max-w-md">
						<EmptyMedia variant="icon">
							<Inbox aria-hidden="true" />
						</EmptyMedia>
						<EmptyTitle>No messages yet</EmptyTitle>
						<EmptyDescription>New messages show up here.</EmptyDescription>
					</EmptyHeader>
					<EmptyContent>
						<a
							href={env.NEXT_PUBLIC_SITE_URL}
							target="_blank"
							rel="noopener noreferrer"
							className={cn(buttonVariants({ variant: primary ? "default" : "outline" }))}
						>
							View page
							<ArrowUpRight aria-hidden="true" />
							<span className="sr-only"> (opens in new tab)</span>
						</a>
					</EmptyContent>
				</Empty>
			</CardContent>
		</Card>
	);
}
