"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArrowUpRight,
	ChevronDown,
	CircleAlert,
	CircleCheck,
	CircleDashed,
	CircleSlash,
	CircleX,
	LoaderCircle,
	type LucideIcon,
	PencilLine,
	RefreshCw,
	Upload,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { formatInTimeZone, useAdminTimeZone } from "@/components/admin/analytics/admin-time-zone";
import { mutationErrorMessage } from "@/components/admin/settings/mutation-error";
import { Button, buttonVariants } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverDescription,
	PopoverTitle,
	PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAnyUnsaved } from "@/hooks/use-unsaved-changes";
import { notify } from "@/lib/notify";
import {
	duplicatePublishMessage,
	PUBLICATION_LABELS,
	PUBLICATION_POLL_WINDOW_MS,
	PUBLISHING_GUIDE_URL,
	type PublicationState,
	type PublicationStatus,
	pendingPublication,
	publicationPollInterval,
	publicationView,
	RECOVERY_GUIDE_URL,
} from "@/lib/publication-state";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";

const LONG_WAIT_MS = 20_000;
const LONG_WAIT = "This is taking longer than usual. It may still finish.";

const LOOKS: Record<PublicationState, { icon: LucideIcon; tone: string }> = {
	unsaved: { icon: PencilLine, tone: "text-warning" },
	checking: { icon: LoaderCircle, tone: "text-muted-foreground" },
	unknown: { icon: CircleAlert, tone: "text-warning" },
	off: { icon: CircleSlash, tone: "text-muted-foreground" },
	ready: { icon: CircleDashed, tone: "text-foreground" },
	blocked: { icon: CircleAlert, tone: "text-warning" },
	publishing: { icon: LoaderCircle, tone: "text-foreground" },
	published: { icon: CircleCheck, tone: "text-success" },
	failed: { icon: CircleX, tone: "text-destructive" },
	draft: { icon: CircleDashed, tone: "text-foreground" },
};

function StateIcon({
	state,
	still = false,
	className,
}: {
	state: PublicationState;
	/** Nothing is being checked any more, so nothing turns. */
	still?: boolean;
	className?: string;
}) {
	const Icon = LOOKS[state].icon;
	return (
		<Icon
			className={cn(
				"size-4 shrink-0",
				Icon === LoaderCircle && !still && "motion-safe:animate-spin",
				className,
			)}
			aria-hidden="true"
		/>
	);
}

/**
 * What a header narrower than 30rem has room for: one word when there is something to
 * publish, else the icon with a tooltip. The limit is in rem, so with larger text a
 * wider window counts as narrow too. The button is in px, so only words grow.
 */
const NARROW = {
	ready: { button: "", icon: "@max-[30rem]:hidden" },
	other: {
		button:
			"@max-[30rem]:size-[44px]! @max-[30rem]:min-h-[44px]! @max-[30rem]:min-w-[44px]! @max-[30rem]:px-0!",
		icon: "@max-[30rem]:size-[20px]",
	},
};

/** A date and time in the admin's timezone setting, naming the zone it used. */
function AdminDateTime({ value }: { value: string }) {
	const timeZone = useAdminTimeZone();
	return (
		<time dateTime={value}>
			{formatInTimeZone(value, timeZone, {
				year: "numeric",
				month: "short",
				day: "numeric",
				hour: "numeric",
				minute: "2-digit",
				timeZoneName: "short",
			})}
		</time>
	);
}

/** True once `waiting` has lasted `ms`. A new `since` starts the clock again. */
function useLongWait(waiting: boolean, ms: number, since?: number) {
	const [isLong, setIsLong] = useState(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `since` is there to start again
	useEffect(() => {
		if (!waiting) return;
		const timer = setTimeout(() => setIsLong(true), ms);
		return () => {
			clearTimeout(timer);
			setIsLong(false);
		};
	}, [waiting, ms, since]);
	return isLong;
}

/**
 * The publishing status in the header. Where a save is live at once there is
 * nothing to publish, so it only says when something is unsaved. Reading the
 * status never starts a publish.
 */
export function StatePill({ className }: { className?: string }) {
	const unsaved = useAnyUnsaved();
	const qc = useQueryClient();
	const [pollingSince, setPollingSince] = useState(() => Date.now());
	const [open, setOpen] = useState(false);
	const requesting = useRef(false);
	const statusOptions = trpc.publication.status.queryOptions();
	const status = useQuery({
		...statusOptions,
		meta: { skipErrorToast: true },
		retry: false,
		staleTime: 30_000,
		refetchOnWindowFocus: false,
		refetchOnReconnect: false,
		refetchInterval: (query) =>
			query.state.status === "error"
				? false
				: publicationPollInterval(query.state.data, pollingSince, Date.now()),
	});
	const readAgain = () => qc.invalidateQueries({ queryKey: statusOptions.queryKey });
	const request = useMutation({
		...trpc.publication.request.mutationOptions(),
		onSettled: () => {
			requesting.current = false;
		},
		onSuccess: async (result) => {
			setPollingSince(Date.now());
			if (!result.deduplicated) notify.success("Publishing started");
			await readAgain();
			if (result.deduplicated)
				notify.info(duplicatePublishMessage(qc.getQueryState(statusOptions.queryKey)));
		},
		onError: async (error) => {
			notify.error(
				mutationErrorMessage(error, "Couldn't start publishing. Check the status, then try again."),
			);
			await readAgain();
		},
	});
	const isLongWait = useLongWait(request.isPending, LONG_WAIT_MS);
	const data = status.data;
	const { refetch } = status;
	// Until there is a first answer, a new check makes the query "pending" again. The last one still failed.
	const didFail = status.isError || (!data && status.errorUpdateCount > 0);
	const now = Math.max(pollingSince, status.dataUpdatedAt);
	const pending = pendingPublication(data, now);
	// Each version gets its own two minutes, from the first answer that names it.
	const [watched, setWatched] = useState<string | null>(null);
	if (pending !== watched) {
		setWatched(pending);
		if (pending) setPollingSince(now);
	}
	const hasStopped = useLongWait(!!pending, PUBLICATION_POLL_WINDOW_MS, pollingSince);
	const view = publicationView(data, {
		unsaved,
		isError: didFail,
		isFetching: status.isFetching,
		requesting: request.isPending,
		dataUpdatedAt: status.dataUpdatedAt,
		now,
		stoppedChecking: hasStopped,
	});
	const { state, label } = view;
	const reasonId = useId();
	const checkStatus = useCallback(() => {
		setPollingSince(Date.now());
		void refetch();
	}, [refetch]);
	// Checks stand still in a hidden tab, so look once on the way back.
	useEffect(() => {
		if (!pending) return;
		const onReturn = () => {
			if (document.visibilityState !== "hidden") checkStatus();
		};
		document.addEventListener("visibilitychange", onReturn);
		window.addEventListener("online", onReturn);
		return () => {
			document.removeEventListener("visibilitychange", onReturn);
			window.removeEventListener("online", onReturn);
		};
	}, [pending, checkStatus]);
	const publish = () => {
		if (view.disabled || requesting.current || !data?.sourceDigest || !data.approvalDigest) return;
		requesting.current = true;
		request.mutate({
			expectedSourceDigest: data.sourceDigest,
			expectedApprovalDigest: data.approvalDigest,
		});
	};

	const isDirect = data?.mode === "direct";
	// Before the first answer nobody knows whether there is anything to publish.
	const isKnown = !!data || didFail;
	const isReady = state === "ready";
	const narrow = NARROW[isReady ? "ready" : "other"];
	const name = isReady ? `Publish: ${label}` : `Publishing: ${label}`;
	const word = useRef<HTMLSpanElement>(null);
	const [showsHint, setShowsHint] = useState(false);

	return (
		<>
			{/* Always here, so each change is read out. The save bar says "Unsaved changes". */}
			<span role="status" className="sr-only">
				{/* New after each failed check, so the same words are read out again. */}
				<span key={status.errorUpdateCount}>
					{isLongWait ? LONG_WAIT : isKnown && !isDirect && !unsaved ? `Publishing: ${label}` : ""}
				</span>
			</span>
			{unsaved && (isDirect || !isKnown) && (
				<span
					className={cn(
						"hidden items-center gap-2 text-helper font-medium whitespace-nowrap text-warning md:inline-flex",
						className,
					)}
				>
					<StateIcon state="unsaved" />
					{PUBLICATION_LABELS.unsaved}
				</span>
			)}
			{isKnown && !isDirect && (
				<Popover open={open} onOpenChange={setOpen}>
					<Tooltip
						open={showsHint && !isReady}
						// Only while the word itself is hidden.
						onOpenChange={(next) => setShowsHint(next && word.current?.offsetWidth === 0)}
					>
						<TooltipTrigger
							render={
								<PopoverTrigger
									aria-label={name}
									render={
										<Button
											variant="outline"
											size="sm"
											className={cn(
												"rounded-full font-semibold max-md:h-auto! max-md:min-h-[44px]! max-md:min-w-[44px]! max-md:px-[12px]",
												narrow.button,
												LOOKS[state].tone,
												className,
											)}
										/>
									}
								/>
							}
						>
							<StateIcon state={state} still={hasStopped} className={narrow.icon} />
							{isReady && <span className="@min-[30rem]:hidden">Publish</span>}
							<span ref={word} className="@max-[30rem]:hidden">
								{label}
							</span>
							<ChevronDown
								className="hidden size-3.5 text-muted-foreground md:@min-[30rem]:block"
								aria-hidden="true"
							/>
						</TooltipTrigger>
						<TooltipContent side="bottom">{name}</TooltipContent>
					</Tooltip>
					<PopoverContent align="end" sideOffset={8} className="w-80 gap-3 p-4">
						<div className="flex flex-col gap-1">
							<PopoverTitle className={cn("flex items-center gap-2", LOOKS[state].tone)}>
								<StateIcon state={state} still={hasStopped} />
								{label}
							</PopoverTitle>
							<PopoverDescription id={reasonId}>
								<WithGuideLink text={view.description} />
							</PopoverDescription>
						</div>
						{data && (
							<Details
								data={data}
								canPublish={!view.disabled && state !== "failed"}
								isCurrent={!didFail}
							/>
						)}
						<Link
							href="/admin/links?filter=drafts"
							onClick={() => setOpen(false)}
							className={cn(
								buttonVariants({ variant: "link", size: "sm" }),
								"-ms-px self-start px-0",
							)}
						>
							See drafts
						</Link>
						{isLongWait && <p className="text-helper text-muted-foreground">{LONG_WAIT}</p>}
						<div className="flex flex-wrap justify-end gap-2 *:grow sm:*:grow-0">
							<Button
								variant="outline"
								size="sm"
								onClick={checkStatus}
								loading={status.isFetching}
								loadingText="Checking…"
							>
								<RefreshCw aria-hidden="true" />
								Check status
							</Button>
							<Button
								size="sm"
								disabled={view.disabled}
								focusableWhenDisabled
								aria-describedby={view.disabled ? reasonId : undefined}
								onClick={publish}
								loading={request.isPending}
								loadingText="Publishing…"
							>
								<Upload aria-hidden="true" />
								Publish
							</Button>
						</div>
					</PopoverContent>
				</Popover>
			)}
		</>
	);
}

const GUIDES = {
	"Cloudflare guide": RECOVERY_GUIDE_URL,
	"hosting guide": PUBLISHING_GUIDE_URL,
} as const;

/** Turns the name of a guide in the text into a link to it. */
function WithGuideLink({ text }: { text: string }) {
	const guide = (Object.keys(GUIDES) as (keyof typeof GUIDES)[]).find((name) =>
		text.includes(name),
	);
	if (!guide) return text;
	const [before, after] = text.split(guide);
	return (
		<>
			{before}
			<a
				href={GUIDES[guide]}
				target="_blank"
				rel="noopener noreferrer"
				className="rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75"
			>
				{guide}
				<span className="sr-only"> (opens in new tab)</span>
			</a>
			{after}
		</>
	);
}

/**
 * The last version, and what a publish does with scheduled blocks. The description
 * above gives the one instruction, so these lines state facts.
 */
function Details({
	data,
	canPublish,
	isCurrent,
}: {
	data: PublicationStatus;
	canPublish: boolean;
	/** False after a failed check: an older answer can't say what is live or due now. */
	isCurrent: boolean;
}) {
	const { scheduler, lastGood, nextVisibilityBoundary: next } = data;
	const isLive = data.liveVerified && isCurrent;
	const isScheduled = scheduler.configured && scheduler.approvalAvailable;
	const didFail = scheduler.configured && !!scheduler.failureCode;
	let trouble = "";
	if (didFail && scheduler.overdue)
		trouble = "The last scheduled publish didn't work, and a scheduled block is overdue.";
	else if (didFail) trouble = "The last scheduled publish didn't work.";
	else if (scheduler.overdue) trouble = "A scheduled block is overdue.";
	return (
		<>
			{lastGood && (
				<div className="flex flex-col items-start gap-0.5 text-helper">
					<p className="text-muted-foreground">
						{isLive
							? "Live version"
							: "Last published version. LinkDen can't confirm it is still live."}
					</p>
					<code className="block max-w-full truncate font-mono text-caption">
						{lastGood.revision}
					</code>
					{isLive && (
						<a
							href={`${lastGood.publicOrigin}/`}
							target="_blank"
							rel="noopener noreferrer"
							className={cn(buttonVariants({ variant: "link", size: "sm" }), "-ms-px px-0")}
						>
							View page
							<ArrowUpRight aria-hidden="true" />
							<span className="sr-only"> (opens in new tab)</span>
						</a>
					)}
				</div>
			)}
			{isCurrent && (
				<>
					{data.available && (
						<div className="flex flex-col gap-2 text-helper text-muted-foreground">
							<p>Scheduled blocks are included. Anything you save later needs another publish.</p>
							{scheduler.configured && (
								<p>
									LinkDen checks schedules every {scheduler.cadenceMinutes} minutes, then publishes.
									A scheduled change can show later than the time you set.
								</p>
							)}
							{next && !scheduler.configured && !scheduler.overdue && (
								<p>Scheduled blocks won't change on their own. Publish again when one is due.</p>
							)}
						</div>
					)}
					{next && (
						<p className="text-helper text-muted-foreground">
							{isScheduled ? "Next scheduled change: " : "Next one due: "}
							<AdminDateTime value={next} />
						</p>
					)}
					{trouble && (
						<p className="text-helper text-warning">
							{trouble}
							{canPublish && " Publish now to update your page."}
						</p>
					)}
				</>
			)}
		</>
	);
}
