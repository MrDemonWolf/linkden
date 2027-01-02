"use client";

import { ArrowLeft, Mail, MailOpen, Reply, Trash2 } from "lucide-react";
import { type ReactNode, useId } from "react";
import { formatInTimeZone, useAdminTimeZone } from "@/components/admin/analytics/admin-time-zone";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CopyValue } from "./copy-value";
import { replyHref } from "./mailto";
import { type InboxMessage, senderName } from "./message";

const LINK =
	"rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75";

/** Digits and the marks people write between them. Dial codes and words stay text. */
const PHONE_NUMBER = /^\+?\(?\d[\d\s()./-]{3,}$/;

const ANSWERS: Record<string, BadgeTone> = { yes: "success", no: "danger", maybe: "warning" };

/** Under 1024px a message starts with the way back to the list. */
export function BackToInbox({ onBack }: { onBack: () => void }) {
	return (
		<Button variant="ghost" onClick={onBack} className="-ms-3 self-start lg:hidden">
			<ArrowLeft className="rtl:-scale-x-100" aria-hidden="true" />
			Back to Inbox
		</Button>
	);
}

/** Only the details this visitor filled in. */
function detailsOf(message: InboxMessage): { label: string; value: ReactNode }[] {
	const { whereMet, phone, company, rating, attending, guests, blockTitle } = message;
	const text = (value: string) => (
		<span dir="auto" className="block">
			{value}
		</span>
	);
	const details: { label: string; value: ReactNode }[] = [];
	if (whereMet) details.push({ label: "Where you met", value: text(whereMet) });
	if (phone) {
		const number = <bdi dir="ltr">{phone}</bdi>;
		const value = (
			// The link and the button are taller than the line: the rows keep one distance.
			<span className="-my-1.5 flex items-center gap-1 pointer-coarse:-my-3.75">
				{PHONE_NUMBER.test(phone.trim()) ? (
					<a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={LINK}>
						{number}
					</a>
				) : (
					number
				)}
				<CopyValue value={phone} name="phone number" />
			</span>
		);
		details.push({ label: "Phone", value });
	}
	if (company) details.push({ label: "Company", value: text(company) });
	if (rating !== null) details.push({ label: "Rating", value: `${rating} out of 5` });
	if (attending) {
		const tone = ANSWERS[attending.toLowerCase()] ?? "neutral";
		const word = attending.charAt(0).toUpperCase() + attending.slice(1);
		details.push({
			label: "Attending",
			value: (
				<Badge tone={tone} className="whitespace-normal">
					{word}
				</Badge>
			),
		});
	}
	if (guests !== null) details.push({ label: "Guests", value: guests });
	if (blockTitle) details.push({ label: "Form", value: text(blockTitle) });
	return details;
}

interface ConnectionDetailProps {
	connection: InboxMessage;
	onMarkRead: () => void;
	onMarkUnread: () => void;
	onDelete: () => void;
}

/** The open message: sender, actions, message, details. */
export function ConnectionDetail({
	connection,
	onMarkRead,
	onMarkUnread,
	onDelete,
}: ConnectionDetailProps) {
	const id = useId();
	const timeZone = useAdminTimeZone();
	const details = detailsOf(connection);

	return (
		<article aria-labelledby={`${id}-name`} className="@container/message">
			<div className="@container flex items-start gap-3 px-4 pt-4 sm:px-6 sm:pt-6">
				<span
					aria-hidden="true"
					// With very large text on a phone the name and address need its place. The header's own
					// width in rem, because a viewport query misses a larger root font size.
					className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-ui font-medium whitespace-nowrap text-muted-foreground @max-[14rem]:hidden"
				>
					{initials(connection.name)}
				</span>
				<div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
					<div className="min-w-0">
						<h2
							id={`${id}-name`}
							data-message-heading=""
							tabIndex={-1}
							dir="auto"
							className="rounded-sm font-display text-heading focus-ring"
						>
							{senderName(connection)}
						</h2>
						{/* Text, not a second mail link: Reply is the one way to write from here. */}
						<div className="flex items-center gap-x-1 text-ui @max-[14rem]:flex-wrap">
							<bdi dir="ltr" className="min-w-0 select-all">
								{connection.email}
							</bdi>
							<CopyValue value={connection.email} name="email address" />
						</div>
					</div>
					<time
						dateTime={new Date(connection.createdAt).toISOString()}
						className="text-helper text-muted-foreground"
					>
						{formatInTimeZone(connection.createdAt, timeZone, {
							weekday: "short",
							month: "short",
							day: "numeric",
							year: "numeric",
							hour: "numeric",
							minute: "2-digit",
						})}
					</time>
				</div>
			</div>

			{/* Under 384px the three actions fit one line with less space around the words. */}
			<div className="mt-2 flex flex-wrap gap-2 bg-card px-4 py-2 max-[24rem]:gap-1.5 max-[14rem]:px-2 max-[24rem]:*:px-2.5 max-[14rem]:*:px-1.5 sm:px-6 max-lg:top-(--shell-header-height,65px) max-lg:z-10 @min-[17rem]/message:max-lg:[@media(min-height:30.01rem)]:sticky">
				<a
					href={replyHref(connection)}
					aria-describedby={`${id}-reply`}
					className={cn(buttonVariants())}
				>
					<Reply className="max-[24rem]:hidden rtl:-scale-x-100" aria-hidden="true" />
					Reply
				</a>
				{connection.isRead ? (
					<Button variant="outline" onClick={onMarkUnread}>
						{/* On a phone the three actions fit one line without these. */}
						<Mail className="max-sm:hidden" aria-hidden="true" />
						Mark as unread
					</Button>
				) : (
					<Button variant="outline" onClick={onMarkRead}>
						<MailOpen className="max-sm:hidden" aria-hidden="true" />
						Mark as read
					</Button>
				)}
				<Button variant="destructive" onClick={onDelete}>
					<Trash2 className="max-sm:hidden" aria-hidden="true" />
					Delete
				</Button>
			</div>
			<p
				id={`${id}-reply`}
				className="max-w-[60ch] px-4 pb-4 text-helper text-pretty text-muted-foreground sm:px-6"
			>
				Reply opens your email app, and you send your answer from there. If nothing opens, copy the
				email address above.
			</p>

			<div className="space-y-2 border-t border-border p-4 sm:p-6">
				{connection.subject?.trim() && (
					<h3 dir="auto" className="max-w-[58ch] text-ui font-medium">
						{connection.subject}
					</h3>
				)}
				<p
					dir="auto"
					data-message-text=""
					className={cn(
						// "ch" is the wide "0": lines of real text are about 65 characters.
						"max-w-[58ch] text-ui whitespace-pre-wrap",
						!connection.message.trim() && "text-muted-foreground",
					)}
				>
					{connection.message.trim() || "No message"}
				</p>
			</div>

			{details.length > 0 && (
				<div className="space-y-3 border-t border-border p-4 sm:p-6">
					<h3 className="text-ui font-medium">Other details</h3>
					<dl className="max-lg:[&_:is(a,button)]:scroll-mt-20 grid max-w-[58ch] gap-x-4 gap-y-3 text-ui sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-baseline">
						{details.map(({ label, value }) => (
							<div key={label} className="min-w-0 sm:contents">
								<dt className="text-muted-foreground">{label}</dt>
								<dd className="min-w-0">{value}</dd>
							</div>
						))}
					</dl>
				</div>
			)}
		</article>
	);
}
