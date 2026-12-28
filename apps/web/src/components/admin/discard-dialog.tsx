"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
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

	return (
		<AlertDialog
			open={request !== null}
			onOpenChange={(open) => {
				if (!open) request?.settle(false);
			}}
		>
			<AlertDialogContent initialFocus={keep}>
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
