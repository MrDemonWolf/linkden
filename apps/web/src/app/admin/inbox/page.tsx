"use client";

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import {
	AcceptMessages,
	isSpamKeyMissing,
	useAcceptMessages,
} from "@/components/admin/connections/accept-messages";
import { BackToInbox, ConnectionDetail } from "@/components/admin/connections/connection-detail";
import { GoTo } from "@/components/admin/connections/go-to";
import {
	canSendEmail,
	contactFormState,
	EMAIL_NOT_SET_UP,
	InboxEmpty,
} from "@/components/admin/connections/inbox-empty";
import { InboxNotices, useDailyLimit } from "@/components/admin/connections/inbox-notices";
import { InboxToolbar, type ReadFilter } from "@/components/admin/connections/inbox-toolbar";
import {
	failureText,
	type InboxMessage,
	senderInSentence,
} from "@/components/admin/connections/message";
import {
	MessageList,
	ShowNewButton,
	useFocusedLeave,
} from "@/components/admin/connections/message-list";
import { neighborOf } from "@/components/admin/connections/rows";
import { DestinationHeader } from "@/components/admin/destination-header";
import { EmptyState } from "@/components/admin/empty-state";
import { LoadError } from "@/components/admin/load-error";
import { PageShell } from "@/components/admin/page-shell";
import { LoadingRegion, SkeletonRows } from "@/components/admin/skeleton-rows";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useMediaQuery } from "@/hooks/use-media-query";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";
import { INBOX_ID_LENGTH, useInboxMessages } from "./inbox-pages";
import {
	isOnePane,
	TWO_PANES_QUERY,
	useInboxAddress,
	useInboxSelection,
} from "./use-inbox-selection";

/** Focus that waits for something to be on the page gives up after this. */
const FOCUS_WAITS_MS = 10_000;

/** The way to the form, beside the switch, while the list holds messages. */
const FORM_LINKS = {
	none: { label: "Add a contact form", href: "/admin/links?add=connect" },
	hidden: { label: "Go to your blocks", href: "/admin/links" },
	live: undefined,
} as const;
const EMAIL_LINK = { label: "Email settings", href: "/admin/settings/email" } as const;

const markSentence = (count: number, isRead: boolean) =>
	`Couldn't mark the ${count === 1 ? "message" : "messages"} as ${isRead ? "read" : "unread"}. Try again.`;

/** What the message pane holds. Give it a key: another content is another one of these. */
function PaneContent({
	onFocusedLeave,
	children,
}: {
	onFocusedLeave: () => void;
	children: ReactNode;
}) {
	const content = useRef<HTMLDivElement>(null);
	useFocusedLeave(content, onFocusedLeave);
	return (
		<div ref={content} className="contents">
			{children}
		</div>
	);
}

/** The Inbox: messages from the contact form, and the switch that turns them on. */
export default function InboxPage() {
	const settingsQuery = useQuery(trpc.settings.getAll.queryOptions());
	const settings = settingsQuery.data;
	const blocksQuery = useQuery(trpc.blocks.list.queryOptions());
	const form = contactFormState(blocksQuery.data);
	const quota = useDailyLimit();
	const accept = useAcceptMessages(settings, form, quota?.reached);

	// ─── Address: the open message and the filters ──────────────────────
	const address = useInboxAddress();
	const openId = address.messageId;
	const filter: ReadFilter =
		address.filter === "read" || address.filter === "unread" ? address.filter : "all";
	const forms = (blocksQuery.data ?? []).filter((block) => block.type === "connect");
	// A form from an old link must not hide every message behind a filter that no
	// control can clear.
	const isKnownForm = forms.length > 1 && forms.some((block) => block.id === address.form);
	// Not known yet: take the address at its word, unless no form can have that id.
	const isPossibleForm = blocksQuery.isPending && (address.form?.length ?? 0) <= INBOX_ID_LENGTH;
	const formId = isKnownForm || isPossibleForm ? address.form : null;
	const isFiltered = filter !== "all" || formId !== null;

	const inbox = useInboxMessages(
		{
			...(filter !== "all" && { isRead: filter === "read" }),
			...(formId && { blockId: formId }),
		},
		openId,
	);
	const { list, rows, message } = inbox;
	const rowIds = rows.map((row) => row.id);
	const selection = useInboxSelection(rowIds);
	const { isSelecting, checkedIds } = selection;

	const [marking, setMarking] = useState<boolean | null>(null);
	const [isMarkingAll, setIsMarkingAll] = useState(false);
	const [isLoadingNew, setIsLoadingNew] = useState(false);
	const [deleting, setDeleting] = useState<InboxMessage | null>(null);
	const [dialog, setDialog] = useState<"one" | "many" | "all" | null>(null);
	/** Names the question about a selection by the messages it asked about. */
	const [bulkSubject, setBulkSubject] = useState("");
	/** The messages that question began with, less those deleted from here since. */
	const [bulkIds, setBulkIds] = useState<readonly string[]>([]);
	/** The questions whose delete runs or is done: those close by themselves. */
	const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
	const answer = (subject: string) => setAnswered((old) => new Set(old).add(subject));
	const askAgain = (subject: string) =>
		setAnswered((old) => new Set([...old].filter((other) => other !== subject)));
	/** How many messages the question names. Never 0: it keeps its words while it closes. */
	const [asked, setAsked] = useState({ count: 1, from: "" });
	const askAbout = (ids: readonly string[]) => {
		const only = ids.length === 1 ? rows.find((row) => row.id === ids[0]) : undefined;
		setAsked({ count: ids.length, from: only ? senderInSentence(only) : "" });
	};
	if (dialog === "many" && checkedIds.length > 0 && asked.count !== checkedIds.length) {
		askAbout(checkedIds);
	}
	/** What the question of Mark all as read is about, which stays while the question closes. */
	const [askedAll, setAskedAll] = useState<{ formId: string | null }>({ formId: null });
	/** Why the last try to mark all failed, else empty. */
	const markAllFailure = useRef("");
	let question: string | undefined;
	if (dialog === "one") question = deleting?.id;
	else if (dialog === "many") question = bulkSubject;
	else if (dialog === "all") question = "all";
	/** Read out, for what only shows on the screen. A new id, so the same words are said again. */
	const [said, setSaid] = useState({ id: 0, text: "" });
	const say = (text: string) => setSaid((old) => ({ id: old.id + 1, text }));
	// Read when a slow delete answers. By then its question may be closed, another one
	// may be open, or another message.
	const now = useRef({ question, openId });
	useLayoutEffect(() => {
		now.current = { question, openId };
		return () => {
			now.current = { question: undefined, openId: null };
		};
	}, [question, openId]);

	// ─── Focus ──────────────────────────────────────────────────────────
	const root = useRef<HTMLDivElement>(null);
	const header = useRef<HTMLDivElement>(null);
	const selectButton = useRef<HTMLButtonElement>(null);
	const selectAll = useRef<HTMLSpanElement>(null);

	/** Read by a waiting focus: the list without filters shows, whatever it holds. */
	const isShowingAll = useRef(false);
	useEffect(() => {
		isShowingAll.current = !isFiltered && openId === null && !list.isFetching;
	});

	/** Where focus goes as soon as it is there: a dialog or a request can still be on its way. */
	const wanted = useRef<{ find: () => HTMLElement | null | undefined; until: number } | null>(null);
	const isMovingFocus = useRef(false);
	/** A closing dialog is about to give focus back: that is not the person who moves it. */
	const isDialogReturning = useRef(false);
	const focusNext = (find: () => HTMLElement | null | undefined) => {
		wanted.current = { find, until: Date.now() + FOCUS_WAITS_MS };
	};
	useEffect(() => {
		const next = wanted.current;
		if (!next || dialog !== null) return;
		if (Date.now() > next.until) {
			wanted.current = null;
			return;
		}
		const element = next.find();
		if (!element) return;
		if (element.tabIndex < 0) element.tabIndex = -1;
		isMovingFocus.current = true;
		element.focus();
		isMovingFocus.current = false;
		if (document.activeElement === element) wanted.current = null;
	});

	/** A closing dialog gives focus back. When it has already gone where it should, it stays there. */
	const afterDialog = () => {
		const { activeElement } = document;
		isDialogReturning.current = wanted.current !== null;
		return (
			wanted.current?.find() ??
			(root.current?.contains(activeElement) ? (activeElement as HTMLElement) : null)
		);
	};

	const find = <T extends HTMLElement>(selector: string) =>
		root.current?.querySelector<T>(selector) ?? null;
	const rowControls = () => [
		...(root.current?.querySelectorAll<HTMLElement>("li [data-message]") ?? []),
	];
	const rowControl = (id: string | null) =>
		rowControls().find((control) => control.dataset.message === id);
	/** The open message, or what stands in for one that is gone or did not load. */
	const messageHeading = () =>
		find("[data-message-heading]") ??
		find('[data-pane] [data-slot="empty-title"]') ??
		find('[data-pane] [role="alert"] button');
	const emptyHeading = () => find('[data-slot="empty-title"]');
	const pressedFilter = () => find('[data-filter][aria-pressed="true"]') ?? emptyHeading();
	const focusOn = (element: HTMLElement | null | undefined) => {
		if (!element) return;
		if (element.tabIndex < 0) element.tabIndex = -1;
		element.focus();
	};
	const pageHeading = () => header.current?.querySelector<HTMLElement>("h1");
	/** That row, else the first one that stays, else the heading that says there is none. */
	const rowOrEmpty = (id: string | null, gone: ReadonlySet<string> = new Set()) =>
		rowControl(id) ??
		rowControls().find((control) => !gone.has(control.dataset.message ?? "")) ??
		emptyHeading();

	// ─── Opening and closing a message ──────────────────────────────────
	const listScroll = useRef(0);
	const shownId = useRef(openId);
	/** After a delete, the way back to the list ends here instead of on the row that is gone. */
	const returnTo = useRef<(() => HTMLElement | null | undefined) | null>(null);
	useLayoutEffect(() => {
		const before = shownId.current;
		if (before === openId) return;
		shownId.current = openId;
		// Back, or another address: the question about the message that was open goes with it.
		// One whose delete runs stays, so that a failure has a place.
		const isLeftOpen =
			dialog === "one" && before !== null && deleting?.id === before && !answered.has(before);
		if (isLeftOpen) setDialog(null);
		if (!isOnePane()) {
			if (isLeftOpen) focusNext(openId === null ? () => rowOrEmpty(before) : messageHeading);
			const pane = openId === null ? null : find('[data-pane] [data-slot="card"]');
			pane?.scrollTo?.(0, 0);
			// In a low window the page scrolls instead of the pane.
			if (pane && pane.getBoundingClientRect().top < 0) pane.scrollIntoView({ block: "start" });
			return;
		}
		if (openId !== null) {
			window.scrollTo(0, 0);
			focusNext(messageHeading);
		} else {
			window.scrollTo(0, listScroll.current);
			focusNext(returnTo.current ?? (() => rowControl(before) ?? pageHeading()));
			returnTo.current = null;
		}
	});

	// The window became narrower or wider, and what had focus is hidden now. Some
	// browsers have moved focus to the body by then, so the last place is kept here.
	const lastFocus = useRef<Element | null>(null);
	useEffect(() => {
		const onFocusIn = (event: FocusEvent) => {
			lastFocus.current = event.target as Element;
			// Inside a dialog focus moves by itself while it answers and closes.
			if (lastFocus.current.closest('[role="alertdialog"]')) return;
			// The person went somewhere else: what still waits must not take them away from it.
			if (!isMovingFocus.current && !isDialogReturning.current) wanted.current = null;
			isDialogReturning.current = false;
		};
		const onAct = () => {
			isDialogReturning.current = false;
		};
		const onFocusOut = (event: FocusEvent) => {
			const element = event.target as Element;
			if (element.checkVisibility?.() !== false) lastFocus.current = null;
		};
		document.addEventListener("focusin", onFocusIn);
		document.addEventListener("focusout", onFocusOut);
		document.addEventListener("keydown", onAct, true);
		document.addEventListener("pointerdown", onAct, true);
		return () => {
			document.removeEventListener("focusin", onFocusIn);
			document.removeEventListener("focusout", onFocusOut);
			document.removeEventListener("keydown", onAct, true);
			document.removeEventListener("pointerdown", onAct, true);
		};
	}, []);
	const isWide = useMediaQuery(TWO_PANES_QUERY, true);
	const wasWide = useRef(isWide);
	useLayoutEffect(() => {
		if (wasWide.current === isWide) return;
		wasWide.current = isWide;
		if (openId === null) return;
		const hidden = isWide ? "[data-back]" : "[data-list-side]";
		if (lastFocus.current?.closest(hidden)) focusNext(messageHeading);
	});

	const openMessage = (id: string) => {
		if (openId === null) listScroll.current = window.scrollY;
		const pressed = rows.find((row) => row.id === id);
		// Opened by a delete, it is still unread: this press is the first time it is asked for.
		if (id === openId && opensUnread.current === id && pressed && !pressed.isRead) {
			void mark([pressed], true);
		}
		opensUnread.current = null;
		address.open(id);
		// With two panes focus stays on the row, so nothing else says that it opened.
		if (pressed && !isOnePane()) say(`Message from ${senderInSentence(pressed)} opened.`);
	};

	const mark = async (messages: readonly InboxMessage[], isRead: boolean) => {
		const { error } = await inbox.mark(messages, isRead);
		if (error) notify.error(failureText(error, markSentence(messages.length, isRead)));
	};

	// Opening marks as read once, from the list, a link or Back. "Mark as unread"
	// then holds until the message is opened again.
	const readOnce = useRef<string | null>(null);
	/** The message that a delete opened, until someone presses its row or marks it. */
	const opensUnread = useRef<string | null>(null);
	useLayoutEffect(() => {
		if (openId === null) readOnce.current = null;
		if (openId === null || !message || readOnce.current === openId) return;
		readOnce.current = openId;
		if (!message.isRead) void mark([message], true);
	});

	const stopSelecting = () => {
		selection.stop();
		focusNext(() => selectButton.current ?? emptyHeading());
	};

	const changeFilters = (changes: { filter?: string | null; form?: string | null }) => {
		selection.stop();
		listScroll.current = 0;
		address.setFilters(changes);
	};

	// ─── Actions ────────────────────────────────────────────────────────
	const allMarked = formId
		? "All messages from this form marked as read"
		: "All messages marked as read";
	const markAllFailureText = (error: unknown) =>
		failureText(error, "Couldn't mark all messages as read. Try again.");
	const markAllRead = async () => {
		if (dialog !== "all" || askedAll.formId !== formId) return;
		markAllFailure.current = "";
		setIsMarkingAll(true);
		try {
			await inbox.markAllRead();
			notify.success(allMarked);
			if (now.current.question === "all") focusNext(pressedFilter);
		} catch (error) {
			markAllFailure.current = markAllFailureText(error);
			throw error;
		} finally {
			setIsMarkingAll(false);
		}
	};
	// Back or Forward chose another form, which the question did not ask about. Or nothing
	// is left to mark: it was read somewhere else, or only the answer was lost.
	useEffect(() => {
		if (dialog !== "all" || isMarkingAll) return;
		const isOtherForm = askedAll.formId !== formId;
		if (!isOtherForm && inbox.unreadHere !== 0) return;
		if (markAllFailure.current) {
			if (isOtherForm) notify.error(markAllFailure.current);
			else notify.success(allMarked);
		}
		markAllFailure.current = "";
		focusNext(pressedFilter);
		setDialog(null);
	});

	const markSelected = async (isRead: boolean) => {
		const messages = rows.filter((row) => selection.isChecked(row.id));
		const session = selection.session();
		if (messages.some((row) => row.id === opensUnread.current)) opensUnread.current = null;
		setMarking(isRead);
		const { done, error } = await inbox.mark(messages, isRead);
		if (error) {
			const sentence =
				done.length > 0
					? "Couldn't mark all of them. Try again."
					: markSentence(messages.length, isRead);
			notify.error(failureText(error, sentence));
		} else {
			const count = messages.length;
			notify.success(
				`${count} ${count === 1 ? "message" : "messages"} marked as ${isRead ? "read" : "unread"}`,
			);
		}
		selection.drop(done, session);
		setMarking(null);
	};

	/** The message, or its "Try again", left while focus was in it, and nothing else asked for focus. */
	const afterPane = () => {
		if (wanted.current) return;
		const id = openId;
		focusNext(() => messageHeading() ?? rowControl(id));
	};

	/** The open message was deleted somewhere else, and the pane says so. */
	const isOpenGone = openId !== null && message === null;
	useEffect(() => {
		if (dialog !== "one" || !isOpenGone || deleting?.id !== openId || answered.has(openId)) return;
		focusNext(messageHeading);
		setDialog(null);
	});

	const deleteOpen = async () => {
		// A question that is closing sends nothing.
		if (dialog !== "one" || !deleting || (isOpenGone && deleting.id === openId)) return;
		const gone = new Set([deleting.id]);
		const isListed = rowIds.includes(deleting.id);
		const nextId = neighborOf(rowIds, deleting.id, gone);
		const isAsking = () => now.current.question === deleting.id;
		answer(deleting.id);
		const { error } = await inbox.remove([deleting]);
		if (error) askAgain(deleting.id);
		if (!isAsking()) void inbox.refresh();
		if (error) throw error;
		notify.success("Message deleted");
		// Its question is closed. Another message, or a question about one, may be open.
		if (!isAsking()) return;
		const goTo = () => rowOrEmpty(nextId, gone);
		focusNext(goTo);
		if (now.current.openId !== deleting.id) return;
		if (isListed && nextId && !isOnePane() && !isSelecting) {
			// Nobody asked to read it: it stays unread.
			readOnce.current = nextId;
			opensUnread.current = nextId;
			address.open(nextId);
		} else {
			if (isOnePane()) returnTo.current = goTo;
			address.close();
		}
	};

	// All of the selection left the list, which happens after a change somewhere else:
	// there is nothing left to ask about.
	useEffect(() => {
		if (dialog !== "many" || checkedIds.length > 0 || answered.has(bulkSubject)) return;
		notify.info(
			bulkIds.length === 1
				? "The message you selected isn't in the list anymore, so there's nothing to delete."
				: "The messages you selected aren't in the list anymore, so there's nothing to delete.",
		);
		if (rows.length === 0 && !list.hasNextPage) selection.stop();
		focusNext(() => (rowControls().length > 0 ? selectAll.current : emptyHeading()));
		setDialog(null);
	});

	const deleteSelected = async () => {
		const messages = rows.filter((row) => selection.isChecked(row.id));
		if (messages.length === 0) return;
		answer(bulkSubject);
		const last = messages.at(-1);
		const gone = new Set(messages.map((row) => row.id));
		const nextId = last ? neighborOf(rowIds, last.id, gone) : null;
		const session = selection.session();
		const isAsking = () => now.current.question === bulkSubject;
		const { done, error } = await inbox.remove(messages);
		selection.drop(done, session);
		setBulkIds((ids) => ids.filter((id) => !done.includes(id)));
		const { openId: open } = now.current;
		if (!isAsking()) void inbox.refresh();
		else if (open !== null && done.includes(open)) address.close();
		if (error) {
			askAgain(bulkSubject);
			const sentence =
				done.length > 0
					? "Couldn't delete all of them. The ones left are still in the list."
					: `Couldn't delete the ${messages.length === 1 ? "message" : "messages"}. Try again.`;
			throw new Error(failureText(error, sentence));
		}
		notify.success(done.length === 1 ? "Message deleted" : `${done.length} messages deleted`);
		if (!isAsking()) return;
		// Nothing left to select.
		if (nextId === null && !list.hasNextPage) selection.stop();
		focusNext(() => rowOrEmpty(nextId, gone));
	};

	const left = answered.has(bulkSubject) ? 0 : bulkIds.length - asked.count;
	let leftText = "";
	if (left === 1) leftText = "1 message you selected isn't in the list anymore.";
	else if (left > 1) leftText = `${left} messages you selected aren't in the list anymore.`;

	const showNew = async () => {
		setIsLoadingNew(true);
		const isLoaded = await inbox.refresh();
		setIsLoadingNew(false);
		if (!isLoaded) return;
		find("[data-inbox-scroll]")?.scrollTo?.(0, 0);
		focusNext(() => rowControls()[0]);
	};

	// ─── What shows ─────────────────────────────────────────────────────
	const hasRows = rows.length > 0;
	// A retry puts the query back to "pending", but the error stays while it runs.
	const listFailed = !list.data
		? list.errorUpdateCount > 0
		: inbox.isDrained && list.isRefetchError;
	// A refresh that failed keeps what was known: the data counts, not the last request.
	const isEmpty = list.data !== undefined && !hasRows && !inbox.isDrained;
	// Why it is empty depends on these two. Wait for them instead of guessing.
	const isEmptyKnown =
		isEmpty && (isFiltered || !(settingsQuery.isPending || blocksQuery.isPending));
	const isLoading = !listFailed && !hasRows && !isEmptyKnown;
	// A filter press loads the list too, but only the first load stands for the whole page.
	const [hasLoaded, setHasLoaded] = useState(false);
	if (!isLoading && !hasLoaded) setHasLoaded(true);
	const hasToolbar = isFiltered || hasRows || (isLoading && !isEmpty);
	const hasPane = openId !== null || !(isEmptyKnown || listFailed);
	const pages = list.data?.pages ?? [];
	const isOpen = openId !== null;
	const many = checkedIds.length;
	// New messages are unread. A tab that gets focus again loads the list by itself.
	const showsNew = isLoadingNew || (inbox.hasNew && filter !== "read" && !list.isRefetching);
	const isEmailOnly =
		accept.isAccepting &&
		form !== "none" &&
		form !== "hidden" &&
		settings?.contact_delivery === "email";
	const onShowNewGone = () => focusNext(() => rowControls()[0]);

	return (
		<PageShell>
			<div ref={header} data-list-side="" className={cn(isOpen && "max-lg:hidden")}>
				<DestinationHeader
					actions={
						<AcceptMessages
							isAccepting={accept.isAccepting}
							// Without messages the empty state says this. Without a spam protection key nothing arrives.
							hint={
								hasRows && isEmailOnly && !isSpamKeyMissing(settings)
									? `${accept.hint} ${canSendEmail(settings) ? "New messages go to your email." : EMAIL_NOT_SET_UP}`
									: accept.hint
							}
							link={
								hasRows && accept.isAccepting
									? isEmailOnly
										? EMAIL_LINK
										: FORM_LINKS[form ?? "live"]
									: undefined
							}
							onChange={(isOn) => void accept.change(isOn)}
							isLoaded={settings !== undefined}
							hasFailed={settingsQuery.isError && !settings}
							onRetry={() => void settingsQuery.refetch()}
						/>
					}
				/>
			</div>
			{/* One pane at a time: the message takes the header's place, not its heading. */}
			{isOpen && <h1 className="sr-only lg:hidden">Inbox</h1>}

			<div data-list-side="" className={cn("space-y-4 empty:hidden", isOpen && "max-lg:hidden")}>
				<InboxNotices
					settings={settings}
					isAccepting={accept.isAccepting}
					form={form}
					quota={quota}
				/>
			</div>

			{/* biome-ignore lint/a11y/noStaticElementInteractions: Escape is a shortcut for the Done button */}
			<div
				ref={root}
				className="@container space-y-3 [--inbox-pane:max(24rem,calc(100dvh-19rem))]"
				onKeyDown={(event) => {
					// Not from a dialog: its events come through here as well.
					if (event.key !== "Escape" || !isSelecting || event.defaultPrevented) return;
					if (event.currentTarget.contains(event.target as Node)) stopSelecting();
				}}
			>
				<p role="status" className="sr-only">
					<span key={said.id}>{said.text}</span>
				</p>
				{hasToolbar && (
					<div
						data-list-side=""
						className={cn(
							isOpen && "max-lg:hidden",
							isSelecting &&
								"max-lg:z-20 max-lg:-mx-4 max-lg:-mt-2 max-lg:mb-1 max-lg:bg-background max-lg:px-4 max-lg:py-2 sm:max-lg:-mx-6 sm:max-lg:px-6 @min-[17rem]:max-lg:sticky max-lg:top-(--shell-header-height,65px) max-lg:short:top-0",
						)}
					>
						<InboxToolbar
							filter={filter}
							onFilter={(next) => changeFilters({ filter: next === "all" ? null : next })}
							unread={inbox.unreadHere}
							forms={forms}
							formId={formId}
							onForm={(next) => changeFilters({ form: next })}
							hasRows={hasRows}
							isEmpty={isEmpty || listFailed}
							canMarkAll={(inbox.unreadHere ?? 0) > 0 || isMarkingAll}
							isMarkingAll={isMarkingAll}
							onMarkAll={() => {
								markAllFailure.current = "";
								setAskedAll({ formId });
								setDialog("all");
							}}
							// The filter that is pressed now: it can change while the request runs.
							onMarkAllGone={() => focusNext(pressedFilter)}
							isSelecting={isSelecting}
							onStart={() => {
								selection.start();
								focusNext(() => selectAll.current);
							}}
							onStop={stopSelecting}
							selectRef={selectButton}
							selectAllRef={selectAll}
							selected={many}
							shown={rows.length}
							isAll={selection.isAll}
							isSome={selection.isSome}
							onToggleAll={selection.toggleAll}
							marking={marking}
							onMark={(isRead) => void markSelected(isRead)}
							onDelete={() => {
								setBulkSubject(`selected:${checkedIds.join()}`);
								setBulkIds(checkedIds);
								askAbout(checkedIds);
								setDialog("many");
							}}
						/>
					</div>
				)}

				<div
					className={cn(
						hasPane &&
							"lg:grid lg:grid-cols-[22.5rem_minmax(0,1fr)] lg:items-start lg:gap-4 xl:grid-cols-[25rem_minmax(0,1fr)]",
					)}
				>
					<section
						aria-label="Message list"
						data-list-side=""
						className={cn("min-w-0", isOpen && "max-lg:hidden")}
					>
						<p role="status" className="sr-only">
							{inbox.hasNew && filter !== "read" ? "New messages arrived." : ""}
						</p>
						{showsNew && isEmptyKnown && (
							<ShowNewButton
								isLoading={isLoadingNew}
								onPress={() => void showNew()}
								onFocusedLeave={onShowNewGone}
							/>
						)}
						{listFailed ? (
							<Card>
								<LoadError
									title="Couldn't load your messages"
									onRetry={() => void inbox.refresh()}
									isRetrying={list.isFetching}
								/>
							</Card>
						) : isLoading ? (
							<LoadingRegion page={!hasLoaded} label="Loading messages…">
								<SkeletonRows variant="panel" rows={6} />
							</LoadingRegion>
						) : isEmptyKnown ? (
							<InboxEmpty
								filter={filter}
								isFormFiltered={formId !== null}
								settings={settings}
								isAccepting={accept.isAccepting}
								form={form}
								isBesideMessage={isOpen}
								onShowAll={() => {
									changeFilters({ filter: null, form: null });
									focusNext(() =>
										isShowingAll.current ? (find('[data-filter="all"]') ?? emptyHeading()) : null,
									);
								}}
								onTurnOn={() => {
									focusNext(emptyHeading);
									void accept.change(true);
								}}
							/>
						) : (
							<MessageList
								rows={rows}
								openId={openId}
								onOpen={openMessage}
								onGoToMessage={() => focusOn(messageHeading())}
								onGoToActions={() => focusOn(find("[data-select-actions] button"))}
								isSelecting={isSelecting}
								isChecked={selection.isChecked}
								onCheck={selection.toggle}
								onFocusedRowGone={(nextId) => {
									if (!wanted.current) focusNext(() => rowOrEmpty(nextId));
								}}
								showNew={showsNew}
								isLoadingNew={isLoadingNew}
								onShowNew={() => void showNew()}
								onShowNewGone={onShowNewGone}
								hasPages={pages.length > 1 || list.hasNextPage}
								hasOlder={list.hasNextPage}
								isLoadingOlder={inbox.isLoadingOlder || isLoadingNew || isMarkingAll}
								olderFailed={list.isFetchNextPageError}
								total={inbox.total}
								onLoadOlder={inbox.loadOlder}
								onLastPage={() => {
									// Called as the button leaves, with the rows from before the last page.
									const oldLast = rowIds.at(-1);
									focusNext(() => {
										const controls = rowControls();
										const at = controls.findIndex((control) => control.dataset.message === oldLast);
										return controls[at + 1] ?? controls[at];
									});
								}}
							/>
						)}
					</section>

					{hasPane && (
						<section
							aria-label="Message"
							data-pane=""
							className={cn("relative flex min-w-0 flex-col gap-3", !isOpen && "max-lg:hidden")}
						>
							{isOpen && (
								<GoTo
									onPress={() => focusOn(rowOrEmpty(openId))}
									className="focus:start-2 focus:top-2"
								>
									Go to the list
								</GoTo>
							)}
							{isOpen && (
								<div data-back="" className="contents">
									<BackToInbox onBack={address.close} />
								</div>
							)}
							{message === null && isOpen ? (
								<EmptyState
									kind="filtered"
									title="This message isn't here anymore"
									action={{
										label: "Show all messages",
										onClick: () => {
											changeFilters({ filter: null, form: null });
											focusNext(() => (isShowingAll.current ? rowOrEmpty(null) : null));
										},
									}}
								/>
							) : (
								<Card className="gap-0 overscroll-contain py-0 max-lg:overflow-clip sm:gap-0 sm:py-0 lg:max-h-(--inbox-pane) lg:overflow-y-auto lg:short:max-h-none">
									{!isOpen ? (
										<EmptyState
											kind="pane"
											title={
												isSelecting
													? "Select messages to mark or delete."
													: "Open a message to read it."
											}
										/>
									) : message ? (
										<PaneContent key={message.id} onFocusedLeave={afterPane}>
											<ConnectionDetail
												connection={message}
												onMarkRead={() => {
													say("Marked as read.");
													opensUnread.current = null;
													void mark([message], true);
												}}
												onMarkUnread={() => {
													say("Marked as unread.");
													opensUnread.current = null;
													void mark([message], false);
												}}
												onDelete={() => {
													setDeleting(message);
													setDialog("one");
												}}
											/>
										</PaneContent>
									) : inbox.linked.errorUpdateCount > 0 ? (
										<PaneContent key="error" onFocusedLeave={afterPane}>
											<LoadError
												title="Couldn't load this message"
												onRetry={() => void inbox.linked.refetch()}
												isRetrying={inbox.linked.isFetching}
											/>
										</PaneContent>
									) : (
										<LoadingRegion label="Loading the message…">
											<div className="flex gap-3 p-4 sm:p-6">
												<Skeleton className="size-10 shrink-0 rounded-full" />
												<div className="min-w-0 flex-1 space-y-2">
													<Skeleton className="h-5 w-2/5" />
													<Skeleton className="h-4 w-3/5" />
													<Skeleton className="mt-6 h-4 w-full" />
													<Skeleton className="h-4 w-4/5" />
												</div>
											</div>
										</LoadingRegion>
									)}
								</Card>
							)}
						</section>
					)}
				</div>
			</div>

			<ConfirmDialog
				open={dialog === "one"}
				onOpenChange={(open) => !open && setDialog(null)}
				title="Delete this message?"
				subject={deleting?.id}
				description={
					deleting ? `It's from ${senderInSentence(deleting)}. You can't get it back.` : ""
				}
				confirmLabel="Delete message"
				pendingLabel="Deleting…"
				variant="destructive"
				onConfirm={deleteOpen}
				errorMessage={(error) => failureText(error, "Couldn't delete the message. Try again.")}
				finalFocus={afterDialog}
			/>
			<ConfirmDialog
				open={dialog === "many"}
				onOpenChange={(open) => !open && setDialog(null)}
				title={asked.count === 1 ? "Delete this message?" : `Delete ${asked.count} messages?`}
				subject={bulkSubject}
				description={`${asked.count === 1 ? `It's from ${asked.from}. You can't get it back.` : "You can't get them back."} ${leftText}`.trim()}
				progress={leftText}
				confirmLabel={asked.count === 1 ? "Delete message" : "Delete messages"}
				pendingLabel="Deleting…"
				variant="destructive"
				onConfirm={deleteSelected}
				errorMessage={(error) => (error as Error).message}
				finalFocus={afterDialog}
			/>
			<ConfirmDialog
				open={dialog === "all"}
				onOpenChange={(open) => !open && setDialog(null)}
				title={
					askedAll.formId
						? "Mark all messages from this form as read?"
						: "Mark all messages as read?"
				}
				subject="all"
				description="This also marks messages that aren't in the list yet. You can't undo this."
				confirmLabel="Mark all as read"
				pendingLabel="Marking…"
				onConfirm={markAllRead}
				errorMessage={markAllFailureText}
				// After a failure the button that asked is gone or a new one.
				finalFocus={() => afterDialog() ?? find("[data-mark-all]") ?? pressedFilter()}
			/>
		</PageShell>
	);
}
