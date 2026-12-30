"use client";

import type { AppRouter } from "@linkden/api/routers/index";
import { NIGHTLY_COPY_DAYS } from "@linkden/validators/retention";
import { useQuery } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";
import { useAdminTimeZone } from "@/components/admin/analytics/admin-time-zone";
import { LoadingRegion } from "@/components/admin/skeleton-rows";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";

type NightlyStatus = inferRouterOutputs<AppRouter>["backup"]["nightlyStatus"];

const DOCS = "https://mrdemonwolf.github.io/linkden/docs/self-hosting";
const RESTORE = {
	label: "How to restore a copy",
	href: `${DOCS}/nightly-copies#restore-a-nightly-copy`,
};
const BY_HAND = { label: "Make a full copy yourself", href: `${DOCS}/nightly-copies#copy-by-hand` };
const CHECK = { label: "What to check", href: `${DOCS}/troubleshooting#nightly-copy-failed` };

const NOT_CHECKED = "Couldn't check the nightly copy.";
const MINUTE = 60_000;

/** The zone, or undefined (the browser's own) while it loads or when the browser doesn't know it. */
function knownZone(timeZone: string | undefined): string | undefined {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone });
		return timeZone;
	} catch {
		return undefined;
	}
}

/** The calendar day in that zone, as a number of days. Swedish writes dates as 2026-12-27. */
const dayNumber = (date: Date, timeZone: string | undefined) =>
	Date.parse(date.toLocaleDateString("sv-SE", { timeZone })) / 86_400_000;

const NEAR_DAYS: Record<number, string> = { [-1]: "yesterday", 0: "today", 1: "tomorrow" };

/** "today at 9:00 PM", or "December 20 at 9:00 PM" with "on" before it inside a sentence. */
export function copyTime(
	iso: string,
	now: Date,
	timeZone: string | undefined,
	{ inSentence = false }: { inSentence?: boolean } = {},
): string {
	const zone = knownZone(timeZone);
	const date = new Date(iso);
	const clock = date
		.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZone: zone })
		.replaceAll("\u202f", " ");
	const near = NEAR_DAYS[dayNumber(date, zone) - dayNumber(now, zone)];
	if (near) return `${near} at ${clock}`;
	const day = date.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: zone });
	return `${inSentence ? "on " : ""}${day} at ${clock}`;
}

/** Whole KB, rounded up; from 1,000 KB in MB with one decimal at most. */
export function copySize(bytes: number): string {
	const kb = Math.ceil(bytes / 1000);
	return kb < 1000 ? `${kb} KB` : `${(kb / 1000).toFixed(1).replace(/\.0$/, "")} MB`;
}

/**
 * What the state means. `title` makes it a warning. `ok` has no words: the last copy says it.
 * With `isOld` a later check failed, so nothing is said to be so now.
 */
function describe(
	status: NightlyStatus,
	now: Date,
	timeZone: string | undefined,
	{ isOld = false }: { isOld?: boolean } = {},
) {
	const at = (iso: string | null) =>
		iso ? copyTime(iso, now, timeZone, { inSentence: true }) : "";
	const run = at(status.lastRunAt);
	// The time of the next run can pass while the checks fail.
	const isPast = isOld && status.nextRunAt !== null && new Date(status.nextRunAt) <= now;
	const next = at(status.nextRunAt);
	const nextDue = `The next one ${isPast ? "was" : "is"} due ${next}.`;
	switch (status.state) {
		case "waiting":
			return { text: `No nightly copy to show yet. ${nextDue}` };
		case "running":
			return {
				text: isOld
					? "LinkDen was making a copy at the last check."
					: "LinkDen is making a copy now.",
			};
		case "off":
			return {
				text: isOld
					? "Nightly copies were off at the last check. If they still are, deploy LinkDen again to connect the storage."
					: "Nightly copies are off. Deploy LinkDen again to connect the storage.",
				link: CHECK,
			};
		case "failed":
			return {
				title: "The last nightly copy failed",
				text: `LinkDen tried ${run} and couldn't finish. The next try ${isPast ? "was due" : "is"} ${next}.`,
				link: CHECK,
			};
		case "missed":
			return {
				title: "The last nightly copy wasn't made",
				text: `It was due ${at(status.missedAt)}, and nothing shows that it started. ${nextDue}`,
				link: CHECK,
			};
		case "gone":
			return {
				title: "Couldn't find the last nightly copy",
				text: `LinkDen made it ${run}, but the file is missing or has changed. ${nextDue}`,
				link: CHECK,
			};
		case "too-large":
			return {
				title: "The database is too large for a nightly copy",
				text: `LinkDen didn't make a copy ${run}. Messages and saved copies of published versions count toward the limit. The guide shows how to make a full copy yourself and how to get back under the limit.`,
				link: BY_HAND,
			};
		case "ok":
			return null;
	}
}

const lastCopyText = (
	copy: NonNullable<NightlyStatus["lastCopy"]>,
	now: Date,
	timeZone: string | undefined,
) => `Last copy: ${copyTime(copy.at, now, timeZone)}, ${copySize(copy.bytes)}.`;

function GuideLink({
	link,
	className,
}: {
	link: { label: string; href: string };
	className?: string;
}) {
	return (
		<a
			href={link.href}
			target="_blank"
			rel="noopener"
			className={cn(
				"rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75",
				className,
			)}
		>
			{link.label}
			<span className="sr-only"> (opens in new tab)</span>
		</a>
	);
}

/**
 * Whether the API Worker's nightly copy of the database worked, and the last one
 * it made. Nothing can be changed here: a copy is restored from Cloudflare.
 */
export function NightlyCopy() {
	const timeZone = useAdminTimeZone();
	const query = useQuery(
		trpc.backup.nightlyStatus.queryOptions(undefined, {
			refetchOnWindowFocus: "always",
			// An open page shows a missed night too.
			refetchInterval: (q) => (q.state.data?.state === "running" ? MINUTE : 15 * MINUTE),
			// This card says it.
			meta: { skipErrorToast: true },
		}),
	);
	const heading = useRef<HTMLHeadingElement>(null);
	const again = useRef<HTMLButtonElement>(null);
	const [isRetrying, setIsRetrying] = useState(false);
	const [spoken, setSpoken] = useState("");

	const status = query.data;
	// The day of the last check, also one that failed: "today" moves on with each.
	const now = new Date(Math.max(query.dataUpdatedAt, query.errorUpdatedAt));
	/** The answer on screen is from an earlier check, and the newest one failed. */
	const isOld = query.isError;
	const meaning = status && describe(status, now, timeZone, { isOld });
	const lastCopy = status?.lastCopy;

	const retry = async () => {
		setSpoken("");
		setIsRetrying(true);
		// After a failure it answers with the last good data, so `data` alone proves nothing.
		const { data, isError } = await query.refetch();
		const isAnswered = data !== undefined && !isError;
		// The button goes with the failure, so the focus moves to what it was about.
		const { activeElement } = document;
		if (isAnswered && (activeElement === again.current || activeElement === document.body)) {
			heading.current?.focus();
		}
		setIsRetrying(false);
		if (!isAnswered) {
			setSpoken(NOT_CHECKED);
			return;
		}
		const answered = new Date();
		const answer = describe(data, answered, timeZone);
		setSpoken(
			[
				answer?.title && `${answer.title}.`,
				answer?.text,
				data.lastCopy && lastCopyText(data.lastCopy, answered, timeZone),
			]
				.filter(Boolean)
				.join(" "),
		);
	};

	return (
		<section aria-labelledby="nightly-copy-title" className="space-y-3 text-helper">
			<h3
				ref={heading}
				id="nightly-copy-title"
				tabIndex={-1}
				className="rounded-sm text-ui font-medium focus-ring"
			>
				Nightly copy
			</h3>
			<p role="status" className="sr-only">
				{spoken}
			</p>
			{(query.isError || (isRetrying && !status)) && (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
					<p>
						{NOT_CHECKED}
						{status &&
							` Last checked ${copyTime(new Date(query.dataUpdatedAt).toISOString(), now, timeZone, { inSentence: true })}.`}
					</p>
					<Button
						ref={again}
						variant="outline"
						size="sm"
						loading={isRetrying}
						onClick={() => void retry()}
					>
						Try again
					</Button>
					<GuideLink link={CHECK} />
				</div>
			)}
			{status ? (
				<>
					{meaning?.title ? (
						<Alert variant="warning">
							<TriangleAlert aria-hidden="true" />
							<AlertTitle>{meaning.title}</AlertTitle>
							<AlertDescription>
								<p>{meaning.text}</p>
								<p>
									{lastCopy
										? `Your last copy ${isOld ? "was still in Cloudflare at the last check" : "is still in Cloudflare"}. Its details are below.`
										: "LinkDen has no record of an earlier copy, but the backup bucket in Cloudflare may still have one."}{" "}
									To save part of your site now, choose Download backup. It leaves out your account,
									saved keys and image files.
								</p>
								{meaning.link && (
									<p>
										<GuideLink link={meaning.link} className="text-foreground" />
									</p>
								)}
							</AlertDescription>
						</Alert>
					) : (
						meaning && (
							<p>
								{meaning.text}
								{meaning.link && (
									<>
										{" "}
										<GuideLink link={meaning.link} />
									</>
								)}
							</p>
						)
					)}
					{lastCopy && (
						<div className="space-y-1">
							<p>{lastCopyText(lastCopy, now, timeZone)}</p>
							<p>
								File name:{" "}
								<span className="font-mono wrap-anywhere select-all">{lastCopy.key}</span>
							</p>
							{status.state === "ok" && (
								<p className="text-muted-foreground">
									Cloudflare deletes each copy about {NIGHTLY_COPY_DAYS} days after it's made.
								</p>
							)}
						</div>
					)}
				</>
			) : (
				!query.isError &&
				!isRetrying && (
					<LoadingRegion label="Checking the nightly copy…">
						<Skeleton className="h-4.5 w-64 max-w-full" />
					</LoadingRegion>
				)
			)}
			<p className="text-muted-foreground">
				A nightly copy has the whole database: your account, blocks, settings, messages and saved
				keys. Images aren't in it. You restore it from Cloudflare, not from this page.
			</p>
			<p>
				<GuideLink link={RESTORE} />
			</p>
		</section>
	);
}
