"use client";

import { useEffect, useSyncExternalStore } from "react";

/** Back and Forward need an answer at once, so they use the browser's own dialog. */
const LEAVE_PROMPT = "Leave without saving? Your changes on this page will be lost.";
const LEAVE_WHILE_SAVING =
	"Leave this page now? A save may still finish. Changes it doesn't save will be lost.";

// Module-level dirty counter: every mounted `useUnsavedChanges(true)` adds one,
// so the shell's StatePill can say "Unsaved" without per-page wiring. The
// navigation guards hang off the same counter — installed once on 0 → 1 and
// removed on 1 → 0 — so two dirty forms on one page still prompt once.
let dirtyCount = 0;
/** The dirty forms whose save has no answer yet. */
let savingCount = 0;
const leavePrompt = () => (savingCount > 0 ? LEAVE_WHILE_SAVING : LEAVE_PROMPT);
// Bumped each time a form stops being dirty (saved, discarded, closed).
let settleCount = 0;
const listeners = new Set<() => void>();
let removeGuards: (() => void) | null = null;
/** The person chose to leave: the link they pressed may go through, reloads included. */
let isLeaving = false;

function emit() {
	for (const l of listeners) l();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function bump(delta: number) {
	dirtyCount += delta;
	if (delta < 0) settleCount += 1;
	if (dirtyCount > 0 && !removeGuards) {
		removeGuards = installGuards();
	} else if (dirtyCount === 0 && removeGuards) {
		removeGuards();
		removeGuards = null;
		isLeaving = false;
	}
	emit();
}

/**
 * Asks with the browser's own dialog; true when nothing is dirty or the person
 * agrees. Only for Back and Forward. Everything else uses `requestDiscard`.
 */
function confirmDiscard() {
	return dirtyCount === 0 || window.confirm(leavePrompt());
}

/**
 * What is being closed: the page, or the block editor on a page that stays. "saving" is the block
 * editor and "page-saving" the page while a save has no answer yet, so nothing can be said to be lost.
 */
export type DiscardKind = "page" | "block" | "saving" | "page-saving";

export interface DiscardRequest {
	kind: DiscardKind;
	settle: (leave: boolean) => void;
}

let request: DiscardRequest | null = null;
let hosts = 0;

/**
 * Asks before unsaved edits are dropped. True at once when nothing is dirty.
 * One question at a time: a second call takes over and the first gets false.
 * "block" becomes "saving", and "page" becomes "page-saving", while a form says that its save is
 * running.
 */
export function requestDiscard(kind: DiscardKind = "page"): Promise<boolean> {
	request?.settle(false);
	if (dirtyCount === 0) return Promise.resolve(true);
	// No shell around this screen to show the dialog.
	if (hosts === 0) return Promise.resolve(window.confirm(leavePrompt()));
	const whileSaving = kind === "block" ? "saving" : kind === "page" ? "page-saving" : kind;
	return new Promise((resolve) => {
		const next: DiscardRequest = {
			kind: savingCount > 0 ? whileSaving : kind,
			settle: (leave) => {
				if (request !== next) return;
				request = null;
				resolve(leave);
				emit();
			},
		};
		request = next;
		emit();
	});
}

/** For `DiscardDialogHost`: the open question, and the mark that something shows it. */
export function useDiscardRequest(): DiscardRequest | null {
	useEffect(() => {
		hosts += 1;
		return () => {
			hosts -= 1;
			if (hosts === 0) request?.settle(false);
		};
	}, []);
	return useSyncExternalStore(
		subscribe,
		() => request,
		() => null,
	);
}

let openAddress = (href: string) => window.location.assign(href);

/** For `DiscardDialogHost`: how to open an address without loading the editor again. */
export function useLeaveNavigation(navigate: (href: string) => void) {
	useEffect(() => {
		const before = openAddress;
		openAddress = navigate;
		return () => {
			openAddress = before;
		};
	}, [navigate]);
}

/** The Navigation API's `navigate` event, as far as the guard reads it. */
type NavigateLikeEvent = Event & {
	navigationType?: string;
	destination?: { url?: string };
};

/** Follows the link that was held back, once. */
function follow(link: HTMLAnchorElement) {
	isLeaving = true;
	// If the page is still here later, ask again.
	setTimeout(() => {
		isLeaving = false;
	}, 1000);
	// A menu that held the link may have closed while the dialog was open.
	if (link.isConnected) link.click();
	else openAddress(`${link.pathname}${link.search}${link.hash}`);
}

/**
 * `beforeunload` covers reloads/closes; a capture-phase click guard covers
 * in-app navigation (Next `Link`, the nav lists) — it runs before React's own
 * delegated handler, so stopping it there blocks the client-side transition.
 * Browser Back/Forward between admin pages is a same-document history
 * traversal that fires neither; where the Navigation API exists its
 * cancelable `traverse` navigation is confirmed too.
 */
function installGuards() {
	const onBeforeUnload = (e: BeforeUnloadEvent) => {
		if (!isLeaving) e.preventDefault();
	};
	// Typed after "Leave page": a new change, which the person has not agreed to lose.
	const onInput = () => {
		isLeaving = false;
	};

	const onClick = (e: MouseEvent) => {
		// Modifier/middle clicks open a new tab or download — nothing is lost.
		if (e.defaultPrevented || e.button !== 0) return;
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		const a = (e.target as Element | null)?.closest("a[href]");
		if (!(a instanceof HTMLAnchorElement)) return;
		const { origin, pathname, search } = window.location;
		// So does a download, and a new-tab, outside or same-page link.
		if (
			a.hasAttribute("download") ||
			(a.target !== "" && a.target !== "_self") ||
			a.origin !== origin ||
			(a.pathname === pathname && a.search === search)
		) {
			return;
		}
		if (isLeaving) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		// Safari doesn't focus a pressed link, and focus comes back to it from the question.
		a.focus({ preventScroll: true });
		// The same page with another query, such as "See drafts": only the block editor closes.
		void requestDiscard(a.pathname === pathname ? "block" : "page").then((leave) => {
			if (leave) follow(a);
		});
	};

	const onNavigate = (e: Event) => {
		const { navigationType, cancelable, destination } = e as NavigateLikeEvent;
		if (navigationType !== "traverse" || !cancelable) return;
		// `useBackToClose` adds an entry with the same address. It asks its own question.
		if (destination?.url === window.location.href) return;
		if (!confirmDiscard()) e.preventDefault();
	};
	const navigation = (window as Window & { navigation?: EventTarget }).navigation;

	window.addEventListener("beforeunload", onBeforeUnload);
	document.addEventListener("click", onClick, true);
	document.addEventListener("input", onInput, true);
	navigation?.addEventListener("navigate", onNavigate);
	return () => {
		window.removeEventListener("beforeunload", onBeforeUnload);
		document.removeEventListener("click", onClick, true);
		document.removeEventListener("input", onInput, true);
		navigation?.removeEventListener("navigate", onNavigate);
	};
}

/**
 * Snapshot of the unsaved-edit state, read at event time: whether any form is
 * dirty, and an epoch that moves on whenever any form stops being dirty (it
 * saved, discarded, or closed). Something recorded under the current epoch
 * while a form was dirty is still part of that same unsaved edit.
 */
export function unsavedEditSnapshot() {
	return { dirty: dirtyCount > 0, epoch: settleCount };
}

/** True while any mounted form reports unsaved changes. */
export function useAnyUnsaved() {
	return useSyncExternalStore(
		subscribe,
		() => dirtyCount > 0,
		() => false,
	);
}

/**
 * Warns the user before leaving the page while `isDirty`: reloads/closes,
 * in-app link clicks and (where supported) browser Back/Forward. However many
 * forms are dirty at once, the user is asked once. A form passes `isSaving`, so no
 * question about it promises that a change is lost while the save may still write it.
 */
export function useUnsavedChanges(isDirty: boolean, isSaving = false) {
	useEffect(() => {
		if (!isDirty) return;
		bump(1);
		return () => bump(-1);
	}, [isDirty]);
	useEffect(() => {
		if (!isDirty || !isSaving) return;
		savingCount += 1;
		return () => {
			savingCount -= 1;
		};
	}, [isDirty, isSaving]);
}
