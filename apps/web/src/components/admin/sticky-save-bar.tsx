"use client";

import { CircleAlert } from "lucide-react";
import {
	type RefObject,
	useEffect,
	useEffectEvent,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { ScrollingText } from "@/components/admin/field-feedback";
import { type SaveFailure, useSignedOut } from "@/components/admin/settings/mutation-error";
import { Button, buttonVariants, FOCUS_ON_RELEASE } from "@/components/ui/button";
import { headerHeight } from "@/hooks/use-keyboard-inset";
import { cn } from "@/lib/utils";

/** Sonner's desktop toast width plus its offset from the right edge. */
const TOAST_COLUMN = 356 + 24;
/** The least space above the bar that a toast fits in. */
const TOAST_ROOM = 150;
const SLOW_MS = 8_000;
/** The bar floats only while this much of the form (in rem) stays in view beside it. */
const FORM_ROOM = 5;
/** The same in a sheet, where a text area has to fit too. */
const SHEET_ROOM = 10;

const CHANGED_ELSEWHERE =
	"Also changed in another tab or on another device. Saving keeps what you see here.";
const STILL_SAVING = "Still saving. You can keep editing.";

/**
 * Toasts sit above the bar (index.css) wherever it currently is, so a failed
 * save never covers its own Save button. A bar that ends left of the toasts, as
 * beside a page preview, leaves them in their usual corner: 16px here plus the
 * 8px gap in index.css is Sonner's own 24px offset. So does a bar that is hidden
 * or scrolled so far up that no toast fits above it.
 */
function reportReach(bar: HTMLElement | null) {
	if (!bar) return;
	const { top, right, height } = bar.getBoundingClientRect();
	const clear = right <= document.documentElement.clientWidth - TOAST_COLUMN;
	const reach = clear || top < TOAST_ROOM ? 16 : Math.max(16, window.innerHeight - top);
	document.body.style.setProperty("--save-bar-reach", `${reach}px`);
	// With little room above the on-screen keyboard the bar scrolls with the page.
	const isPinned = !(
		document.documentElement.hasAttribute("data-keyboard-tight") || bar.hasAttribute("data-in-flow")
	);
	document.body.style.setProperty(
		"--save-bar-height",
		`${isPinned ? Math.round(height) || 0 : 0}px`,
	);
}

/**
 * True when the header, the tabs and the bar leave too little of the form, such
 * as with text at 200% on a phone. In a sheet the bar's parent is the box that
 * scrolls, which is less tall than the window. The bar is as tall in the flow as it
 * is when it floats, so the answer never changes its own question. With the
 * on-screen keyboard open useKeyboardInset decides.
 */
function lacksRoom(bar: HTMLElement): boolean {
	const root = document.documentElement;
	if (root.hasAttribute("data-keyboard")) return false;
	const rem = Number.parseFloat(getComputedStyle(root).fontSize) || 16;
	const below = Number.parseFloat(getComputedStyle(bar).bottom) || 0;
	const box = bar.closest('[role="dialog"]') ? bar.parentElement : null;
	const height = box ? box.clientHeight : window.innerHeight - headerHeight(bar);
	return height - bar.offsetHeight - below < (box ? SHEET_ROOM : FORM_ROOM) * rem;
}

/**
 * Keeps toasts and focused fields off a bar of actions at the bottom of the
 * screen while `active`: `--save-bar-reach` and `--save-bar-height` on `<body>`.
 * `onRoom` hears whether the window has too little room for a bar that floats.
 */
export function useToastClearance(
	bar: RefObject<HTMLElement | null>,
	active: boolean,
	onRoom?: (lacksRoom: boolean) => void,
) {
	const report = useEffectEvent(() => {
		if (!bar.current) return;
		onRoom?.(lacksRoom(bar.current));
		reportReach(bar.current);
	});
	// Every render, not just the first: a field that appears or disappears moves
	// the bar without a scroll, and on a short page without resizing the body.
	useLayoutEffect(() => {
		if (active) report();
	});
	useLayoutEffect(() => {
		if (!active) return;
		const onChange = () => report();
		// Capture: the preview rail scrolls inside itself, and that does not bubble.
		const scroll = { capture: true, passive: true };
		window.addEventListener("scroll", onChange, scroll);
		window.addEventListener("resize", onChange);
		// Content that changes without rendering the bar: the page or its form column.
		const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onChange);
		observer?.observe(document.body);
		if (bar.current) observer?.observe(bar.current);
		if (bar.current?.parentElement) observer?.observe(bar.current.parentElement);
		// A notice under the header, such as "You're signed out", takes room from the form.
		for (const header of document.querySelectorAll("header")) observer?.observe(header);
		const keyboard = new MutationObserver(onChange);
		keyboard.observe(document.documentElement, {
			attributeFilter: ["data-keyboard", "data-keyboard-tight"],
		});
		return () => {
			window.removeEventListener("scroll", onChange, scroll);
			window.removeEventListener("resize", onChange);
			observer?.disconnect();
			keyboard.disconnect();
			document.body.style.removeProperty("--save-bar-reach");
			document.body.style.removeProperty("--save-bar-height");
		};
	}, [bar, active]);
}

interface SaveProps {
	isDirty: boolean;
	isSaving: boolean;
	onSave: () => unknown;
	onDiscard: () => void;
	/** From the form hook: above 0 after a save attempt found errors. */
	errorCount?: number;
	saveError?: SaveFailure | null;
	/** An edited field also changed on the server. */
	changedElsewhere?: boolean;
	/** The hook's `blurError`: read out, not shown. */
	announce?: string | null;
	/** Goes up when `announce` is a new event, so the same words are read out again. */
	announceCount?: number;
}

interface SaveStatusProps extends SaveProps {
	/** What a save will do. Also shows while there is nothing to save. */
	idleText?: string;
	/** Shows in the place of `idleText`, with its button. */
	notice?: { text: string; action: { label: string; onClick: () => void } };
	/** A second way to save, drawn as the filled button. Save becomes the outline one. */
	action?: {
		label: string;
		shortLabel: string;
		onClick: () => void;
		disabled?: boolean;
		describedBy?: string;
	};
}

const countText = (count: number) =>
	count === 1 ? "1 field needs fixing" : `${count} fields need fixing`;

const COUNT_TEXT = /^\d+ fields? needs? fixing$/;

/** True once a save has run for 8 seconds. */
function useIsSlow(isSaving: boolean): boolean {
	const [isSlow, setIsSlow] = useState(false);
	useEffect(() => {
		if (!isSaving) return;
		const timer = setTimeout(() => setIsSlow(true), SLOW_MS);
		return () => {
			clearTimeout(timer);
			setIsSlow(false);
		};
	}, [isSaving]);
	return isSaving && isSlow;
}

/**
 * The words for the live region: the newest event, once. An error that is fixed
 * or a count that changes later says nothing.
 */
function useSpokenStatus({
	isDirty,
	isSaving,
	isSlow,
	errorCount = 0,
	saveError,
	changedElsewhere = false,
	announce,
	announceCount = 0,
	noticeText,
}: Omit<SaveProps, "onSave" | "onDiscard"> & { isSlow: boolean; noticeText?: string }) {
	/** `count` is the event, so its words are put in as a new element. */
	const [spoken, setSpoken] = useState({ text: "", count: 0 });
	const say = (text: string) => setSpoken(({ count }) => ({ text, count: count + 1 }));
	const facts = {
		isDirty,
		isSlow,
		hasErrors: errorCount > 0,
		failure: saveError ?? null,
		// Only while its words are on screen, so they are read out when they come back.
		changedElsewhere:
			isDirty &&
			changedElsewhere &&
			!isSaving &&
			(saveError ? saveError.canRetry : errorCount === 0),
		announce: announce ?? null,
		announceCount,
		noticeText: noticeText ?? null,
	};
	const [before, setBefore] = useState<typeof facts>({
		isDirty: false,
		isSlow: false,
		hasErrors: false,
		failure: null,
		changedElsewhere: false,
		announce: null,
		announceCount: 0,
		noticeText: null,
	});
	const keys = Object.keys(facts) as Array<keyof typeof facts>;
	const hasChanged = keys.some((key) => facts[key] !== before[key]);

	// After the commit, so the region is in the page before its text changes.
	useEffect(() => {
		if (!hasChanged) return;
		const isNew = (key: keyof typeof facts) => !!facts[key] && facts[key] !== before[key];
		setBefore(facts);
		if (isNew("failure")) {
			const text = facts.failure?.text ?? "";
			say(facts.changedElsewhere ? `${text} ${CHANGED_ELSEWHERE}` : text);
		} else if (facts.announce && (isNew("announce") || isNew("announceCount"))) {
			say(facts.announce);
		}
		// After `announce`: that is null after a Save, so both together mean a blur, which has no count.
		else if (isNew("hasErrors")) say(countText(errorCount));
		else if (isNew("isSlow")) say(STILL_SAVING);
		else if (isNew("noticeText")) say(facts.noticeText ?? "");
		else if (isNew("changedElsewhere")) say(CHANGED_ELSEWHERE);
		else if (isNew("isDirty")) say("Unsaved changes");
		else if (!isDirty && before.isDirty) say("");
		else {
			// Empty again, so the same words are read again the next time.
			const gone = [
				!facts.announce && before.announce,
				!facts.noticeText && before.noticeText,
				!facts.failure && before.failure?.text,
			].filter(Boolean);
			const isCountGone = before.hasErrors && !facts.hasErrors;
			setSpoken((now) =>
				gone.includes(now.text) || (isCountGone && COUNT_TEXT.test(now.text))
					? { ...now, text: "" }
					: now,
			);
		}
	});

	// A new save clears the last message, so the same failure twice is read twice.
	useEffect(() => {
		if (isSaving) setSpoken((now) => ({ ...now, text: "" }));
	}, [isSaving]);
	return spoken;
}

/** A dialog on top of this surface, which then keeps Cmd+S to itself. A popover is not one. */
function isBehindDialog(surface: HTMLElement): boolean {
	return [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(
		(dialog) => dialog.getAttribute("data-slot") !== "popover-content" && !dialog.contains(surface),
	);
}

/** The text and buttons of every save surface, without a frame or live region. */
function SaveSurface({
	isDirty,
	isSaving,
	isSlow,
	onSave,
	onDiscard,
	errorCount = 0,
	saveError,
	changedElsewhere,
	idleText,
	notice,
	action,
	scrollsText = false,
}: Omit<SaveStatusProps, "announce" | "announceCount"> & {
	isSlow: boolean;
	/** For a bar that sticks to the screen: a long message never pushes its buttons out of view. */
	scrollsText?: boolean;
}) {
	const surface = useRef<HTMLDivElement>(null);
	const discard = useRef<HTMLButtonElement>(null);
	const outcomeId = useId();
	const failureId = useId();
	const failure = isSaving ? null : saveError;
	// Signing in comes first, and trying again once this tab knows about the new session.
	const mustSignIn = useSignedOut() && failure?.signIn === true;
	const canSave = failure?.canRetry !== false;
	const second = canSave && !mustSignIn ? action : undefined;

	const saveFromKeyboard = useEffectEvent((event: KeyboardEvent) => {
		if (event.key.toLowerCase() !== "s" || !(event.metaKey || event.ctrlKey)) return;
		if (event.shiftKey || event.altKey || event.defaultPrevented) return;
		if (!(isDirty || failure) || !surface.current || isBehindDialog(surface.current)) return;
		event.preventDefault();
		if (!isSaving && canSave && !event.repeat) void onSave();
	});
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => saveFromKeyboard(event);
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);

	let text: React.ReactNode;
	if (isSaving) text = isSlow ? STILL_SAVING : "Saving…";
	else if (failure) {
		text = (
			<>
				<Problem id={failureId}>{failure.text}</Problem>
				{/* Try again replaces the other edit. */}
				{isDirty && changedElsewhere && failure.canRetry && (
					<span className="mt-1 block">{CHANGED_ELSEWHERE}</span>
				)}
			</>
		);
	} else if (errorCount > 0) {
		text = (
			<Button
				variant="link"
				size="sm"
				className="-ms-1 h-auto min-h-(--control-height-compact) px-1 text-helper whitespace-normal text-destructive active:not-disabled:not-aria-disabled:text-destructive"
				{...FOCUS_ON_RELEASE}
				onClick={() => void onSave()}
			>
				<Problem>{countText(errorCount)}</Problem>
			</Button>
		);
	} else if (isDirty && changedElsewhere) text = CHANGED_ELSEWHERE;
	else text = notice?.text ?? idleText ?? (isDirty ? "Unsaved changes" : null);
	const isNoticeShown = notice !== undefined && text === notice.text;
	// The block editor's line that says what a save will do.
	const isOutcome = !scrollsText && !isNoticeShown && !!idleText && text === idleText;

	return (
		<div
			ref={surface}
			className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-helper text-foreground"
		>
			<div className="flex min-w-0 flex-auto flex-wrap items-center gap-x-2">
				{scrollsText && (failure || text === CHANGED_ELSEWHERE) ? (
					<ScrollingText
						aria-label="Save status"
						className="min-w-0 flex-auto"
						// All but the header, the tabs, two stacked buttons and 5rem of the form.
						boxClassName="max-h-[max(6.75rem,calc(100dvh-20.5rem))] short:max-h-none"
					>
						{text}
					</ScrollingText>
				) : (
					<span
						id={isOutcome ? outcomeId : undefined}
						className={cn("min-w-0 wrap-anywhere", isOutcome && "text-muted-foreground")}
					>
						{text}
					</span>
				)}
				{isNoticeShown && (
					<Button
						variant="link"
						size="sm"
						className="px-1"
						{...FOCUS_ON_RELEASE}
						onClick={notice.action.onClick}
					>
						{notice.action.label}
					</Button>
				)}
			</div>
			<div className="ms-auto flex flex-wrap items-center justify-end gap-2">
				{failure?.signIn && <SignInLink variant={mustSignIn ? "default" : "link"} />}
				{(isDirty || failure) && (
					<Button
						ref={discard}
						// For DiscardDialogHost, when Save leaves under its question.
						data-save-discard=""
						variant="ghost"
						disabled={isSaving}
						{...FOCUS_ON_RELEASE}
						onClick={() => onDiscard()}
					>
						Discard
					</Button>
				)}
				{canSave && (
					<SaveButton
						discard={discard}
						variant={mustSignIn || second ? "outline" : "default"}
						loading={isSaving}
						loadingText="Saving…"
						{...FOCUS_ON_RELEASE}
						onClick={() => void onSave()}
						aria-label={failure || isSaving ? undefined : "Save changes"}
						aria-describedby={isOutcome ? outcomeId : failure ? failureId : undefined}
						aria-keyshortcuts="Meta+S Control+S"
					>
						{failure ? (
							"Try again"
						) : (
							<>
								<span className="md:hidden">Save</span>
								<span className="hidden md:inline">Save changes</span>
							</>
						)}
					</SaveButton>
				)}
				{second && (
					<SaveButton
						discard={discard}
						disabled={isSaving || second.disabled}
						focusableWhenDisabled
						{...FOCUS_ON_RELEASE}
						onClick={second.onClick}
						aria-label={second.label}
						aria-describedby={second.describedBy}
					>
						<span className="md:hidden">{second.shortLabel}</span>
						<span className="hidden md:inline">{second.label}</span>
					</SaveButton>
				)}
			</div>
		</div>
	);
}

/**
 * Either save button. Leaves when saving can't work any more, and the focus with it: Discard gets it then. A
 * component of its own for the reason given at `StickyFrame`.
 */
function SaveButton({
	discard,
	...props
}: React.ComponentProps<typeof Button> & { discard: RefObject<HTMLButtonElement | null> }) {
	const button = useRef<HTMLButtonElement>(null);
	useLayoutEffect(() => {
		const element = button.current;
		return () => {
			if (element && element === document.activeElement) {
				queueMicrotask(() => discard.current?.focus({ preventScroll: true }));
			}
		};
	}, [discard]);
	return <Button ref={button} {...props} />;
}

function Problem({ id, children }: { id?: string; children: React.ReactNode }) {
	return (
		<span id={id} className="inline-flex gap-2 text-start text-destructive">
			<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
			<span className="min-w-0">{children}</span>
		</span>
	);
}

/** Opens sign-in beside this tab, so the work here stays on screen. */
export function SignInLink({ variant = "link" }: { variant?: "default" | "link" }) {
	return (
		<a
			href="/admin/login?tab=1"
			target="_blank"
			rel="noopener"
			className={cn(buttonVariants({ variant }), variant === "link" && "px-1")}
			{...FOCUS_ON_RELEASE}
		>
			Sign in<span className="sr-only"> (opens in new tab)</span>
		</a>
	);
}

/**
 * The save text, buttons and status region without a frame: the block editor's
 * footer. Put `data-save-surface` on the footer that holds it.
 */
export function SaveStatus({ announce, announceCount, ...props }: SaveStatusProps) {
	const isSlow = useIsSlow(props.isSaving);
	const spoken = useSpokenStatus({
		...props,
		announce,
		announceCount,
		isSlow,
		noticeText: props.notice?.text,
	});
	return (
		<>
			<span role="status" className="sr-only">
				<span key={spoken.count}>{spoken.text}</span>
			</span>
			<SaveSurface {...props} isSlow={isSlow} />
		</>
	);
}

/**
 * Sticks to the bottom of the page while a form is dirty. Below md it sits above
 * the shell's 3.5rem bottom tab bar (+ safe area). Its status region stays in the
 * page while the bar is away.
 */
export function StickySaveBar({ announce, announceCount, ...props }: SaveProps) {
	const { isDirty, isSaving } = props;
	const bar = useRef<HTMLDivElement>(null);
	const isSlow = useIsSlow(isSaving);
	const spoken = useSpokenStatus({ ...props, announce, announceCount, isSlow });
	// A failure stays in view when the old values were typed back during the save.
	const isShown = isDirty || isSaving || !!props.saveError;
	const [isInFlow, setIsInFlow] = useState(false);
	useToastClearance(bar, isShown, setIsInFlow);

	// A bar in the flow is after the last field, so a failure there would go unseen.
	// By its text: a page that puts its own words on a failure makes a new object each time.
	const failure = isSaving ? null : props.saveError?.text;
	// Once for each failure: the bar also leaves and joins the flow with the on-screen
	// keyboard, and by then the person may be correcting a field.
	const seen = useRef<string | null>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `isInFlow` is what moves the bar out of view
	useEffect(() => {
		const element = bar.current;
		if (!failure) seen.current = null;
		if (!failure || !element || seen.current === failure) return;
		const style = getComputedStyle(element);
		if (style.position !== "static") {
			// It floats above the keyboard. Without one it may still go into the flow, when the
			// failure itself or a notice in the header takes the room.
			if (document.documentElement.hasAttribute("data-keyboard")) seen.current = failure;
			return;
		}
		seen.current = failure;
		const { top, bottom } = element.getBoundingClientRect();
		const clear = headerHeight(element) + 8;
		if (top >= clear && bottom <= window.innerHeight - Number.parseFloat(style.bottom)) return;
		window.scrollBy({ top: top - clear, behavior: "instant" });
	}, [failure, isInFlow]);

	return (
		<>
			{/* While the bar is closed, this box takes back the 24px its parent's
			    `space-y-6` puts under the last card for it. */}
			<div className={cn(!isShown && "-mt-6")}>
				<span role="status" className="sr-only">
					<span key={spoken.count}>{spoken.text}</span>
				</span>
			</div>
			{isShown && (
				<StickyFrame bar={bar} isInFlow={isInFlow}>
					<SaveSurface {...props} isSlow={isSlow} scrollsText />
				</StickyFrame>
			)}
		</>
	);
}

/**
 * When the bar leaves with focus inside, the field that had it before gets it
 * back. A component of its own, because only then does the cleanup run before
 * React takes the bar, and focus with it, out of the page.
 */
function StickyFrame({
	bar,
	isInFlow,
	children,
}: {
	bar: RefObject<HTMLDivElement | null>;
	isInFlow: boolean;
	children: React.ReactNode;
}) {
	const field = useRef<HTMLElement | null>(null);
	useEffect(() => {
		const onFocusIn = (event: FocusEvent) => {
			const { target, relatedTarget } = event;
			if (!(target instanceof Node) || !bar.current?.contains(target)) return;
			if (relatedTarget instanceof HTMLElement && !bar.current.contains(relatedTarget)) {
				field.current = relatedTarget;
			}
		};
		document.addEventListener("focusin", onFocusIn);
		return () => document.removeEventListener("focusin", onFocusIn);
	}, [bar]);

	useLayoutEffect(() => {
		const element = bar.current;
		return () => {
			if (!element?.contains(document.activeElement)) return;
			const target = field.current;
			queueMicrotask(() => {
				if (document.activeElement !== document.body) return;
				if (target?.isConnected) target.focus({ preventScroll: true });
				// A field that is disabled or inert by now does not take it.
				if (document.activeElement !== document.body) return;
				document.getElementById("main-content")?.focus({ preventScroll: true });
			});
		};
	}, [bar]);

	return (
		<div
			ref={bar}
			data-save-surface=""
			data-in-flow={isInFlow || undefined}
			// index.css finds the bar by the 56px. The tab bar is 3.5rem, so it grows with the text.
			className="sticky bottom-[calc(56px+env(safe-area-inset-bottom)+8px)] max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom)+8px)] z-10 rounded-lg border border-border bg-card shadow-overlay md:bottom-4 short:static data-in-flow:static dark:border-input-border"
		>
			{children}
		</div>
	);
}
