"use client";

import { Download } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
	type ConfirmAction,
	ConfirmProgress,
	useConfirmRun,
} from "@/components/admin/confirm-dialog";
import { ScrollCue, ScrollingText } from "@/components/admin/field-feedback";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { notify } from "@/lib/notify";
import { cn } from "@/lib/utils";

const BACKUP_FAILED = "Couldn't download the backup. Try again.";
/** For the toast after the dialog was closed, when its button is gone. */
const BACKUP_FAILED_LATER =
	"Couldn't download the backup. To try again, choose Download backup under Settings, Data.";

interface DangerConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	/** Shown first, above everything else. */
	warning?: string;
	/** Under the warning. Opens a new tab. */
	warningLink?: { label: string; href: string };
	/** What goes. */
	removes?: string[];
	/** What stays. */
	keeps?: string[];
	/** After both lists. A blank line starts a new paragraph. */
	note?: string;
	/** Offers "Download a backup first". Return the download's promise. */
	onBackup?: () => Promise<unknown>;
	/** A backup started outside this dialog is still downloading. Locks the button like its own. */
	isBackupRunning?: boolean;
	/** The word the person types to unlock the button, e.g. "DELETE". */
	confirmWord: string;
	confirmLabel: string;
	/** The button while the request runs, such as "Deleting…". */
	pendingLabel?: string;
	onConfirm: ConfirmAction;
	errorMessage?: (error: unknown) => string;
	/** @deprecated Return a promise from `onConfirm`. */
	isPending?: boolean;
}

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((part) => part.trim() !== "");

/** A text field would open the keyboard, so touch starts on the title instead. */
const isTouch = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

/**
 * A step that can't be undone: says what goes and what stays, and unlocks its
 * button once the person has typed the word. In a short window the text scrolls
 * while the title, field and buttons stay in view, for as long as they leave room
 * for it.
 */
export function DangerConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	warning,
	warningLink,
	removes = [],
	keeps = [],
	note,
	onBackup,
	isBackupRunning = false,
	confirmWord,
	confirmLabel,
	pendingLabel,
	onConfirm,
	errorMessage,
	isPending,
}: DangerConfirmDialogProps) {
	const inputRef = useRef<HTMLInputElement>(null);
	const titleRef = useRef<HTMLHeadingElement>(null);
	const inputId = useId();
	const hintId = useId();
	const titleId = useId();
	const [typed, setTyped] = useState("");
	const isArmed = typed.trim().toUpperCase() === confirmWord.toUpperCase();
	const { busy, isSlow, error, confirm } = useConfirmRun({
		open,
		onOpenChange,
		title,
		onConfirm,
		errorMessage,
		isPending,
	});

	/** Deleting while the backup downloads could empty it, also after the dialog was closed. */
	const [backup, setBackup] = useState<BackupState>("idle");
	const isBackingUp = backup === "running" || isBackupRunning;
	/** A ref, because the running download holds the callback of the render it started in. */
	const isShown = useRef(false);
	useEffect(() => {
		isShown.current = open;
		return () => {
			isShown.current = false;
		};
	}, [open]);

	// A half-typed word or an old failure never carries over to the next opening.
	const [wasOpen, setWasOpen] = useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) {
			setTyped("");
			if (backup !== "running") setBackup("idle");
		}
	}

	const { watch, onScroll, isWhole, hasMore } = useWholeScroll();

	return (
		<AlertDialog open={open} onOpenChange={onOpenChange} busy={busy}>
			<AlertDialogContent
				ref={watch}
				onScroll={onScroll}
				initialFocus={() => {
					const popup = titleRef.current?.closest("[role=alertdialog]");
					// Focus on the field would scroll past the text that says what goes.
					const isCut = !!popup && popup.scrollHeight > popup.clientHeight + 1;
					return isTouch() || isCut ? titleRef.current : inputRef.current;
				}}
				className={cn("flex flex-col", isWhole && "scroll-pb-10")}
			>
				<AlertDialogTitle
					ref={titleRef}
					id={titleId}
					tabIndex={-1}
					className="shrink-0 rounded-sm focus-ring"
				>
					{title}
				</AlertDialogTitle>
				<ScrollingText
					aria-labelledby={titleId}
					isWhole={isWhole}
					className={cn("-mx-1", isWhole ? "shrink-0" : "min-h-20 flex-auto")}
					boxClassName="px-1 pb-0.5"
					pinned={
						onBackup && (
							<BackupFirst
								onBackup={onBackup}
								state={isBackingUp ? "running" : backup}
								onStateChange={(next) => {
									setBackup(next);
									if (next === "failed" && !isShown.current) notify.error(BACKUP_FAILED_LATER);
								}}
								disabled={busy}
							/>
						)
					}
				>
					<AlertDialogDescription render={<div />} className="space-y-3">
						{warning && (
							<Alert variant="warning">
								<AlertDescription>
									<p>{warning}</p>
									{warningLink && (
										<p>
											<a
												href={warningLink.href}
												target="_blank"
												rel="noopener"
												className="rounded-sm py-1.25 focus-ring pointer-coarse:py-3.75"
											>
												{warningLink.label}
												<span className="sr-only"> (opens in a new tab)</span>
											</a>
										</p>
									)}
								</AlertDescription>
							</Alert>
						)}
						{paragraphs(description).map((part) => (
							<p key={part}>{part}</p>
						))}
						<Consequences label="Deleted" items={removes} />
						<Consequences label="Kept" items={keeps} />
						{note && paragraphs(note).map((part) => <p key={part}>{part}</p>)}
					</AlertDialogDescription>
				</ScrollingText>

				<div data-slot="form-field" className="flex shrink-0 flex-col gap-2">
					<Label htmlFor={inputId}>Type {confirmWord} to confirm</Label>
					<Input
						id={inputId}
						ref={inputRef}
						value={typed}
						onChange={(e) => setTyped(e.target.value)}
						autoComplete="off"
						autoCapitalize="characters"
						spellCheck={false}
						aria-describedby={hintId}
						className="font-mono"
					/>
					{/* Not in the text above, where the part that stays in view can cover it. */}
					<p id={hintId} className="text-helper text-foreground">
						You can't undo this.
					</p>
				</div>

				<ConfirmProgress
					error={error}
					isSlow={isSlow}
					waiting={isBackingUp ? "Wait for the backup to finish downloading." : ""}
				/>
				<AlertDialogFooter className="shrink-0">
					<AlertDialogCancel>{isSlow ? "Close" : "Cancel"}</AlertDialogCancel>
					<AlertDialogAction
						variant="destructive-solid"
						loading={busy}
						loadingText={pendingLabel}
						disabled={!isArmed || isBackingUp}
						onClick={confirm}
					>
						{confirmLabel}
					</AlertDialogAction>
				</AlertDialogFooter>
				{isWhole && hasMore && (
					// Takes no height. The bottom offset is the dialog's own padding.
					<div className="pointer-events-none sticky -bottom-[16px] -mt-4 h-0 shrink-0 sm:-bottom-6">
						<ScrollCue className="inset-x-0 bottom-0 bg-popover pt-0.5 pb-1.5" />
					</div>
				)}
			</AlertDialogContent>
		</AlertDialog>
	);
}

/** The least of the text (in rem) that is worth a box of its own, and the gap for its cue. */
const TEXT_ROOM = 5;
const CUE_ROOM = 0.5;

/**
 * The text has a box of its own while the title, the field and the buttons leave
 * 5rem for it. With less, such as with text at 200% on a phone, the whole dialog
 * scrolls instead: one scroll, not a small one inside another.
 */
function useWholeScroll() {
	const popup = useRef<HTMLElement | null>(null);
	const [isWhole, setIsWhole] = useState(false);
	const [hasMore, setHasMore] = useState(false);
	const onScroll = () => {
		const box = popup.current;
		if (box) setHasMore(box.scrollHeight - box.scrollTop - box.clientHeight > 4);
	};
	const measure = () => {
		const box = popup.current;
		const text = box?.querySelector<HTMLElement>("[data-scrolling-text]");
		if (!box || !text) return;
		const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
		const inside = text.firstElementChild?.scrollHeight ?? 0;
		// The same sum in both layouts, or they would take turns: without the text and its margin.
		const margin = Number.parseFloat(getComputedStyle(text).marginBottom) || 0;
		const rest = box.scrollHeight - text.offsetHeight - margin;
		const least = inside > TEXT_ROOM * rem ? (TEXT_ROOM + CUE_ROOM) * rem : inside;
		setIsWhole(rest + least > box.clientHeight + 1);
		onScroll();
	};
	const watch = (element: HTMLElement | null) => {
		popup.current = element;
		if (!element || typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		for (const part of element.children) observer.observe(part);
		return () => observer.disconnect();
	};
	// The text takes its place above the field, which must not leave the screen while someone types.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `isWhole` is the change that moves the field
	useLayoutEffect(() => {
		const { activeElement } = document;
		if (activeElement?.tagName === "INPUT" && popup.current?.contains(activeElement)) {
			activeElement.scrollIntoView?.({ block: "nearest" });
		}
	}, [isWhole]);
	return { watch, onScroll, isWhole, hasMore };
}

function Consequences({ label, items }: { label: string; items: string[] }) {
	if (items.length === 0) return null;
	return (
		<div className="space-y-1">
			<p className="font-medium text-foreground">{label}</p>
			<ul className="list-disc space-y-1 ps-5">
				{items.map((item) => (
					<li key={item}>{item}</li>
				))}
			</ul>
		</div>
	);
}

type BackupState = "idle" | "running" | "failed";

function BackupFirst({
	onBackup,
	state,
	onStateChange,
	disabled,
}: {
	onBackup: () => Promise<unknown>;
	state: BackupState;
	onStateChange: (state: BackupState) => void;
	disabled: boolean;
}) {
	const hintId = useId();
	const failedLine = useRef<HTMLParagraphElement>(null);
	// The text around it scrolls, and this line comes in last. Once: not on every letter of the word.
	useEffect(() => {
		if (state === "failed") failedLine.current?.scrollIntoView?.({ block: "nearest" });
	}, [state]);
	const download = async () => {
		if (state === "running") return;
		onStateChange("running");
		try {
			await onBackup();
			onStateChange("idle");
		} catch {
			onStateChange("failed");
		}
	};
	return (
		<div className="@container space-y-2">
			<Button
				variant="outline"
				loading={state === "running"}
				loadingText="Downloading…"
				disabled={disabled}
				aria-describedby={hintId}
				className="h-auto min-h-(--control-height) max-w-full py-1 text-start whitespace-normal @max-[12rem]:px-2 @max-[12rem]:[&_[data-slot=spinner]]:hidden"
				onClick={() => void download()}
			>
				{/* The icon goes first where the words need its room. */}
				<Download className="@max-[12rem]:hidden" aria-hidden="true" />
				Download a backup first
			</Button>
			<div>
				<p id={hintId} className="text-helper text-muted-foreground">
					The backup lists your images but doesn't include the image files or the saved copies of
					your page. Save your original images too.
				</p>
				{/* In the page before its text, so a screen reader hears it arrive. */}
				{state !== "idle" && (
					<div role="alert">
						{state === "failed" && (
							<p ref={failedLine} className="mt-2 text-helper text-destructive">
								{BACKUP_FAILED}
							</p>
						)}
					</div>
				)}
			</div>
		</div>
	);
}
