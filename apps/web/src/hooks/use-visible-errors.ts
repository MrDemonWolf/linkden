"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { afterPress } from "@/lib/after-press";
import { focusFirstInvalid } from "@/lib/focus-first-invalid";

export interface VisibleErrorsOptions {
	/** Names whose value is blank right now: they wait for Save, not for blur. */
	empty?: readonly string[];
	/** The form. Focus never goes outside it. */
	root?: RefObject<HTMLElement | null>;
	/** Opens the group, tab or view that holds the field. Runs before focus moves. */
	reveal?: (name: string) => void;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Decides when a field's error shows: after the person leaves the field with a
 * wrong value, or after a save attempt. From then on it follows each key.
 *
 * `errors` holds every current error, with its keys in form order.
 */
export function useVisibleErrors(
	errors: Record<string, string | undefined>,
	options: VisibleErrorsOptions = {},
) {
	/** Names that were wrong at the last save attempt. */
	const [attempted, setAttempted] = useState(NONE);
	const [touched, setTouched] = useState(NONE);
	/** From a save attempt that found errors until none is left. */
	const [isCounting, setIsCounting] = useState(false);
	/** The field just left, until the next render says whether that made an error show. */
	const [left, setLeft] = useState<{ name: string; label?: string } | null>(null);
	const [announced, setAnnounced] = useState<{ name: string; text: string } | null>(null);
	const [focus, setFocus] = useState<{ name: string } | null>(null);

	const visibleErrors: Record<string, string> = {};
	for (const [name, message] of Object.entries(errors)) {
		if (!message) continue;
		if (attempted.has(name) || (touched.has(name) && !options.empty?.includes(name))) {
			visibleErrors[name] = message;
		}
	}

	const visibleCount = Object.keys(visibleErrors).length;
	// An error that comes back while typing is not a new attempt, so it brings no count.
	if (isCounting && visibleCount === 0) setIsCounting(false);

	const latest = useRef({ errors, options, visibleErrors });
	useEffect(() => {
		latest.current = { errors, options, visibleErrors };
	});

	// After the render that follows a blur, so a value the field tidied up on its
	// way out is judged, not the one before it.
	const leftMessage = left ? visibleErrors[left.name] : undefined;
	const leftText = left?.label && leftMessage ? `${left.label}: ${leftMessage}` : leftMessage;
	useEffect(() => {
		if (!left) return;
		setLeft(null);
		if (leftText) setAnnounced({ name: left.name, text: leftText });
	}, [left, leftText]);

	const isAnnouncedFixed = announced !== null && !visibleErrors[announced.name];
	useEffect(() => {
		if (isAnnouncedFixed) setAnnounced(null);
	}, [isAnnouncedFixed]);

	// The field may only now be on screen, so wait for the render and one frame.
	useEffect(() => {
		if (!focus) return;
		const frame = requestAnimationFrame(() => {
			const { root } = latest.current.options;
			const scope = root ? root.current : document;
			if (scope) focusFirstInvalid(scope, focus.name);
		});
		return () => cancelAnimationFrame(frame);
	}, [focus]);

	/** Fields left by a mouse press that has not ended, each with what drops it. */
	const waiting = useRef(new Map<string, () => void>());
	const dropWaiting = useCallback(() => {
		for (const drop of waiting.current.values()) drop();
		waiting.current.clear();
	}, []);
	useEffect(() => dropWaiting, [dropWaiting]);

	/**
	 * Call when the person leaves a field. The label starts the spoken message.
	 * Left by a mouse press, the field shows its error when the press ends: the error
	 * moves what is under it, and the press would miss.
	 */
	const touch = useCallback((name: string, label?: string) => {
		waiting.current.get(name)?.();
		const drop = afterPress(() => {
			const wasVisible = latest.current.visibleErrors[name] !== undefined;
			setTouched((names) => (names.has(name) ? names : new Set(names).add(name)));
			if (!wasVisible) setLeft({ name, label });
		});
		waiting.current.set(name, drop);
	}, []);

	/** Shows every error of `checked` and focuses the first. True when there is none. */
	const check = useCallback((checked: Record<string, string | undefined>) => {
		const names = Object.keys(checked).filter((name) => checked[name]);
		setAttempted(names.length > 0 ? new Set(names) : NONE);
		setIsCounting(names.length > 0);
		setAnnounced(null);
		setLeft(null);
		const first = names[0];
		if (first === undefined) return true;
		latest.current.options.reveal?.(first);
		setFocus({ name: first });
		return false;
	}, []);

	const attempt = useCallback(() => check(latest.current.errors), [check]);

	const clear = useCallback(() => {
		dropWaiting();
		setAttempted(NONE);
		setIsCounting(false);
		setTouched(NONE);
		setAnnounced(null);
		setLeft(null);
	}, [dropWaiting]);

	/** For a field whose value something other than the person put there: it starts neutral again. */
	const forget = useCallback((name: string) => {
		waiting.current.get(name)?.();
		const without = (names: ReadonlySet<string>) =>
			names.has(name) ? new Set([...names].filter((other) => other !== name)) : names;
		setAttempted(without);
		setTouched(without);
	}, []);

	return {
		visibleErrors,
		errorCount: isCounting ? visibleCount : 0,
		// In the same render as the count this blur may raise, so the status line can tell.
		blurError: leftText ?? (isAnnouncedFixed ? null : (announced?.text ?? null)),
		touch,
		attempt,
		clear,
		forget,
		/** For `useSettingsForm`, whose `save` checks values that are not on screen yet. */
		check,
	};
}
