"use client";

import type { SettingKey } from "@linkden/validators/settings";
import { isSecretKey, maskSecret, SECRET_MASK } from "@linkden/validators/settings-registry";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	type RefObject,
	type SetStateAction,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { type SaveFailure, saveFailure } from "@/components/admin/settings/mutation-error";
import { notify, SAVED_TOAST_ID } from "@/lib/notify";
import { SAVE_TIMEOUT_MS, saveResultText, settingsAudience } from "@/lib/save-result";
import { trpc } from "@/utils/trpc";
import { useSaveEffect } from "./use-save-effect";
import { useUnsavedChanges } from "./use-unsaved-changes";
import { useVisibleErrors } from "./use-visible-errors";

interface Options<T> {
	/** Map server settings (string key-value) into the local form shape. Must be stable. */
	parse: (data: Record<string, string>) => T;
	/** Map local form shape back to the [{key, value}] payload for updateBulk. */
	serialize: (state: T) => Array<{ key: SettingKey; value: string }>;
	/** @deprecated Ignored. The words come from the settings that were sent. */
	successMessage?: string;
	/**
	 * @deprecated Its words are ignored. While a page still passes it, a failed save also
	 * raises a toast, because that page may not show `saveError` yet.
	 */
	errorMessage?: string;
	/** `{ fieldName: message }` for every invalid field, in form order. */
	validate?: (state: T) => Record<string, string>;
	/** Runs first in `save()`, for hex and web address fields. The form shows the result. */
	normalize?: (state: T) => T;
	/**
	 * Fields that can't be saved now and must not stop the save. They are not sent,
	 * keep what is typed and stay unsaved.
	 */
	heldBack?: (state: T) => readonly (keyof T)[];
	/**
	 * Keys the server takes only as a set. When one of them is sent, the others go along, each
	 * with the value read just before (`was`), and the server refuses the save when that is no
	 * longer what it holds. A secret goes only when it was typed. Must be stable.
	 */
	together?: readonly SettingKey[];
	/** The form. Focus never goes outside it. */
	root?: RefObject<HTMLElement | null>;
	/** Opens the group or tab that holds a field, before focus moves to it. */
	reveal?: (name: string) => void;
}

interface Snapshot<T> {
	state: T | null;
	/** What the form compares with: the last load, moved on by each save. */
	saved: T | null;
	/** Edited fields that also changed on the server. One leaves when both sides hold the same value. */
	conflicts: ReadonlySet<string>;
}

type Entries = Array<{ key: SettingKey; value: string }>;

const NO_FIELDS: ReadonlySet<string> = new Set();
const LEGACY_FAILURE = "save-failed";

/**
 * Encapsulates the admin "settings dirty-save" pattern: load via
 * trpc.settings.getAll, mirror current + saved snapshots, expose isDirty,
 * persist via updateBulk, invalidate the settings queries, and toast.
 *
 * Fresh server data (the refetch after a save, a window-focus refetch) moves
 * the saved baseline and every field the admin hasn't edited; edited fields
 * keep their unsaved values. Save reads the settings again, then sends only the
 * keys that differ from the baseline, so a stale tab can't write back fields it
 * never touched. When a field edited here also changed there, the first Save
 * says so (`changedElsewhere`) and sends nothing; the next one sends.
 */
export function useSettingsForm<T>(opts: Options<T>) {
	const { parse, serialize, validate } = opts;
	const qc = useQueryClient();
	const query = useQuery(trpc.settings.getAll.queryOptions());
	const saveContext = useRef<{ deadline?: number }>({});
	const mutation = useMutation({
		...trpc.settings.updateBulk.mutationOptions({ trpc: { context: saveContext.current } }),
		// What was sent can hold a new secret, so it does not stay in the cache.
		gcTime: 0,
	});
	const saveEffect = useSaveEffect();

	// The ref is the truth, so a save sees what was typed while it waited; the
	// state only draws it.
	const [form, setForm] = useState<Snapshot<T>>({ state: null, saved: null, conflicts: NO_FIELDS });
	const now = useRef(form);
	/** The fields of the save under way. They keep what is on screen, also when that is the old value. */
	const pressedKeys = useRef<ReadonlySet<string>>(NO_FIELDS);
	const update = useCallback((patch: Partial<Snapshot<T>>) => {
		const next = { ...now.current, ...patch };
		// A conflict ends for good when both sides hold the same value. The running save still
		// needs those of its own fields, because it compares the values at the press.
		const open = [...next.conflicts].filter(
			(key) =>
				pressedKeys.current.has(key) || !same(field(next.state, key), field(next.saved, key)),
		);
		now.current = { ...next, conflicts: new Set(open) };
		setForm(now.current);
	}, []);
	const { state, saved } = form;

	/** The answer already worked into the form, so its query result is not applied twice. */
	const absorbed = useRef<unknown>(undefined);
	/** The last values sent and what they replaced. Seeing either is not someone else's change. */
	const own = useRef<{
		sent: T;
		replaced: T;
		isSaved: boolean;
		/** When it failed. The first load after that shows whether it arrived. */
		failedAt?: number;
	} | null>(null);
	/** Conflicts with a newer value that came after the bar last showed the 4.14 text. */
	const unseen = useRef(new Set<string>());

	/** Moves the form on to newer saved values. Edits stay, and are marked where both sides changed. */
	const merge = useCallback(
		(next: T) => {
			const { state: current, saved: base, conflicts } = now.current;
			if (current === null || base === null) {
				update({ state: next, saved: next });
				return;
			}
			const found = new Set(conflicts);
			// After a failed save its fields still count as edited, also with the old value typed back.
			const last = own.current;
			const written = new Set(last ? editedFields(last.sent, last.replaced) : []);
			const mine = new Set([
				...editedFields(current, base),
				...pressedKeys.current,
				...(last?.isSaved === false ? written : []),
			]);
			for (const key of mine) {
				const theirs = field(next, key);
				if (same(theirs, field(base, key))) continue;
				// Only of a field that was written: `sent` holds the whole form.
				if (last && written.has(key)) {
					if (same(theirs, field(last.sent, key))) continue;
					if (last.isSaved && same(theirs, field(last.replaced, key))) continue;
				}
				// The page never holds a secret's value, so it can't tell who changed it.
				if (theirs === SECRET_MASK || field(base, key) === SECRET_MASK) continue;
				found.add(key);
				unseen.current.add(key);
			}
			if (last?.isSaved) own.current = null;
			update({ state: keepFields(current, base, next, mine), saved: next, conflicts: found });
		},
		[update],
	);

	const absorb = useCallback(
		(data: Record<string, string>) => {
			if (absorbed.current === data) return;
			absorbed.current = data;
			merge(parse(data));
		},
		[parse, merge],
	);

	const running = useRef<Promise<boolean> | null>(null);
	const { data: loaded, dataUpdatedAt: loadedAt } = query;
	useEffect(() => {
		if (loaded) absorb(loaded);
		// Also when the answer equals the last one, which `absorb` skips.
		const failedAt = own.current?.failedAt;
		if (failedAt && loadedAt > failedAt && !running.current) own.current = null;
	}, [loaded, loadedAt, absorb]);

	const [isSaving, setIsSaving] = useState(false);
	// A running save can still change the saved values, so typing the old ones back is not clean.
	const isDirty = state !== null && saved !== null && (isSaving || !same(state, saved));
	useUnsavedChanges(isDirty);

	const heldNames = (form: T) => new Set((opts.heldBack?.(form) ?? []).map(String));
	const errors = state && validate ? withoutNames(validate(state), heldNames(state)) : {};
	const { visibleErrors, errorCount, blurError, touch, check, clear } = useVisibleErrors(errors, {
		empty: state === null ? [] : blankFields(state),
		root: opts.root,
		reveal: opts.reveal,
	});

	const [saveError, setSaveError] = useState<SaveFailure | null>(null);

	// A conflict is seen once the bar shows the 4.14 text in place of "Unsaved changes". Under a
	// failure it is easy to miss, so that does not count, and an error count or a running save hides it.
	const isMounted = useRef(false);
	useEffect(() => {
		if (isSaving || saveError !== null || errorCount > 0) return;
		for (const key of form.conflicts) unseen.current.delete(key);
	});
	useEffect(() => {
		isMounted.current = true;
		return () => {
			isMounted.current = false;
		};
	}, []);

	const removeUndo = useRef<(() => void) | null>(null);
	const endUndo = useCallback(() => {
		removeUndo.current?.();
		removeUndo.current = null;
	}, []);
	useEffect(() => endUndo, [endUndo]);

	const setState = useCallback(
		(action: SetStateAction<T | null>) => {
			endUndo();
			const { state: current } = now.current;
			update({
				state:
					typeof action === "function" ? (action as (s: T | null) => T | null)(current) : action,
			});
		},
		[endUndo, update],
	);

	const run = async (first?: () => Promise<boolean>): Promise<boolean> => {
		if (now.current.state === null || now.current.saved === null) return false;
		endUndo();
		setSaveError(null);
		if (opts.errorMessage) notify.dismiss(LEGACY_FAILURE);
		if (opts.normalize) update({ state: opts.normalize(now.current.state) });

		const pressed = now.current.state;
		const base = now.current.saved;
		const held = heldNames(pressed);
		if (validate && !check(withoutNames(validate(pressed), held))) return false;

		let sendable = withFields(pressed, base, held);
		const wanted = changedEntries(serialize(sendable), serialize(base));
		// A failed save may still have arrived, so its fields are compared again too.
		const unsettled = own.current && !own.current.isSaved ? own.current : null;
		const keys = new Set([
			...editedFields(sendable, base),
			...(unsettled ? editedFields(unsettled.sent, unsettled.replaced) : []),
		]);
		for (const key of held) keys.delete(key);
		// Try again always gets an answer, also when a load has shown that the failed save arrived.
		const isRetry = saveError !== null;
		const hasChanges = wanted.length > 0 || unsettled !== null || isRetry;
		if (!hasChanges) {
			// Different in form, identical on the wire: nothing to write.
			update({ saved: sendable });
			clear();
			if (!first) return true;
		}

		let deadline = 0;
		const settingsQuery = trpc.settings.getAll.queryOptions();
		const read = { queryKey: settingsQuery.queryKey, exact: true };
		/** Brings the newest saved values into the form, and starts the 30 seconds for them and the save. */
		const readNewest = async () => {
			deadline = Date.now() + SAVE_TIMEOUT_MS;
			saveContext.current.deadline = deadline;
			await qc.cancelQueries(read);
			await before(
				deadline,
				qc.fetchQuery({
					...settingsQuery,
					staleTime: 0,
					retry: false,
					// The save bar says it.
					meta: { skipErrorToast: true },
				}),
			).catch((error) => {
				// Drops an answer that comes too late. Left alone, it would also hold up every later read.
				void qc.cancelQueries(read);
				throw error;
			});
			const fresh = qc.getQueryData<Record<string, string>>(settingsQuery.queryKey);
			if (fresh && isMounted.current) absorb(fresh);
		};
		/** A field of this save has someone else's newer value, and nobody was told yet. */
		const isStale = () =>
			[...now.current.conflicts].some(
				(key) =>
					unseen.current.has(key) &&
					keys.has(key) &&
					!same(field(sendable, key), field(now.current.saved, key)),
			);
		setIsSaving(true);
		try {
			if (first && !hasChanges) return await first();
			pressedKeys.current = keys;
			await readNewest();
			// The person chose to leave without saving.
			if (!isMounted.current) return false;
			// That load has shown whether the failed save arrived.
			if (unsettled) own.current = null;
			if (isStale() || hasConflict(now.current, unseen.current)) return false;
			if (first) {
				if (!(await first()) || !isMounted.current) return false;
				await readNewest();
				if (!isMounted.current) return false;
				// Changed there while the first part was on its way.
				if (isStale()) return false;
			}
			const newest = now.current.saved ?? base;

			sendable = keepFields(sendable, base, newest, keys);
			const values = serialize(sendable);
			const changes = changedEntries(values, serialize(newest));
			// Nothing left when an earlier try did arrive: that counts as saved.
			if (changes.length > 0) {
				own.current = { sent: sendable, replaced: newest, isSaved: false };
				await before(
					deadline,
					mutation.mutateAsync(asSet(opts.together, changes, values, serialize(newest))),
				);
				// A refresh that came in meanwhile may not be drawn yet. It is older than this
				// save, so it goes under it.
				const meanwhile = qc.getQueryData<Record<string, string>>(settingsQuery.queryKey);
				if (meanwhile) absorb(meanwhile);
			}
			own.current = changes.length > 0 ? { sent: sendable, replaced: newest, isSaved: true } : null;

			// Only what was sent becomes the baseline: a refresh or typing during the
			// request keeps its place.
			const latest = now.current.saved ?? newest;
			const written = rebase(sendable, newest, latest);
			// A field that was not sent keeps its warning.
			const open = [...now.current.conflicts].filter((key) => !keys.has(key));
			update({ saved: written, conflicts: new Set(open) });
			const typed = editedFields(now.current.state, sendable).filter((key) => !held.has(key));
			if (typed.length === 0) clear();

			// A new secret goes back to its mask now, as every later load shows it. The next load
			// may equal the last one, and may fail: neither would take the key off the page.
			const loaded = qc.getQueryData<Record<string, string>>(settingsQuery.queryKey);
			if (loaded && changes.some(({ key, value }) => maskSecret(key, value) !== value)) {
				const sent = own.current;
				pressedKeys.current = NO_FIELDS;
				const shown = qc.setQueryData<Record<string, string>>(settingsQuery.queryKey, {
					...loaded,
					...Object.fromEntries(changes.map(({ key, value }) => [key, maskSecret(key, value)])),
				});
				// Not `absorb`: equal answers are the same object, which it skips.
				absorbed.current = shown;
				if (shown) merge(parse(shown));
				// The refresh below still needs to know this save.
				own.current = sent;
			}

			// Every settings query, not only getAll: the shell reads the logo and site
			// name through settings.get. Same key as `trpc.settings.pathKey()`.
			const settled = own.current;
			void qc.invalidateQueries({ queryKey: [["settings"]] }).then(() => {
				if (own.current !== settled) return;
				// The answer may not be drawn yet, and this save explains it.
				const refreshed = qc.getQueryData<Record<string, string>>(settingsQuery.queryKey);
				if (refreshed) absorb(refreshed);
				// An equal answer is the same object, so `merge` never saw it. From here on,
				// the old value coming back is someone else's change.
				own.current = null;
			});
			const audience = settingsAudience(
				changes.length > 0 ? changes : wanted,
				Object.fromEntries(values.map((entry) => [entry.key, entry.value])),
			);
			notify.success(saveResultText({ ...latestEffect.current, audience }), { id: SAVED_TOAST_ID });
			return true;
		} catch (error) {
			if (own.current?.isSaved === false) own.current.failedAt = Date.now();
			const failure = saveFailure(error);
			setSaveError(failure);
			if (opts.errorMessage && isMounted.current) {
				notify.error(failure.text, { id: LEGACY_FAILURE });
			}
			return false;
		} finally {
			pressedKeys.current = NO_FIELDS;
			// Drops the conflicts that ended while this save still needed them.
			update({});
			// And what was sent, which can hold a secret.
			mutation.reset();
			setIsSaving(false);
		}
	};
	const latestEffect = useRef(saveEffect);
	const latestRun = useRef(run);
	useEffect(() => {
		latestEffect.current = saveEffect;
		latestRun.current = run;
	});

	/**
	 * False when invalid, failed, or stopped by `changedElsewhere`.
	 *
	 * `first` sends the other part of a two-part save. It runs once this form's values are
	 * taken, checked and compared, before they are sent, and also when this form has nothing
	 * to send. When it resolves to false this form sends nothing; showing why is up to its owner.
	 */
	const save = useCallback(
		({ first }: { first?: () => Promise<boolean> } = {}): Promise<boolean> => {
			running.current ??= latestRun.current(first).finally(() => {
				running.current = null;
			});
			return running.current;
		},
		[],
	);

	/** Back to the saved values, without a toast. */
	const reset = useCallback(() => {
		if (running.current || now.current.saved === null) return;
		own.current = null;
		update({ state: now.current.saved, conflicts: NO_FIELDS });
		clear();
		setSaveError(null);
	}, [clear, update]);

	/** Back to the saved values, with an Undo that ends at the next edit or save. */
	const discard = useCallback(() => {
		const dropped = now.current;
		const { state: typed, saved: base } = dropped;
		if (running.current || typed === null || base === null) return;
		if (same(typed, base)) {
			// Only a failure is left to clear away.
			reset();
			return;
		}
		// Only a failed save: one that worked ends with its refresh, which Undo may come after.
		const sentBefore = own.current?.isSaved === false ? own.current : null;
		endUndo();
		reset();
		removeUndo.current = notify.undo("Changes discarded", () => {
			removeUndo.current = null;
			const { state: current, saved: newest } = now.current;
			if (newest === null || !same(current, newest)) return;
			own.current = sentBefore;
			update(dropped);
			// The toast has no timer, so the saved values may have changed since.
			if (newest !== base) merge(newest);
		});
	}, [endUndo, merge, reset, update]);

	return {
		state,
		setState,
		saved,
		isDirty,
		errors,
		hasErrors: Object.values(errors).some(Boolean),
		visibleErrors,
		errorCount,
		blurError,
		touch,
		isLoading: query.isLoading,
		/** settings.getAll failed with nothing to show: render an error + retry, not a skeleton. */
		isError: query.isError && state === null,
		error: query.error,
		refetch: query.refetch,
		isSaving,
		save,
		saveError,
		changedElsewhere: hasConflict(form),
		discard,
		reset,
	};
}

/** Rejects when `deadline` passes first. The late answer is ignored. */
function before<R>(deadline: number, request: Promise<R>): Promise<R> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new DOMException("The save timed out", "TimeoutError")),
			Math.max(0, deadline - Date.now()),
		);
		request.then(resolve, reject).finally(() => clearTimeout(timer));
	});
}

const changedEntries = (entries: Entries, baseline: Entries): Entries => {
	const old = new Map(baseline.map((entry) => [entry.key, entry.value]));
	return entries.filter((entry) => old.get(entry.key) !== entry.value);
};

/** `changes`, with the rest of a set the server takes only whole. */
function asSet(
	set: readonly SettingKey[] | undefined,
	changes: Entries,
	values: Entries,
	read: Entries,
): Array<Entries[number] & { was?: string }> {
	if (!set || !changes.some(({ key }) => set.includes(key))) return changes;
	const old = new Map(read.map((entry) => [entry.key, entry.value]));
	return values.flatMap((entry) => {
		if (set.includes(entry.key) && !isSecretKey(entry.key)) {
			return [{ ...entry, was: old.get(entry.key) ?? "" }];
		}
		return changes.includes(entry) ? [entry] : [];
	});
}

const isFields = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const field = (form: unknown, key: string): unknown => (isFields(form) ? form[key] : undefined);

/** Equal values, also for lists and objects, which `parse` makes anew each time. */
function same(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	const keys = Object.keys(a);
	return (
		Array.isArray(a) === Array.isArray(b) &&
		keys.length === Object.keys(b).length &&
		keys.every(
			(key) =>
				key in b && same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
		)
	);
}

function editedFields(current: unknown, base: unknown): string[] {
	if (!isFields(current)) return [];
	return Object.keys(current).filter((key) => !same(current[key], field(base, key)));
}

const blankFields = (state: unknown): string[] =>
	isFields(state)
		? Object.keys(state).filter((key) => {
				const value = state[key];
				return typeof value === "string" && value.trim() === "";
			})
		: [];

const withoutNames = (errors: Record<string, string>, names: ReadonlySet<string>) =>
	names.size === 0
		? errors
		: Object.fromEntries(Object.entries(errors).filter(([name]) => !names.has(name)));

/** `form` with the named fields taken from `source`. */
function withFields<T>(form: T, source: T, names: ReadonlySet<string>): T {
	if (names.size === 0 || !isFields(form)) return form;
	const out: Record<string, unknown> = { ...form };
	for (const name of names) out[name] = field(source, name);
	return out as T;
}

/** The conflict ends when both sides hold the same value. `among` looks at those fields only. */
const hasConflict = <T>(
	{ state, saved, conflicts }: Snapshot<T>,
	among: ReadonlySet<string> = conflicts,
): boolean =>
	[...conflicts].some((key) => among.has(key) && !same(field(state, key), field(saved, key)));

/** `next` with the named fields taken from `current`. */
function keepFields<T>(current: T, base: T, next: T, names: Iterable<string>): T {
	if (!isFields(current) || !isFields(next)) return same(current, base) ? next : current;
	const out: Record<string, unknown> = { ...(next as Record<string, unknown>) };
	for (const name of names) out[name] = current[name];
	return same(out, current) ? current : (out as T);
}

/**
 * Re-seed from fresh server data without losing unsaved edits: each field the
 * admin changed (differs from the old baseline) keeps its value, every other
 * field takes the server's. A clean form simply becomes `next`.
 */
const rebase = <T>(current: T, base: T, next: T): T =>
	keepFields(current, base, next, editedFields(current, base));
