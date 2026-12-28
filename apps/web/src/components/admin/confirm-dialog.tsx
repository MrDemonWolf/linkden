"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useBusyLock } from "@/components/ui/dialog";
import { notify } from "@/lib/notify";

const NOT_FINISHED = "Couldn't finish this. Try again.";
const NOTHING: ReadonlySet<string> = new Set();

/**
 * Return the request's promise (`mutateAsync`, never `mutate`). A rejection, or
 * exactly `false`, keeps the dialog open with the message.
 */
// biome-ignore lint/suspicious/noConfusingVoidType: a step without a request returns nothing
export type ConfirmAction = () => void | Promise<unknown>;

interface ConfirmRunOptions {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	/** Says which question this is, so a running answer is matched to the right one. Default: the title. */
	subject?: string;
	onConfirm: ConfirmAction;
	errorMessage?: (error: unknown) => string;
	/** The caller's own busy flag. While it is passed, the caller closes the dialog. */
	isPending?: boolean;
}

/**
 * Runs `onConfirm` for ConfirmDialog and DangerConfirmDialog. The dialog stays
 * open and busy until the promise answers, and on a failure shows why. After 20
 * seconds it can be closed; the request goes on, and a failure that comes later
 * raises one toast.
 */
export function useConfirmRun({
	open,
	onOpenChange,
	title,
	subject = title,
	onConfirm,
	errorMessage,
	isPending,
}: ConfirmRunOptions) {
	/** The questions whose requests are running: closing one at 20 seconds does not end it. */
	const [running, setRunning] = useState(NOTHING);
	const [error, setError] = useState<string | null>(null);
	const busy = running.has(subject) || isPending === true;
	const isSlow = !useBusyLock(busy) && busy;

	const shown = useRef<string | null>(null);
	useEffect(() => {
		shown.current = open ? subject : null;
		return () => {
			shown.current = null;
		};
	}, [open, subject]);

	// Each opening starts without the last one's error.
	const [wasOpen, setWasOpen] = useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) setError(null);
	}

	const confirm = () => {
		if (busy) return;
		setError(null);
		const fail = (cause?: unknown) => {
			const text =
				cause === undefined || !errorMessage ? NOT_FINISHED : errorMessage(cause) || NOT_FINISHED;
			if (shown.current === subject) setError(text);
			else notify.error(text);
		};
		let answer: ReturnType<ConfirmAction>;
		try {
			answer = onConfirm();
		} catch (cause) {
			fail(cause);
			return;
		}
		if (!(answer instanceof Promise)) {
			if (isPending === undefined) onOpenChange(false);
			return;
		}
		setRunning((subjects) => new Set(subjects).add(subject));
		answer
			.then(
				(result) => {
					if (result === false) fail();
					else if (shown.current === subject) onOpenChange(false);
				},
				(cause: unknown) => fail(cause ?? new Error(NOT_FINISHED)),
			)
			.finally(() =>
				setRunning((subjects) => new Set([...subjects].filter((name) => name !== subject))),
			);
	};

	return { busy, isSlow, error, confirm };
}

/** Why the last try failed, and the line for a slow one. Sits above the footer. */
export function ConfirmProgress({
	error,
	isSlow,
	waiting = "",
}: {
	error: string | null;
	isSlow: boolean;
	/** What the confirm button waits for before it can be pressed. */
	waiting?: string;
}) {
	const line = isSlow ? "This is taking longer than usual. It may still finish." : waiting;
	// In a short window the message pushes the pressed button out of view.
	useEffect(() => {
		if (error) document.activeElement?.scrollIntoView?.({ block: "nearest" });
	}, [error]);
	return (
		<>
			{/* In the page before its text, so a screen reader hears it arrive. */}
			<div role="alert" className={error ? undefined : "sr-only absolute"}>
				{error && (
					<Alert variant="destructive">
						<AlertDescription>{error}</AlertDescription>
					</Alert>
				)}
			</div>
			<p role="status" className={line ? "text-helper text-muted-foreground" : "sr-only absolute"}>
				{line}
			</p>
		</>
	);
}

interface ConfirmDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	/** Pass the row's id where two rows can give the same title. */
	subject?: string;
	description: string;
	confirmLabel: string;
	/** The button while the request runs, such as "Deleting…". */
	pendingLabel?: string;
	/** How far a long request is, for screen readers. Pass "" from the start: the line must exist before its text. */
	progress?: string;
	cancelLabel?: string;
	variant?: "destructive" | "default";
	onConfirm: ConfirmAction;
	errorMessage?: (error: unknown) => string;
	/** Where focus goes on closing. Null means back to the opener. */
	finalFocus?: () => HTMLElement | null;
	/** @deprecated Return a promise from `onConfirm`. */
	isPending?: boolean;
}

/** A yes or no question. Cancel has the first focus, so Enter never destroys anything. */
export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	subject,
	description,
	confirmLabel,
	pendingLabel,
	progress,
	cancelLabel = "Cancel",
	isPending,
	// Callers that still pass `isPending` rely on the old default.
	variant = isPending === undefined ? "default" : "destructive",
	onConfirm,
	errorMessage,
	finalFocus,
}: ConfirmDialogProps) {
	const cancel = useRef<HTMLButtonElement>(null);
	const { busy, isSlow, error, confirm } = useConfirmRun({
		open,
		onOpenChange,
		title,
		subject,
		onConfirm,
		errorMessage,
		isPending,
	});
	return (
		<AlertDialog open={open} onOpenChange={onOpenChange} busy={busy}>
			<AlertDialogContent
				initialFocus={cancel}
				finalFocus={finalFocus && (() => finalFocus() ?? true)}
			>
				<AlertDialogHeader>
					<AlertDialogTitle className="wrap-anywhere">{title}</AlertDialogTitle>
					<AlertDialogDescription className="wrap-anywhere">{description}</AlertDialogDescription>
				</AlertDialogHeader>
				<ConfirmProgress error={error} isSlow={isSlow} />
				{progress !== undefined && (
					<p role="status" className="sr-only absolute">
						{progress}
					</p>
				)}
				<AlertDialogFooter>
					<AlertDialogCancel ref={cancel}>{isSlow ? "Close" : cancelLabel}</AlertDialogCancel>
					<AlertDialogAction
						variant={variant === "destructive" ? "destructive-solid" : "default"}
						loading={busy}
						loadingText={pendingLabel}
						onClick={confirm}
					>
						{confirmLabel}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
