"use client";

import { socialBrands } from "@linkden/ui/social-brands";
import type { SocialNetworkUpdate, SocialSlug } from "@linkden/validators/social";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type SaveFailure, saveFailure } from "@/components/admin/settings/mutation-error";
import type { Move } from "@/components/admin/social/network-row";
import { addressError, tidyAddress } from "@/components/admin/social/social-url";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useVisibleErrors } from "@/hooks/use-visible-errors";
import { notify, SAVED_TOAST_ID } from "@/lib/notify";
import { before, SAVE_TIMEOUT_MS, saveResultText } from "@/lib/save-result";
import { trpc } from "@/utils/trpc";

// ─── The list ────────────────────────────────────────────────────────────────

/** One network, in page order. */
export interface SocialRow {
	slug: SocialSlug;
	url: string;
	isActive: boolean;
}

/** A row on screen. A removed one keeps its place until the save, so Undo knows where it goes. */
export interface SocialDraft extends SocialRow {
	isRemoved?: boolean;
}

const BRANDS = new Map(socialBrands.map((brand) => [brand.slug, brand]));

/** The order of the list counts as one field of its own. */
export const ORDER = "order";
const PARTS = ["url", "isActive"] as const;

/** The address and the switch of a network are two fields: `github.url` and `github.isActive`. */
const partsOf = (slug: string) => PARTS.map((part) => `${slug}.${part}`);

/** The rows the person sees. */
export const listed = (rows: readonly SocialDraft[]) => rows.filter((row) => !row.isRemoved);

/** `social.list` in the order of the page. Networks this version doesn't know are left out. */
export function toRows(
	list: ReadonlyArray<{ slug: string; url: string; isActive: boolean; addedAt: string | Date }>,
): SocialRow[] {
	const time = (value: string | Date) => new Date(value).getTime();
	return [...list]
		.sort((a, b) => time(a.addedAt) - time(b.addedAt) || (a.slug < b.slug ? -1 : 1))
		.flatMap(({ slug, url, isActive }) => {
			const brand = BRANDS.get(slug as SocialSlug);
			return brand ? [{ slug: brand.slug, url, isActive }] : [];
		});
}

/** The value of one field; undefined when the network isn't listed. */
function readField(rows: readonly SocialDraft[], field: string): string | boolean | undefined {
	const row = rows.find((r) => !r.isRemoved && partsOf(r.slug).includes(field));
	return row && (field.endsWith(".url") ? row.url : row.isActive);
}

/** True when the order was changed by hand. A network added at the end doesn't change it. */
function isMoved(rows: readonly SocialDraft[], base: readonly SocialRow[]): boolean {
	const here = listed(rows).map((row) => row.slug);
	const there = base.map((row) => row.slug);
	const expected = [
		...there.filter((slug) => here.includes(slug)),
		...here.filter((slug) => !there.includes(slug)),
	];
	return here.some((slug, index) => slug !== expected[index]);
}

/** The fields that differ from `base`. Adding or removing a network edits both of its fields. */
export function editedFields(rows: readonly SocialDraft[], base: readonly SocialRow[]): string[] {
	const slugs = new Set([...listed(rows), ...base].map((row) => row.slug));
	const fields = [...slugs]
		.flatMap(partsOf)
		.filter((field) => readField(rows, field) !== readField(base, field));
	return isMoved(rows, base) ? [...fields, ORDER] : fields;
}

/**
 * The order of `next`, then what is only listed here. A network that was removed
 * here goes back beside its old neighbour, so Undo still knows its place.
 */
function mergedOrder(rows: readonly SocialDraft[], next: readonly SocialRow[]): SocialSlug[] {
	const order = next.map((row) => row.slug);
	rows.forEach(({ slug, isRemoved }, index) => {
		if (order.includes(slug)) return;
		const before = rows.slice(0, index).reverse();
		const neighbour = before.find((row) => order.includes(row.slug));
		if (!isRemoved) order.push(slug);
		else order.splice(neighbour ? order.indexOf(neighbour.slug) + 1 : 0, 0, slug);
	});
	return order;
}

/** `next` from the server with the fields in `mine` kept as they are on screen. */
export function mergeRows(
	rows: readonly SocialDraft[],
	next: readonly SocialRow[],
	mine: ReadonlySet<string>,
): SocialDraft[] {
	const here = new Map(rows.map((row) => [row.slug, row]));
	const there = new Map(next.map((row) => [row.slug, row]));
	const order = mine.has(ORDER)
		? new Set([...rows, ...next].map((row) => row.slug))
		: mergedOrder(rows, next);
	return [...order].flatMap((slug): SocialDraft[] => {
		const row = here.get(slug);
		const theirs = there.get(slug);
		if (!row) return theirs ? [theirs] : [];
		if (!partsOf(slug).some((field) => mine.has(field))) {
			if (theirs) return [theirs];
			return row.isRemoved ? [row] : [];
		}
		if (row.isRemoved || !theirs) return [row];
		return [
			{
				slug,
				url: mine.has(`${slug}.url`) ? row.url : theirs.url,
				isActive: mine.has(`${slug}.isActive`) ? row.isActive : theirs.isActive,
			},
		];
	});
}

/** The `social.updateBulk` request: removed and changed networks, and the order after a move or an add. */
export function socialUpdate(rows: readonly SocialDraft[], saved: readonly SocialRow[]) {
	const shown = listed(rows);
	const before = new Map(saved.map((row) => [row.slug, row]));
	const kept = new Set(shown.map((row) => row.slug));
	const changes: SocialNetworkUpdate[] = [
		...saved
			.filter((row) => !kept.has(row.slug))
			.map((row) => ({ slug: row.slug, url: "", isActive: false })),
		...shown
			.filter((row) => {
				const old = before.get(row.slug);
				return old?.url !== row.url || old.isActive !== row.isActive;
			})
			.map(({ slug, url, isActive }) => ({ slug, url, isActive })),
	];
	const isAdded = shown.some((row) => !before.has(row.slug));
	return isAdded || isMoved(rows, saved)
		? { changes, order: shown.map((row) => row.slug) }
		: { changes };
}

export function patchRow(
	rows: readonly SocialDraft[],
	slug: SocialSlug,
	patch: Partial<Omit<SocialDraft, "slug">>,
): SocialDraft[] {
	return rows.map((row) => (row.slug === slug ? { ...row, ...patch } : row));
}

/** Puts a network last, also one that was removed before. */
export const addRow = (rows: readonly SocialDraft[], slug: SocialSlug, url: string) => [
	...rows.filter((row) => row.slug !== slug),
	{ slug, url, isActive: true },
];

/**
 * Moves a network among the rows on screen. A removed one stays at its number in the list,
 * so moving a row away and back changes nothing, and Undo puts the network where it was.
 */
export function moveRow(
	rows: readonly SocialDraft[],
	slug: SocialSlug,
	move: Move,
): readonly SocialDraft[] {
	const shown = listed(rows);
	const from = shown.findIndex((row) => row.slug === slug);
	const row = shown[from];
	const to = { top: 0, up: from - 1, down: from + 1, bottom: shown.length - 1 }[move];
	const neighbour = shown[to];
	if (!row || !neighbour || neighbour === row) return rows;
	const order = shown.filter((other) => other !== row);
	order.splice(to, 0, row);
	let next = 0;
	return rows.map((old) => (old.isRemoved ? old : (order[next++] ?? old)));
}

/**
 * Slug → message, in list order. An address that is still as it was saved has no
 * error, so one that was saved before a rule was added never holds up a save.
 */
export function rowErrors(
	rows: readonly SocialDraft[],
	saved: readonly SocialRow[] = [],
): Record<string, string> {
	const before = new Map(saved.map((row) => [row.slug, row.url]));
	return Object.fromEntries(
		listed(rows).flatMap(({ slug, url }) => {
			const brand = BRANDS.get(slug);
			if (!brand || (url && url === before.get(slug))) return [];
			const error = url.trim()
				? addressError(url, brand)
				: `Add your ${brand.name} link, or remove ${brand.name}.`;
			return error ? [[slug, error]] : [];
		}),
	);
}

function tidyRows(rows: readonly SocialDraft[]): readonly SocialDraft[] {
	const tidied = rows.map((row) => {
		const url = tidyAddress(row.url, BRANDS.get(row.slug)?.urlTemplate ?? "{}", row.slug);
		return url === row.url ? row : { ...row, url };
	});
	return tidied.some((row, index) => row !== rows[index]) ? tidied : rows;
}

// ─── The form ────────────────────────────────────────────────────────────────

interface Snapshot {
	rows: readonly SocialDraft[] | null;
	/** What the list is compared with: the last load, moved on by each save. */
	saved: readonly SocialRow[] | null;
	/** Edited fields that also changed on the server. */
	conflicts: ReadonlySet<string>;
}

const NOTHING: ReadonlySet<string> = new Set();

const hasConflict = ({ rows, saved, conflicts }: Snapshot) =>
	rows !== null &&
	saved !== null &&
	[...conflicts].some((field) => readField(rows, field) !== readField(saved, field));

/**
 * The social links as one form. `social.updateBulk` is not a setting, so it can't use
 * `useSettingsForm`; it follows the same rules. A refresh never replaces an edited field,
 * and a save reads the newest list first.
 */
export function useSocialForm({ root }: { root: RefObject<HTMLElement | null> }) {
	const qc = useQueryClient();
	const query = useQuery(trpc.social.list.queryOptions());
	const saveContext = useRef<{ deadline?: number }>({});
	const mutation = useMutation(
		trpc.social.updateBulk.mutationOptions({ trpc: { context: saveContext.current } }),
	);
	const saveEffect = useSaveEffect();

	// The ref is the truth, so a save sees what was typed while it waited.
	const [form, setForm] = useState<Snapshot>({ rows: null, saved: null, conflicts: NOTHING });
	const now = useRef(form);
	/** The fields of the save under way. They keep what is on screen, also when that is the old value. */
	const pressedFields = useRef<ReadonlySet<string>>(NOTHING);
	const update = useCallback((patch: Partial<Snapshot>) => {
		const next = { ...now.current, ...patch };
		// A conflict ends for good when both sides hold the same value. The running save still
		// needs those of its own fields, because it compares the values at the press.
		const open = [...next.conflicts].filter(
			(field) =>
				pressedFields.current.has(field) ||
				readField(next.rows ?? [], field) !== readField(next.saved ?? [], field),
		);
		now.current = { ...next, conflicts: new Set(open) };
		setForm(now.current);
	}, []);
	const { rows, saved } = form;

	/** The last list sent, and whether an answer came. Seeing it on the server is not someone else's change. */
	const own = useRef<{
		sent: readonly SocialDraft[];
		replaced: readonly SocialRow[];
		isSaved: boolean;
		/** When it failed. The first load after that shows whether it arrived. */
		failedAt?: number;
	} | null>(null);

	/** Conflicts with a newer value that came after the bar last showed the 4.14 text. */
	const unseen = useRef(new Set<string>());

	/** Moves the list on to newer saved values. Edits stay, and are marked where both sides changed. */
	const merge = useCallback(
		(next: readonly SocialRow[]) => {
			const { rows: current, saved: base, conflicts } = now.current;
			if (current === null || base === null) {
				update({ rows: next, saved: next });
				return;
			}
			const last = own.current;
			const mine = new Set([
				...editedFields(current, base),
				...pressedFields.current,
				// A failed save may still have arrived, so its fields still count as edited.
				...(last && !last.isSaved ? editedFields(last.sent, last.replaced) : []),
			]);
			const found = new Set(conflicts);
			for (const field of mine) {
				// The last order wins (SPEC 4.14).
				if (field === ORDER) continue;
				const theirs = readField(next, field);
				if (theirs === readField(base, field)) continue;
				if (last && theirs === readField(last.sent, field)) continue;
				if (last?.isSaved && theirs === readField(last.replaced, field)) continue;
				found.add(field);
				unseen.current.add(field);
			}
			if (last?.isSaved) own.current = null;
			update({ rows: mergeRows(current, next, mine), saved: next, conflicts: found });
		},
		[update],
	);

	/** The answer already worked into the form, so its query result is not applied twice. */
	const absorbed = useRef<unknown>(undefined);
	const absorb = useCallback(
		(list: Parameters<typeof toRows>[0]) => {
			if (absorbed.current === list) return;
			absorbed.current = list;
			merge(toRows(list));
		},
		[merge],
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
	const [saveError, setSaveError] = useState<SaveFailure | null>(null);
	// A running save can still change the saved values, so typing the old ones back is not clean.
	const isDirty =
		rows !== null && saved !== null && (isSaving || editedFields(rows, saved).length > 0);
	useUnsavedChanges(isDirty, isSaving);

	const { visibleErrors, errorCount, blurError, touch, check, clear } = useVisibleErrors(
		// Judged as it will be saved, so an error goes once "@ada@mastodon.social" is typed in full.
		useMemo(() => rowErrors(tidyRows(rows ?? []), saved ?? []), [rows, saved]),
		{ empty: rows?.filter((row) => row.url.trim() === "").map((row) => row.slug), root },
	);

	// A conflict is seen once the bar shows the 4.14 text in place of "Unsaved changes". An error
	// count, a failure or a running save keeps that place.
	useEffect(() => {
		if (isSaving || saveError !== null || errorCount > 0) return;
		for (const field of form.conflicts) unseen.current.delete(field);
	});

	/** What takes away the "removed" toast of each network, and the one after Discard. */
	const removals = useRef(new Map<SocialSlug, () => void>());
	const discardUndo = useRef<(() => void) | null>(null);
	const endDiscardUndo = useCallback(() => {
		discardUndo.current?.();
		discardUndo.current = null;
	}, []);
	const endRemoval = useCallback((slug: SocialSlug) => {
		removals.current.get(slug)?.();
		removals.current.delete(slug);
	}, []);
	const endAllRemovals = useCallback(() => {
		for (const end of removals.current.values()) end();
		removals.current.clear();
	}, []);

	const isMounted = useRef(false);
	useEffect(() => {
		isMounted.current = true;
		return () => {
			isMounted.current = false;
			endAllRemovals();
			endDiscardUndo();
		};
	}, [endAllRemovals, endDiscardUndo]);

	/** Says what a move or an add did, until the next edit. */
	const [said, setSaid] = useState<string | null>(null);

	const edit = (change: (rows: readonly SocialDraft[]) => readonly SocialDraft[]) => {
		const { rows: current } = now.current;
		if (current === null) return;
		const next = change(current);
		if (next === current) return;
		endDiscardUndo();
		setSaid(null);
		update({ rows: next });
	};

	const setUrl = (slug: SocialSlug, url: string) => edit((all) => patchRow(all, slug, { url }));
	const setActive = (slug: SocialSlug, isActive: boolean) =>
		edit((all) => patchRow(all, slug, { isActive }));
	const add = (slug: SocialSlug, url: string) => {
		endRemoval(slug);
		// A load listed it while the dialog was open. That is a change from somewhere else.
		const isListed = listed(now.current.rows ?? []).some((row) => row.slug === slug);
		edit((all) => addRow(all, slug, url));
		if (!isListed) return;
		for (const field of partsOf(slug)) unseen.current.add(field);
		update({ conflicts: new Set([...now.current.conflicts, ...partsOf(slug)]) });
	};
	/** Call once the dialog has closed: until then the page behind it is hidden from screen readers. */
	const sayAdded = (slug: SocialSlug) => {
		const shown = listed(now.current.rows ?? []);
		const place = shown.findIndex((row) => row.slug === slug) + 1;
		if (place === 0) return;
		const name = BRANDS.get(slug)?.name;
		setSaid(`${name} added at position ${place} of ${shown.length}. Not saved yet.`);
	};
	const move = (slug: SocialSlug, to: Move) => {
		edit((all) => moveRow(all, slug, to));
		const shown = listed(now.current.rows ?? []);
		const place = shown.findIndex((row) => row.slug === slug) + 1;
		setSaid(`${BRANDS.get(slug)?.name} moved to position ${place} of ${shown.length}.`);
	};
	const remove = (slug: SocialSlug) => {
		edit((all) => patchRow(all, slug, { isRemoved: true }));
		const end = notify.undo(`${BRANDS.get(slug)?.name} removed`, () => {
			removals.current.delete(slug);
			edit((all) => patchRow(all, slug, { isRemoved: false }));
		});
		removals.current.set(slug, end);
	};
	const leave = (slug: SocialSlug) => {
		edit(tidyRows);
		setSaid(null);
		touch(slug, `${BRANDS.get(slug)?.name} link`);
	};

	const run = async (): Promise<boolean> => {
		if (now.current.rows === null || now.current.saved === null) return false;
		edit(tidyRows);
		endDiscardUndo();
		const isRetry = saveError !== null;
		setSaveError(null);

		const pressed = now.current.rows;
		const base = now.current.saved;
		if (!check(rowErrors(pressed, base))) return false;

		// A failed save may still have arrived, so its fields are compared again too.
		const unsettled = own.current && !own.current.isSaved ? own.current : null;
		const fields = new Set([
			...editedFields(pressed, base),
			...(unsettled ? editedFields(unsettled.sent, unsettled.replaced) : []),
		]);
		// Try again reads the list first, also when nothing differs: only the server knows what is saved.
		if (fields.size === 0 && !isRetry) return true;

		const deadline = Date.now() + SAVE_TIMEOUT_MS;
		saveContext.current.deadline = deadline;
		setIsSaving(true);
		pressedFields.current = fields;
		const list = trpc.social.list.queryOptions();
		const read = { queryKey: list.queryKey, exact: true };
		/** A refresh that came in but is not drawn yet. */
		const absorbLatest = () => {
			const latest = qc.getQueryData(list.queryKey);
			if (latest) absorb(latest);
		};
		try {
			await qc.cancelQueries(read);
			await before(
				deadline,
				// The save bar says a failed read.
				qc.fetchQuery({ ...list, staleTime: 0, retry: false, meta: { skipErrorToast: true } }),
			).catch((error) => {
				// Drops an answer that comes too late.
				void qc.cancelQueries(read);
				throw error;
			});
			// The person chose to leave without saving.
			if (!isMounted.current) return false;
			absorbLatest();
			// That load has shown whether the failed save arrived.
			if (unsettled) own.current = null;
			const newest = now.current.saved ?? base;
			// Someone else's newer value that nobody was told about yet: under this save, or under
			// what was typed since.
			const shown = now.current.rows ?? pressed;
			const isUntold = [...now.current.conflicts].some((field) => {
				if (!unseen.current.has(field)) return false;
				const theirs = readField(newest, field);
				return (
					(fields.has(field) && readField(pressed, field) !== theirs) ||
					readField(shown, field) !== theirs
				);
			});
			if (isUntold) return false;

			const sent = mergeRows(pressed, newest, fields);
			const request = socialUpdate(sent, newest);
			// Nothing left when an earlier try did arrive: that counts as saved.
			if (request.changes.length > 0 || request.order) {
				own.current = { sent, replaced: newest, isSaved: false };
				await before(deadline, mutation.mutateAsync(request));
				absorbLatest();
				own.current = { sent, replaced: newest, isSaved: true };
			} else own.current = null;

			// Only what was sent is saved: anything changed meanwhile stays, unsaved.
			const latest = now.current.saved ?? newest;
			const written = listed(mergeRows(sent, latest, new Set(editedFields(sent, newest))));
			const isKept = (row: SocialDraft) =>
				!row.isRemoved || written.some((other) => other.slug === row.slug);
			for (const slug of [...removals.current.keys()]) {
				if (!written.some((row) => row.slug === slug)) endRemoval(slug);
			}
			const current = (now.current.rows ?? []).filter(isKept);
			update({
				rows: current,
				saved: written,
				// A field that was not sent keeps its warning.
				conflicts: new Set(
					[...now.current.conflicts].filter(
						(field) =>
							!fields.has(field) && readField(current, field) !== readField(written, field),
					),
				),
			});
			if (editedFields(current, written).length === 0) clear();
			const done = own.current;
			void qc.invalidateQueries({ queryKey: list.queryKey }).then(() => {
				if (own.current !== done) return;
				// The answer may not be drawn yet, and this save explains it.
				absorbLatest();
				// An equal answer is the same object, so `merge` never saw it. From here on, the old
				// value coming back is someone else's change.
				own.current = null;
			});
			notify.success(saveResultText({ ...latestEffect.current, audience: "visitors" }), {
				id: SAVED_TOAST_ID,
			});
			return true;
		} catch (error) {
			if (own.current?.isSaved === false) own.current.failedAt = Date.now();
			setSaveError(saveFailure(error));
			return false;
		} finally {
			pressedFields.current = NOTHING;
			// Drops the conflicts that ended while this save still needed them.
			update({});
			setIsSaving(false);
		}
	};
	const latestEffect = useRef(saveEffect);
	useEffect(() => {
		latestEffect.current = saveEffect;
	});

	/** False when invalid, failed, or stopped by `changedElsewhere`. */
	const save = (): Promise<boolean> => {
		running.current ??= run().finally(() => {
			running.current = null;
		});
		return running.current;
	};

	/** Back to the saved list, with an Undo that ends at the next edit or save. */
	const discard = () => {
		const dropped = now.current;
		const { rows: typed, saved: base } = dropped;
		if (running.current || typed === null || base === null) return;
		// Only a failed save: one that worked ends with its refresh, which Undo may come after.
		const sentBefore = own.current?.isSaved === false ? own.current : null;
		endDiscardUndo();
		endAllRemovals();
		own.current = null;
		update({ rows: base, conflicts: NOTHING });
		clear();
		setSaid(null);
		setSaveError(null);
		// Only a failure was left to clear away.
		if (editedFields(typed, base).length === 0) return;
		discardUndo.current = notify.undo("Changes discarded", () => {
			discardUndo.current = null;
			const { saved: newest } = now.current;
			own.current = sentBefore;
			update(dropped);
			// The toast has no timer, so the saved list may have changed since.
			if (newest && newest !== base) merge(newest);
		});
	};

	return {
		/** The rows on screen, in page order; null until they are loaded. */
		rows: useMemo(() => (rows ? listed(rows) : null), [rows]),
		saved,
		setUrl,
		setActive,
		add,
		sayAdded,
		move,
		remove,
		/** Call when the person leaves a network's field. */
		leave,
		errors: visibleErrors,
		isError: query.isError && rows === null,
		refetch: query.refetch,
		bar: {
			isDirty,
			isSaving,
			errorCount,
			saveError,
			changedElsewhere: hasConflict(form),
			announce: said ?? blurError,
			onSave: save,
			onDiscard: discard,
		},
	};
}
