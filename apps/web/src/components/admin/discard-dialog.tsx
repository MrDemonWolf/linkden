"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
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
import {
	type DiscardKind,
	useDiscardRequest,
	useLeaveNavigation,
} from "@/hooks/use-unsaved-changes";

const WORDS: Record<DiscardKind, { title: string; body: string; leave: string }> = {
	page: {
		title: "Leave without saving?",
		body: "Your changes on this page will be lost.",
		leave: "Leave page",
	},
	block: {
		title: "Close this block without saving?",
		body: "Your changes to it will be lost.",
		leave: "Discard changes",
	},
	saving: {
		title: "Close this block now?",
		body: "A save may still finish. Changes it doesn't save will be lost.",
		leave: "Close block",
	},
	"page-saving": {
		title: "Leave this page now?",
		body: "A save may still finish. Changes it doesn't save will be lost.",
		leave: "Leave page",
	},
};

/** The question behind `requestDiscard`. The shell mounts it once. */
export function DiscardDialogHost() {
	const request = useDiscardRequest();
	const router = useRouter();
	useLeaveNavigation(useCallback((href: string) => router.push(href as Route), [router]));
	const keep = useRef<HTMLButtonElement>(null);
	// The words stay while the dialog fades out.
	const [kind, setKind] = useState<DiscardKind>("page");
	if (request && request.kind !== kind) setKind(request.kind);
	const words = WORDS[kind];
	const isOpen = request !== null;

	// What had the focus before the question, and the Discard button beside it if that was Save.
	const opener = useRef<{ element: Element | null; discard?: HTMLElement | null }>(null);
	// Before the dialog takes the focus. A question that replaces an open one keeps the first opener.
	useLayoutEffect(() => {
		if (!isOpen) return;
		const element = document.activeElement;
		const discard = element?.parentElement?.querySelector<HTMLElement>(
			":scope > [data-save-discard]",
		);
		opener.current = { element, discard };
	}, [isOpen]);
	const giveBack = () => {
		const active = document.activeElement;
		// It has gone on already. Base UI checks this only when it gets no function.
		if (active && active !== document.body && !active.closest('[role="alertdialog"]')) return false;
		const { element, discard } = opener.current ?? {};
		// Save goes away when saving can't work any more.
		return element?.isConnected === false && discard?.isConnected ? discard : true;
	};

	return (
		<AlertDialog
			open={isOpen}
			onOpenChange={(open) => {
				if (!open) request?.settle(false);
			}}
		>
			<AlertDialogContent initialFocus={keep} finalFocus={giveBack}>
				<AlertDialogHeader>
					<AlertDialogTitle>{words.title}</AlertDialogTitle>
					<AlertDialogDescription>{words.body}</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel ref={keep}>Keep editing</AlertDialogCancel>
					<AlertDialogAction variant="destructive-solid" onClick={() => request?.settle(true)}>
						{words.leave}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
