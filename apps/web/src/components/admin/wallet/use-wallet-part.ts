"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { type SaveFailure, saveFailure } from "@/components/admin/settings/mutation-error";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useVisibleErrors } from "@/hooks/use-visible-errors";
import { SAVE_TIMEOUT_MS } from "@/lib/save-result";

/** How long a save that got no answer may take to find out what is stored. */
const CHECK_MS = 5_000;

/**
 * For a query the page also reads itself, and then says itself when that fails: no second toast.
 * Give `meta` to the `useQuery` too: a mounted one puts its own options on the query each time it
 * is drawn, so a flag on the read alone is gone before the read fails.
 */
export function ownReads() {
	let running = 0;
	return {
		meta: {
			get skipErrorToast() {
				return running > 0;
			},
		},
		read: async <R>(ask: () => Promise<R>): Promise<R> => {
			running += 1;
			try {
				return await ask();
			} finally {
				running -= 1;
			}
		},
	};
}

interface Options<T, Data> {
	/** The query's data: undefined until it has loaded. */
	data: Data | undefined;
	/** The query's `dataUpdatedAt`: when the server last answered. */
	loadedAt: number;
	/** Must be stable, as must the names of the fields it gives. */
	parse: (data: Data) => T;
	/**
	 * Reads the newest saved values before a save, so a value that also changed
	 * elsewhere is never replaced without a word. Leave it out for values the page
	 * can't compare, such as signing keys.
	 */
	read?: () => Promise<Data>;
	/**
	 * For values without `read`, on the next save after one that got no answer: reads what is
	 * stored when `send` would leave out one of `names`, so that nothing unknown is called
	 * saved. Null when the request writes them all.
	 */
	confirm?: (next: T, names: ReadonlySet<string>) => Promise<Data> | null;
	/** The newest answer in the cache, for a refresh that came in during a save. */
	cached?: () => Data | undefined;
	/**
	 * Sends what differs from `saved`. `names` are the fields to save, also one whose
	 * old value was typed back after a save that failed and may have arrived. Null
	 * when there is nothing to send.
	 */
	send: (
		next: T,
		to: { saved: T; names: ReadonlySet<string>; deadline: number },
	) => Promise<unknown> | null;
	/** What the form holds once `sent` is saved, such as the mask in place of a key. */
	settle?: (sent: T) => T;
	normalize?: (form: T) => T;
	/** Drops what makes no sense beside `saved`. Must be stable, and give back `form` when all fits. */
	fit?: (form: T, saved: T) => T;
	/** `{ fieldName: message }` for every invalid field, in form order. */
	validate: (form: T) => Record<string, string>;
	root: RefObject<HTMLElement | null>;
	reveal?: (name: string) => void;
	/** The names of fields inside a list whose value is blank: they wait for Save, not for blur. */
	blankInLists?: (form: T) => string[];
	/**
	 * A list that both sides changed since `base`, when the two changes fit together.
	 * Undefined when they don't: that is a conflict.
	 */
	combine?: (name: string, base: unknown, mine: unknown, theirs: unknown) => unknown;
	/** The bar shows something of the other half, so what this half says there is not seen yet. */
	isBarTaken?: boolean;
	/** Runs on every change the person makes. */
	onEdit?: () => void;
	/** Refreshes what the save changed. Resolves when that is done. */
	onSaved?: () => Promise<unknown> | undefined;
}

/** `stopped`: invalid, or changed elsewhere, so nothing was sent. */
export type SaveOutcome = "saved" | "stopped" | "failed";

interface Snapshot<T> {
	form: T | null;
	/** What the form is compared with: the last load, moved on by each save. */
	saved: T | null;
	/** Edited fields that also changed on the server. One leaves when both sides hold the same value. */
	conflicts: ReadonlySet<string>;
}

const NO_NAMES: ReadonlySet<string> = new Set();

/** A request that was sent: the values as `settle` leaves them (never a key), and what they replaced. */
interface Sent<T> {
	/** The fields that were written. `sent` and `replaced` hold the whole form. */
	names: ReadonlySet<string>;
	sent: T;
	replaced: T;
	isSaved: boolean;
	/** When it failed. The first load after that shows whether it arrived. */
	failedAt?: number;
}

/**
 * One half of the Wallet page: the pass design or the signing keys. Each has a
 * request of its own, so neither can use `useSettingsForm`, whose rules this
 * follows: a refresh never replaces an edited field, a save sends only what
 * differs, and what is typed during a save stays and is unsaved. The page joins
 * the two behind one save bar.
 */
export function useWalletPart<T extends object, Data>(options: Options<T, Data>) {
	const { data, parse } = options;
	const latest = useRef(options);
	useEffect(() => {
		latest.current = options;
	});
	// The ref is the truth, so a save sees what was typed while it waited.
	const [shown, setShown] = useState<Snapshot<T>>({ form: null, saved: null, conflicts: NO_NAMES });
	const now = useRef(shown);
	/** The fields of the save under way keep what is on screen, also when that is the old value. */
	const pressedNames = useRef<ReadonlySet<string>>(NO_NAMES);
	const update = useCallback((patch: Partial<Snapshot<T>>) => {
		const next = { ...now.current, ...patch };
		const { fit } = latest.current;
		if (fit && next.form && next.saved) next.form = fit(next.form, next.saved);
		// A conflict ends for good when both sides hold the same value. The running save still
		// needs those of its own fields, because it compares the values at the press.
		const open = [...next.conflicts].filter(
			(name) => pressedNames.current.has(name) || !same(at(next.form, name), at(next.saved, name)),
		);
		now.current = { ...next, conflicts: new Set(open) };
		setShown(now.current);
	}, []);
	const { form, saved } = shown;

	/** The answer already worked into the form, so it is not applied twice. */
	const absorbed = useRef<unknown>(undefined);
	/** The last request, while a value it explains may still come back. */
	const own = useRef<Sent<T> | null>(null);
	/** What Save will send, taken at the press: typing while the other half saves is not part of it. */
	const held = useRef<{ form: T; base: T; names: ReadonlySet<string> } | null>(null);
	const running = useRef<Promise<SaveOutcome> | null>(null);
	/** Conflicts with a newer value that came after the bar last showed the 4.14 text. */
	const unseen = useRef(new Set<string>());

	/** Once a load has answered after a failed save, its fields are compared as usual again. */
	const settleFailure = useCallback(() => {
		const failedAt = own.current?.failedAt;
		// A save that is waiting or under way does this itself, after its own read.
		if (failedAt === undefined || held.current || running.current) return;
		if (latest.current.loadedAt > failedAt) own.current = null;
	}, []);

	/** After a failed save its fields still count as edited, also with the old value typed back. */
	const unsettledNames = useCallback(
		() => (own.current?.isSaved === false ? own.current.names : NO_NAMES),
		[],
	);

	/**
	 * What Save will send is checked too, not only what is on screen: something else may be typed
	 * there by now. `run` joins the two in the same way.
	 */
	const fitsHeld = useCallback((name: string, theirs: unknown): boolean => {
		const press = held.current;
		if (!press?.names.has(name) || same(at(press.form, name), theirs)) return true;
		const both = latest.current.combine?.(name, at(press.base, name), at(press.form, name), theirs);
		return both !== undefined;
	}, []);

	/** Moves the form on to newer saved values. Edits stay, and are marked where both changed. */
	const merge = useCallback(
		(next: T) => {
			const { form: current, saved: base, conflicts } = now.current;
			if (current === null || base === null) {
				update({ form: next, saved: next });
				return;
			}
			const mine = new Set([
				...editedNames(current, base),
				...pressedNames.current,
				...unsettledNames(),
			]);
			const found = new Set(conflicts);
			const combined: Record<string, unknown> = {};
			for (const name of mine) {
				const theirs = at(next, name);
				if (same(theirs, at(base, name)) || isOwnValue(own.current, name, theirs)) continue;
				const both = latest.current.combine?.(name, at(base, name), at(current, name), theirs);
				if (both === undefined || !fitsHeld(name, theirs)) {
					found.add(name);
					unseen.current.add(name);
				} else combined[name] = both;
			}
			if (own.current?.isSaved) own.current = null;
			update({
				form: { ...withFields(next, current, mine), ...combined },
				saved: next,
				conflicts: found,
			});
		},
		[fitsHeld, unsettledNames, update],
	);

	const absorb = useCallback(
		(answer: Data) => {
			if (absorbed.current === answer) return;
			absorbed.current = answer;
			merge(parse(answer));
		},
		[merge, parse],
	);
	const { loadedAt } = options;
	// biome-ignore lint/correctness/useExhaustiveDependencies: an answer equal to the last one changes only `loadedAt`.
	useEffect(() => {
		if (data !== undefined) absorb(data);
		settleFailure();
	}, [data, loadedAt, absorb, settleFailure]);

	const [isSaving, setIsSaving] = useState(false);
	const [saveError, setSaveError] = useState<SaveFailure | null>(null);
	/** A save that got no answer, when the read after it failed too. The next load ends it. */
	const [unsure, setUnsure] = useState<{ since: number; sent: T } | null>(null);
	const isUnsure = unsure !== null && options.loadedAt <= unsure.since;
	const isEdited = form !== null && saved !== null && editedNames(form, saved).length > 0;
	const isDirty = isEdited || isSaving;
	useUnsavedChanges(isDirty);

	const { visibleErrors, errorCount, blurError, touch, check, clear } = useVisibleErrors(
		form ? options.validate(form) : {},
		{
			empty: form ? [...blankNames(form), ...(options.blankInLists?.(form) ?? [])] : [],
			root: options.root,
			reveal: options.reveal,
		},
	);

	// Signing keys are never compared, so nothing on the page may call them changed elsewhere.
	const changedElsewhere = options.read !== undefined && hasConflict(shown);
	const isMounted = useRef(false);
	// A conflict is seen once the bar shows the 4.14 text in place of "Unsaved changes", so the next
	// save may replace that value. Each field counts by itself: one that comes in under a failure,
	// an error count or a running save is not seen yet, also when another one was.
	useEffect(() => {
		if (isSaving || options.isBarTaken || saveError !== null || errorCount > 0) return;
		for (const name of shown.conflicts) unseen.current.delete(name);
	});
	useEffect(() => {
		isMounted.current = true;
		return () => {
			isMounted.current = false;
		};
	}, []);

	const change = useCallback(
		(patch: Partial<T> | ((form: T) => Partial<T>)) => {
			const { form: current } = now.current;
			if (current === null) return;
			options.onEdit?.();
			update({
				form: { ...current, ...(typeof patch === "function" ? patch(current) : patch) },
			});
		},
		[options.onEdit, update],
	);

	/** Tidies the values, shows every error and focuses the first. True when there is none. */
	const validate = (): boolean => {
		const { form: current } = now.current;
		if (current === null) return false;
		setSaveError(null);
		const tidied = options.normalize?.(current) ?? current;
		if (editedNames(tidied, current).length > 0) update({ form: tidied });
		return check(options.validate(tidied));
	};

	/** The fields a save has to send or compare. */
	const namesToSave = (): ReadonlySet<string> => {
		const { form: current, saved: base } = now.current;
		if (current === null || base === null) return NO_NAMES;
		return new Set([...editedNames(current, base), ...unsettledNames()]);
	};
	/**
	 * A save has something to do: an edit, or a failed save that may have arrived. The
	 * second also counts when the old value was typed back and the error is gone.
	 */
	const hasUnsent = (): boolean => namesToSave().size > 0;

	/** Call after `validate`. The next `save` sends these values; `release` lets go of them. */
	const hold = () => {
		const { form: current, saved: base } = now.current;
		if (current === null || base === null) return;
		const names = namesToSave();
		held.current = { form: current, base, names };
		pressedNames.current = names;
	};
	const release = () => {
		held.current = null;
		pressedNames.current = NO_NAMES;
		// Drops the conflicts that ended while the held values still needed them.
		update({});
		settleFailure();
	};

	/**
	 * After a request that failed: reads again and says whether the server has what was sent.
	 * Only its answer may have been lost.
	 */
	const hasArrived = async (sent: T, names: ReadonlySet<string>): Promise<boolean> => {
		if (!options.read) return false;
		try {
			absorb(await before(Date.now() + CHECK_MS, options.read()));
		} catch {
			setUnsure({ since: Date.now(), sent });
			return false;
		}
		return [...names].every((name) => same(at(now.current.saved, name), at(sent, name)));
	};

	const run = async (lead?: string): Promise<SaveOutcome> => {
		if (held.current === null) {
			if (!validate()) return "stopped";
			hold();
		}
		if (held.current === null) return "stopped";
		const { form: pressed, base } = held.current;
		let { names } = held.current;
		if (names.size === 0) {
			release();
			return "saved";
		}

		const deadline = Date.now() + SAVE_TIMEOUT_MS;
		setIsSaving(true);
		try {
			if (options.read) {
				absorb(await before(deadline, options.read()));
				// The person chose to leave without saving. Nothing more is said about it.
				if (!isMounted.current) return "failed";
				// That read has shown whether a failed save arrived.
				if (own.current?.isSaved === false) own.current = null;
				const newest = now.current.saved;
				// Someone else's newer value of a field this save sends, and nobody was told yet.
				const isStale = [...now.current.conflicts].some(
					(name) =>
						unseen.current.has(name) &&
						names.has(name) &&
						!same(at(pressed, name), at(newest, name)),
				);
				if (isStale || hasConflict(now.current, unseen.current)) return "stopped";
			}

			const isUnsettled = own.current?.isSaved === false;
			const stored = isUnsettled ? options.confirm?.(pressed, names) : null;
			if (stored) {
				absorb(await before(deadline, stored));
				if (!isMounted.current) return "failed";
				// What is stored is known now, so only what still differs from it is left to send.
				const known = now.current.saved ?? base;
				const wanted = options.fit?.(pressed, known) ?? pressed;
				names = new Set([...names].filter((name) => !same(at(wanted, name), at(known, name))));
			}

			const newest = now.current.saved ?? base;
			const sent = withFields(newest, pressed, names);
			for (const name of names) {
				if (same(at(newest, name), at(base, name))) continue;
				const both = options.combine?.(name, at(base, name), at(pressed, name), at(newest, name));
				if (both !== undefined) Object.assign(sent, { [name]: both });
			}
			const settled = options.settle?.(sent) ?? sent;
			const request = options.send(sent, { saved: newest, names, deadline });
			if (request) {
				own.current = { names, sent: settled, replaced: newest, isSaved: false };
				await before(deadline, request).catch(async (error) => {
					if (isRefusal(error) || !(await hasArrived(settled, names))) throw error;
				});
				setUnsure(null);
				// A refresh that came in meanwhile is older than this save, so it goes under it.
				const meanwhile = options.cached?.();
				if (meanwhile !== undefined) absorb(meanwhile);
			}
			own.current = request ? { names, sent: settled, replaced: newest, isSaved: true } : null;

			// Only what was sent is saved now. Anything typed meanwhile stays, unsaved.
			const onScreen = now.current.form ?? sent;
			const untouched = [...names].filter((name) => same(at(onScreen, name), at(sent, name)));
			const next = withFields(onScreen, settled, untouched);
			const written = withFields(now.current.saved ?? newest, settled, names);
			// A field that was not sent keeps its warning.
			const open = [...now.current.conflicts].filter((name) => !names.has(name));
			update({ form: next, saved: written, conflicts: new Set(open) });
			if (editedNames(next, written).length === 0) clear();
			const done = own.current;
			void Promise.resolve(options.onSaved?.()).then(() => {
				if (own.current !== done) return;
				// The answer may not be drawn yet, and this save explains it.
				const refreshed = options.cached?.();
				if (refreshed !== undefined) absorb(refreshed);
				// An equal answer is the same object, so `merge` never saw it. From here on,
				// the old value coming back is someone else's change.
				own.current = null;
			});
			return "saved";
		} catch (error) {
			if (own.current?.isSaved === false) own.current.failedAt = Date.now();
			setSaveError(saveFailure(error, lead));
			return "failed";
		} finally {
			release();
			setIsSaving(false);
		}
	};

	/**
	 * `stopped` when invalid or stopped by `changedElsewhere`. `lead` starts the
	 * sentence of a failure, when another part was saved just before.
	 */
	const save = (lead?: string): Promise<SaveOutcome> => {
		running.current ??= run(lead).finally(() => {
			running.current = null;
		});
		return running.current;
	};

	/** Back to the saved values. Returns what brings the dropped edits back, for Undo. */
	const reset = (): (() => void) => {
		const dropped = now.current;
		if (running.current || dropped.saved === null) return () => {};
		// Only a failed save: one that worked ends with its refresh, which Undo may come after.
		const sentBefore = own.current?.isSaved === false ? own.current : null;
		own.current = null;
		update({ form: dropped.saved, conflicts: NO_NAMES });
		clear();
		setSaveError(null);
		return () => {
			const { saved: newest } = now.current;
			own.current = sentBefore;
			update(dropped);
			// The toast has no timer, so the saved values may have changed since.
			if (newest !== null && newest !== dropped.saved) merge(newest);
			settleFailure();
		};
	};

	return {
		form,
		saved,
		change,
		/** Something is typed that isn't saved, or a save runs. */
		isDirty,
		isEdited,
		isSaving,
		save,
		validate,
		hasUnsent,
		hold,
		release,
		reset,
		saveError,
		/** The last save got no answer and what is stored couldn't be read since. */
		isUnsure,
		/** What that save sent, which may be stored now whatever the form shows since. */
		unsureForm: isUnsure ? unsure.sent : null,
		changedElsewhere,
		errors: visibleErrors,
		errorCount,
		blurError,
		touch,
	};
}

/** Rejects when `deadline` passes first. */
function before<R>(deadline: number, request: Promise<R>): Promise<R> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new DOMException("The save timed out", "TimeoutError")),
			Math.max(0, deadline - Date.now()),
		);
		request.then(resolve, reject).finally(() => clearTimeout(timer));
	});
}

/** The server said no, so nothing was stored. */
const isRefusal = (error: unknown): boolean => {
	const status = (error as { data?: { httpStatus?: number } | null } | null)?.data?.httpStatus;
	return status !== undefined && status >= 400 && status < 500;
};

const at = (form: object | null | undefined, name: string): unknown =>
	(form as Record<string, unknown> | null | undefined)?.[name];

/** Equal values, also for lists, which `parse` makes anew each time. */
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The value just sent, or the one it replaced: not someone else's change. Only of a field that was written. */
const isOwnValue = (last: Sent<object> | null, name: string, value: unknown): boolean =>
	!!last?.names.has(name) &&
	(same(value, at(last.sent, name)) || (last.isSaved && same(value, at(last.replaced, name))));

/** A name that only one of the two has counts too, unless its value is `undefined`. */
const editedNames = (form: object, base: object): string[] =>
	[...new Set([...Object.keys(form), ...Object.keys(base)])].filter(
		(name) => !same(at(form, name), at(base, name)),
	);

const blankNames = (form: object): string[] =>
	Object.entries(form).flatMap(([name, value]) =>
		typeof value === "string" && value.trim() === "" ? [name] : [],
	);

/** `form` with the named fields taken from `source`. */
const withFields = <T extends object>(form: T, source: T, names: Iterable<string>): T => ({
	...form,
	...Object.fromEntries([...names].map((name) => [name, at(source, name)])),
});

/** The conflict ends when both sides hold the same value. `among` looks at those fields only. */
const hasConflict = <T extends object>(
	{ form, saved, conflicts }: Snapshot<T>,
	among: ReadonlySet<string> = conflicts,
): boolean =>
	[...conflicts].some((name) => among.has(name) && !same(at(form, name), at(saved, name)));
