"use client";

import { vcardDataSchema } from "@linkden/validators/vcard";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { mergedLinks } from "@/components/admin/builder/block-edit-state";
import { LoadError } from "@/components/admin/load-error";
import { SectionLabel } from "@/components/admin/section-header";
import { LoadingRegion } from "@/components/admin/skeleton-rows";
import {
	DateTimeInput,
	dayError,
	UNFINISHED_DATE,
} from "@/components/admin/wallet/date-time-input";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useVisibleErrors } from "@/hooks/use-visible-errors";
import { before, SAVE_TIMEOUT_MS } from "@/lib/save-result";
import { normalizeUrl, schemaErrors } from "@/lib/validate";
import { trpc } from "@/utils/trpc";
import { FieldGroup } from "./field-group";
import { type SaveFailure, saveFailure } from "./mutation-error";
import { SwitchRow } from "./switch-row";

const TEXT_FIELDS = [
	"fullName",
	"nickname",
	"birthday",
	"photo",
	"org",
	"title",
	"department",
	"email",
	"workEmail",
	"phone",
	"workPhone",
	"address",
] as const;
type TextField = (typeof TEXT_FIELDS)[number];

interface CardLink {
	label: string;
	url: string;
}

/** The switch and every field, blank where nothing is saved. */
export type ContactCard = { enabled: boolean; urls: CardLink[] } & Record<TextField, string>;

const MAX_LINKS = 20;

interface CardConfig {
	enabled: boolean;
	data?: Partial<Record<TextField, string>> & {
		urls?: Array<{ label?: string; url?: string }>;
	};
}

function toCard({ enabled, data = {} }: CardConfig): ContactCard {
	const texts = Object.fromEntries(TEXT_FIELDS.map((name) => [name, data[name] ?? ""]));
	return {
		...(texts as Record<TextField, string>),
		enabled,
		urls: (data.urls ?? []).map((link) => ({ label: link.label ?? "", url: link.url ?? "" })),
	};
}

/**
 * What a save sends. With the card off, only the switch: a hidden value could be
 * refused, and nobody would see why.
 */
function toRequest({ enabled, urls, ...texts }: ContactCard) {
	if (!enabled) return { enabled };
	const filled = Object.fromEntries(Object.entries(texts).filter(([, value]) => value !== ""));
	return { enabled, data: { ...filled, urls: urls.length > 0 ? urls : undefined } };
}

const tidy = (card: ContactCard): ContactCard => ({
	...card,
	photo: normalizeUrl(card.photo),
	urls: card.urls.map((link) => ({ ...link, url: normalizeUrl(link.url) })),
});

/** Field → message, in page order. Nothing to fix while the card is off. */
function cardErrors(
	{ enabled, ...data }: ContactCard,
	saved: ContactCard | null,
): Record<string, string> {
	if (!enabled) return {};
	const errors = schemaErrors(vcardDataSchema, data);
	const day = dayError(data.birthday, saved?.birthday);
	if (day) errors.birthday = day;
	const names = [...TEXT_FIELDS, ...data.urls.flatMap((_, i) => [`urls.${i}.label`, linkName(i)])];
	return Object.fromEntries(names.flatMap((name) => (errors[name] ? [[name, errors[name]]] : [])));
}

const linkName = (index: number) => `urls.${index}.url`;

type Field = keyof ContactCard;
const FIELDS: readonly Field[] = ["enabled", ...TEXT_FIELDS, "urls"];
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const editedFields = (card: ContactCard, base: ContactCard) =>
	FIELDS.filter((name) => !same(card[name], base[name]));
/**
 * Where each saved link is in this page's list. Links added here may stand between them, and
 * their order is the same. Null when one is gone.
 */
function placesOf(base: CardLink[], mine: CardLink[]): number[] | null {
	const places: number[] = [];
	for (const row of base) {
		const from = (places.at(-1) ?? -1) + 1;
		const find = (isRow: (link: CardLink) => boolean) =>
			mine.findIndex((link, index) => index >= from && isRow(link));
		let place = find((link) => same(link, row));
		if (place < 0) {
			// Edited here: its label or its address is still the saved one. A blank one proves nothing.
			place = find((link) =>
				(["label", "url"] as const).some((part) => link[part] !== "" && link[part] === row[part]),
			);
		}
		if (place < 0) return null;
		places.push(place);
	}
	return places;
}

/**
 * This page's links over newer ones: only the labels and addresses edited here. All of `mine`
 * also when a failed save left nothing but the old list typed back. Every row here keeps its
 * place, because one of them may have focus: links added elsewhere come last.
 * `isClash`: something was changed on both sides.
 */
function linksOver(base: CardLink[], mine: CardLink[], theirs: CardLink[]) {
	const whole = { urls: mine, isClash: !same(mine, theirs) };
	const places = same(mine, base) ? null : placesOf(base, mine);
	if (!places) return whole;
	const added = mine.filter((_, index) => !places.includes(index));
	// `mergedLinks` wants the saved links first.
	const sorted = [...places.map((place) => mine[place] as CardLink), ...added];
	const merged = mergedLinks(base, sorted, theirs);
	if (merged === sorted) return whole;
	const others = merged.slice(base.length).filter((link) => !added.some((own) => same(own, link)));
	const kept = merged.slice(0, base.length);
	return {
		urls: [...mine.map((link, index) => kept[places.indexOf(index)] ?? link), ...others],
		// Each label and address counts by itself: the same links either way round means that none
		// of them was changed on both sides.
		isClash: !same(kept, mergedLinks(base, theirs, sorted).slice(0, base.length)),
	};
}
const pick = (card: ContactCard, names: Iterable<Field>): Partial<ContactCard> =>
	Object.fromEntries([...names].map((name) => [name, card[name]]));

interface Snapshot {
	card: ContactCard | null;
	/** What the card is compared with: the last load, moved on by each save. */
	saved: ContactCard | null;
	/** Edited fields that also changed on the server. One leaves when both sides hold the same value. */
	conflicts: ReadonlySet<Field>;
	/** What was typed before the card was switched off, for when it is switched on again. */
	putAway: Partial<ContactCard>;
}

const NO_FIELDS: ReadonlySet<Field> = new Set();

/** A conflict that shows now. `among` looks at those fields only. */
const hasConflict = (
	{ card, saved, conflicts }: Snapshot,
	among: ReadonlySet<Field> = conflicts,
): boolean => [...conflicts].some((name) => among.has(name) && !same(card?.[name], saved?.[name]));

interface LastRequest {
	sent: ContactCard;
	replaced: ContactCard;
	isSaved: boolean;
	/** When it failed. The first load after that shows whether it arrived. */
	failedAt?: number;
}

/** What a failed request carried still counts as edited. Not the details of a card that is off now. */
const unsettledFields = (card: ContactCard, last: LastRequest | null): Field[] =>
	last && !last.isSaved
		? editedFields(last.sent, last.replaced).filter((name) => name === "enabled" || card.enabled)
		: [];

/**
 * The contact card's half of Branding. It has a request of its own, and otherwise
 * follows the rules of `useSettingsForm`: a refresh never replaces an edited field,
 * and a save reads the newest card first. The page shows the result.
 */
export function useVCardForm({
	root,
	onEdit,
	isBarBusy,
}: {
	root?: RefObject<HTMLElement | null>;
	/** Runs on every change the person makes. */
	onEdit?: () => void;
	/** The bar shows a save, a failure or an error count of the rest, so nobody reads the 4.14 text. */
	isBarBusy?: RefObject<boolean>;
}) {
	const qc = useQueryClient();
	const query = useQuery(trpc.vcard.getConfig.queryOptions());
	const saveContext = useRef<{ deadline?: number }>({});
	const mutation = useMutation(
		trpc.vcard.updateConfig.mutationOptions({ trpc: { context: saveContext.current } }),
	);

	// The ref is the truth, so a save sees what was typed while it waited.
	const [form, setForm] = useState<Snapshot>({
		card: null,
		saved: null,
		conflicts: NO_FIELDS,
		putAway: {},
	});
	const now = useRef(form);
	/** The fields of the save under way. They keep what is on screen, also when that is the old value. */
	const pressedKeys = useRef<ReadonlySet<Field>>(NO_FIELDS);
	const update = useCallback((patch: Partial<Snapshot>) => {
		const next = { ...now.current, ...patch };
		const ours = { ...next.card, ...next.putAway };
		const open = [...next.conflicts].filter(
			(name) => pressedKeys.current.has(name) || !same(ours[name], next.saved?.[name]),
		);
		now.current = { ...next, conflicts: new Set(open) };
		setForm(now.current);
	}, []);
	const { card, saved } = form;

	/** Seeing what it carried on the server is not someone else's change. */
	const own = useRef<LastRequest | null>(null);
	/** Conflicts with a newer value that came after the bar last showed the 4.14 text. */
	const unseen = useRef(new Set<Field>());
	const absorbed = useRef<unknown>(undefined);

	/** Moves the card on to newer saved values. Edits stay, and are marked where both sides changed. */
	const merge = useCallback(
		(next: ContactCard) => {
			const { card: current, saved: base, conflicts, putAway } = now.current;
			if (current === null || base === null) {
				update({ card: next, saved: next });
				return;
			}
			const last = own.current;
			const written = new Set(last ? editedFields(last.sent, last.replaced) : []);
			const mine = new Set([
				...editedFields(current, base),
				...pressedKeys.current,
				...unsettledFields(current, last),
			]);
			// Switched off elsewhere under edited details: a conflict of the switch, or they would
			// go out of sight and could not be sent.
			if (current.enabled && !next.enabled && mine.size > 0) mine.add("enabled");
			const found = new Set(conflicts);
			const typed = { ...current, ...putAway };
			let { urls } = typed;
			// What was put away too: the warning shows once these details are back.
			for (const name of new Set([...mine, ...(Object.keys(putAway) as Field[])])) {
				if (same(next[name], base[name])) continue;
				// Only of a field that was written: `sent` holds the whole card.
				if (last && written.has(name)) {
					if (same(next[name], last.sent[name])) continue;
					if (last.isSaved && same(next[name], last.replaced[name])) continue;
				}
				if (name === "urls") {
					const over = linksOver(base.urls, typed.urls, next.urls);
					urls = over.urls;
					if (!over.isClash) continue;
				}
				found.add(name);
				unseen.current.add(name);
			}
			if (last?.isSaved) own.current = null;
			const back = "urls" in putAway ? { ...putAway, urls } : putAway;
			const merged = { ...next, ...pick("urls" in putAway ? current : { ...current, urls }, mine) };
			// Switched on elsewhere: what was put away comes back, as it does with the switch here.
			const isBack = merged.enabled && !current.enabled;
			update({
				card: isBack ? { ...merged, ...back } : merged,
				saved: next,
				conflicts: found,
				putAway: isBack ? {} : back,
			});
		},
		[update],
	);
	const absorb = useCallback(
		(config: CardConfig) => {
			if (absorbed.current === config) return;
			absorbed.current = config;
			merge(toCard(config));
		},
		[merge],
	);
	const running = useRef<Promise<boolean> | null>(null);
	const { data: loaded, dataUpdatedAt: loadedAt } = query;
	/** Once a load has answered after a failed save, its fields are compared as usual again. */
	const settleFailure = useCallback((answeredAt = 0) => {
		const failedAt = own.current?.failedAt;
		if (failedAt && answeredAt > failedAt && !running.current) own.current = null;
	}, []);
	useEffect(() => {
		if (loaded) absorb(loaded);
		// Also when the answer equals the last one, which `absorb` skips.
		settleFailure(loadedAt);
	}, [loaded, loadedAt, absorb, settleFailure]);

	const [isSaving, setIsSaving] = useState(false);
	const [saveError, setSaveError] = useState<SaveFailure | null>(null);
	const isDirty = card !== null && saved !== null && (isSaving || !same(card, saved));
	/** Details that a save leaves out, because the card is off. */
	const hasHeld =
		card !== null &&
		saved !== null &&
		!card.enabled &&
		(Object.keys(form.putAway) as Field[]).some((name) => !same(form.putAway[name], saved[name]));
	useUnsavedChanges(isDirty || hasHeld, isSaving);

	const { visibleErrors, errorCount, blurError, touch, check, clear, forget } = useVisibleErrors(
		// Tidied, as a save checks it: an address without https:// is not wrong.
		card ? cardErrors(tidy(card), saved) : {},
		{ empty: card ? TEXT_FIELDS.filter((name) => card[name].trim() === "") : [], root },
	);

	// A conflict is seen once the bar shows the 4.14 text for it, as in `useSettingsForm`.
	const isMounted = useRef(false);
	useEffect(() => {
		if (isBarBusy?.current || isSaving || saveError !== null || errorCount > 0) return;
		for (const name of form.conflicts) {
			if (!same(form.card?.[name], form.saved?.[name])) unseen.current.delete(name);
		}
	});
	useEffect(() => {
		isMounted.current = true;
		return () => {
			isMounted.current = false;
		};
	}, []);

	const change = (patch: Partial<ContactCard>) => {
		const { card: current } = now.current;
		if (current === null) return;
		onEdit?.();
		update({ card: { ...current, ...patch } });
	};

	const setEnabled = (enabled: boolean) => {
		const { card: current, saved: base } = now.current;
		if (current === null || base === null) return;
		if (enabled) {
			change({ ...now.current.putAway, enabled });
			update({ putAway: {} });
			return;
		}
		// Hidden edits can't stop a save and are not sent. They stay unsaved until the card is on again.
		const edited = editedFields(current, base).filter((name) => name !== "enabled");
		// Half a birthday is not put away: its parts go with the field, so it would come back as none.
		const whole = edited.filter(
			(name) => name !== "birthday" || current.birthday !== UNFINISHED_DATE,
		);
		update({ putAway: pick(current, whole) });
		change({ ...pick(base, edited), enabled });
	};

	/** Shows every error and focuses the first. True when there is none. */
	const validate = (): boolean => {
		const { card: current, saved: base } = now.current;
		if (current === null) return true;
		setSaveError(null);
		const tidied = tidy(current);
		if (!same(tidied, current)) update({ card: tidied });
		return check(cardErrors(tidied, base));
	};

	/** The fields a save of this card sends. */
	const fieldsOf = ({ card: pressed, saved: base }: Snapshot): ReadonlySet<Field> =>
		pressed === null || base === null
			? NO_FIELDS
			: new Set([...editedFields(pressed, base), ...unsettledFields(pressed, own.current)]);
	/** A save has something to send, also when only a failed one is left to settle. */
	const hasWork = () => fieldsOf(now.current).size > 0;
	/**
	 * The card as it is now, for a `save` that starts later. Check it with `validate` first, and
	 * end with `release`.
	 */
	const snapshot = (): Snapshot => {
		pressedKeys.current = fieldsOf(now.current);
		return now.current;
	};
	const release = () => {
		if (running.current) return;
		pressedKeys.current = NO_FIELDS;
		// Drops the conflicts that ended while the save still needed them.
		update({});
	};

	const run = async (at?: Snapshot): Promise<boolean> => {
		if (!at && !validate()) return false;
		const { card: pressed, saved: base } = at ?? now.current;
		if (pressed === null || base === null) return false;
		const unsettled = own.current?.isSaved === false;
		const keys = at ? pressedKeys.current : fieldsOf(now.current);
		if (keys.size === 0) return true;
		pressedKeys.current = keys;

		const deadline = Date.now() + SAVE_TIMEOUT_MS;
		saveContext.current.deadline = deadline;
		setIsSaving(true);
		const options = trpc.vcard.getConfig.queryOptions();
		const read = { queryKey: options.queryKey, exact: true };
		try {
			await qc.cancelQueries(read);
			const fresh = await before(
				deadline,
				qc.fetchQuery({
					...options,
					staleTime: 0,
					retry: false,
					// The save bar says it.
					meta: { skipErrorToast: true },
				}),
			).catch((error) => {
				void qc.cancelQueries(read);
				throw error;
			});
			// The person chose to leave without saving.
			if (!isMounted.current) return false;
			absorb(fresh);
			// That load has shown whether the failed save arrived.
			if (unsettled) own.current = null;
			const newest = now.current.saved ?? base;
			/** Someone else's newer value of a field this save sends, and nobody was told yet. */
			const isStale = [...now.current.conflicts].some(
				(name) => unseen.current.has(name) && keys.has(name) && !same(pressed[name], newest[name]),
			);
			if (isStale || hasConflict(now.current, unseen.current)) return false;
			// Switched off elsewhere, and here as well since the press.
			if (pressed.enabled && !newest.enabled && !keys.has("enabled")) return false;

			const sent = { ...newest, ...pick(pressed, keys) };
			if (keys.has("urls") && !same(newest.urls, base.urls)) {
				sent.urls = linksOver(base.urls, pressed.urls, newest.urls).urls;
			}
			if (!same(sent, newest)) {
				own.current = { sent, replaced: newest, isSaved: false };
				await before(deadline, mutation.mutateAsync(toRequest(sent)));
				own.current = { sent, replaced: newest, isSaved: true };
			} else own.current = null;
			// Only what was sent is saved: anything typed meanwhile stays, unsaved. A field that was
			// not sent, such as a detail that is put away, keeps its warning.
			const { conflicts, putAway } = now.current;
			update({
				saved: sent,
				conflicts: new Set([...conflicts].filter((name) => name in putAway || !keys.has(name))),
			});
			if (same(now.current.card, sent)) clear();
			const settled = own.current;
			void qc.invalidateQueries({ queryKey: options.queryKey }).then(() => {
				if (own.current !== settled) return;
				// The answer may not be drawn yet, and this save explains it.
				const refreshed = qc.getQueryData(options.queryKey);
				if (refreshed) absorb(refreshed);
				// An equal answer is the same object, so `merge` never saw it. From here on, the old
				// value coming back is someone else's change.
				own.current = null;
			});
			// The block list reads whether contact cards are on from the settings.
			void qc.invalidateQueries({ queryKey: [["settings"]] });
			return true;
		} catch (error) {
			if (own.current?.isSaved === false) own.current.failedAt = Date.now();
			setSaveError(saveFailure(error));
			return false;
		} finally {
			pressedKeys.current = NO_FIELDS;
			update({});
			setIsSaving(false);
		}
	};

	/** False when invalid, failed, or stopped by `changedElsewhere`. */
	const save = (at?: Snapshot): Promise<boolean> => {
		running.current ??= run(at).finally(() => {
			running.current = null;
		});
		return running.current;
	};

	/** Back to the saved card. Returns what brings the dropped edits back, for Undo. */
	const reset = (): (() => void) => {
		const { card: typed, saved: base } = now.current;
		if (running.current || typed === null || base === null) return () => {};
		// Undo can't put half a date back into the browser's field, so it brings the saved one back.
		const dropped =
			typed.birthday === UNFINISHED_DATE
				? { ...now.current, card: { ...typed, birthday: base.birthday } }
				: now.current;
		// Only a failed save: one that worked ends with its refresh, which Undo may come after.
		const sentBefore = own.current?.isSaved === false ? own.current : null;
		own.current = null;
		update({ card: base, conflicts: NO_FIELDS, putAway: {} });
		clear();
		setSaveError(null);
		return () => {
			const { saved: newest } = now.current;
			own.current = sentBefore;
			update(dropped);
			// The Undo has no timer, so the saved card may have changed since. Then it goes the
			// way of a refresh under these edits.
			if (newest !== null && newest !== base) merge(newest);
			settleFailure(qc.getQueryState(trpc.vcard.getConfig.queryOptions().queryKey)?.dataUpdatedAt);
		};
	};

	return {
		card,
		change,
		setEnabled,
		isDirty,
		hasHeld,
		hasWork,
		isSaving,
		save,
		snapshot,
		release,
		validate,
		reset,
		saveError,
		changedElsewhere: hasConflict(form),
		errors: visibleErrors,
		errorCount,
		blurError,
		touch,
		forget,
		isError: query.isError && card === null,
		isFetching: query.isFetching,
		refetch: query.refetch,
	};
}

interface FieldInfo {
	name: TextField;
	id: string;
	label: string;
	type?: "email" | "tel" | "url" | "date";
	placeholder?: string;
	/** What the browser may fill in. Left out: "off". */
	autoComplete?: string;
	hint?: string;
	wide?: boolean;
}

const GROUPS: ReadonlyArray<{ title: string; fields: readonly FieldInfo[] }> = [
	{
		title: "Personal",
		fields: [
			{ name: "fullName", id: "s-vc-name", label: "Full name", autoComplete: "name" },
			{ name: "nickname", id: "s-vc-nick", label: "Nickname", autoComplete: "nickname" },
			{ name: "birthday", id: "s-vc-bday", label: "Birthday", type: "date", autoComplete: "bday" },
			{
				name: "photo",
				id: "s-vc-photo",
				label: "Photo link",
				type: "url",
				placeholder: "https://example.com/photo.jpg",
				hint: "Paste the address of a picture that is already online. You can't upload one here.",
			},
		],
	},
	{
		title: "Work",
		fields: [
			{ name: "org", id: "s-vc-org", label: "Organization", autoComplete: "organization" },
			{ name: "title", id: "s-vc-title", label: "Job title", autoComplete: "organization-title" },
			{ name: "department", id: "s-vc-dept", label: "Department", wide: true },
		],
	},
	{
		title: "Contact",
		fields: [
			{
				name: "email",
				id: "s-vc-email",
				label: "Personal email",
				type: "email",
				autoComplete: "home email",
			},
			{
				name: "workEmail",
				id: "s-vc-wemail",
				label: "Work email",
				type: "email",
				autoComplete: "work email",
			},
			{
				name: "phone",
				id: "s-vc-phone",
				label: "Personal phone",
				type: "tel",
				autoComplete: "home tel",
			},
			{
				name: "workPhone",
				id: "s-vc-wphone",
				label: "Work phone",
				type: "tel",
				autoComplete: "work tel",
			},
			{
				name: "address",
				id: "s-vc-addr",
				label: "Address",
				placeholder: "123 Main St, City, Country",
				wide: true,
			},
		],
	},
];

const labelId = (index: number) => `s-vc-url-label-${index}`;
const urlId = (index: number) => `s-vc-url-val-${index}`;

/** What the Contact card holds: the switch, and while it is on, the details. */
export function VCardSection({ form }: { form: ReturnType<typeof useVCardForm> }) {
	const { card, change, errors, touch, forget } = form;
	const rows = useRef<HTMLUListElement>(null);
	const add = useRef<HTMLButtonElement>(null);

	if (form.isError) {
		return (
			<LoadError
				title="Couldn't load your contact card"
				onRetry={() => void form.refetch()}
				isRetrying={form.isFetching}
			/>
		);
	}
	if (card === null) {
		return (
			<LoadingRegion label="Loading your contact card…">
				<div className="flex items-center justify-between gap-4">
					<div className="flex-1 space-y-2">
						<Skeleton className="h-4 w-48 max-w-full" />
						<Skeleton className="h-3.5 w-64 max-w-full" />
					</div>
					<Skeleton className="h-6 w-11 rounded-full" />
				</div>
			</LoadingRegion>
		);
	}

	const { urls } = card;
	const setLink = (index: number, patch: Partial<CardLink>) =>
		change({ urls: urls.map((link, i) => (i === index ? { ...link, ...patch } : link)) });

	const addLink = () => {
		flushSync(() => change({ urls: [...urls, { label: "", url: "" }] }));
		document.getElementById(labelId(urls.length))?.focus();
	};
	const removeLink = (index: number) => {
		flushSync(() => {
			change({ urls: urls.filter((_, i) => i !== index) });
			// Each later link moves up one row, and the error it shows goes with it.
			for (let i = index; i < urls.length; i++) {
				for (const [part, name] of [
					["label", "label"],
					["url", "address"],
				]) {
					forget(`urls.${i}.${part}`);
					if (errors[`urls.${i + 1}.${part}`]) touch(`urls.${i}.${part}`, `Link ${i + 1} ${name}`);
				}
			}
		});
		// The row that took its place, else the last one, else the way to add one.
		const left = rows.current?.querySelectorAll<HTMLElement>("[data-remove]");
		(left?.[Math.min(index, left.length - 1)] ?? add.current)?.focus();
	};

	return (
		<div className="space-y-6">
			<div className="space-y-2">
				<SwitchRow
					label="Allow contact cards"
					description="Shows a Save contact button at the bottom of your page, unless a contact card block is there with its own. When off, contact card blocks don't show either. When on, everything you fill in here is public."
					checked={card.enabled}
					onCheckedChange={form.setEnabled}
				/>
				{/* Focus comes here when these details are the only thing left to save. */}
				<p
					id="s-vc-held"
					role="status"
					tabIndex={-1}
					className="rounded-sm text-helper text-muted-foreground focus-ring"
				>
					{form.hasHeld &&
						"What you typed isn't saved while the card is off. Turn it on to save it, or choose Discard, which drops every change you haven't saved."}
				</p>
			</div>

			{card.enabled && (
				<>
					<p className="text-helper text-muted-foreground">
						The button at the bottom needs at least one of these: a name, an organization, an email
						or a phone number. Everything else is optional.
					</p>
					{GROUPS.map(({ title, fields }) => (
						<div key={title} className="space-y-4">
							<SectionLabel>{title}</SectionLabel>
							<FieldGroup columns={2}>
								{fields.map(
									({
										name,
										id,
										label,
										type = "text",
										placeholder,
										autoComplete = "off",
										hint,
										wide,
									}) => (
										<div
											key={name}
											className={wide ? "min-w-0 @min-[480px]/admin-fields:col-span-2" : "min-w-0"}
										>
											<FormField
												id={id}
												label={label}
												hint={hint}
												error={errors[name]}
												onBlur={() => {
													const url = type === "url" ? normalizeUrl(card[name]) : card[name];
													if (url !== card[name]) change({ [name]: url });
													touch(name, label);
												}}
											>
												{(control) =>
													type === "date" ? (
														<DateTimeInput
															{...control}
															name={name}
															type="date"
															value={card[name]}
															onValueChange={(value) => change({ [name]: value })}
															autoComplete={autoComplete}
														/>
													) : (
														<Input
															{...control}
															name={name}
															type={type}
															value={card[name]}
															onChange={(event) => change({ [name]: event.target.value })}
															placeholder={placeholder}
															autoComplete={autoComplete}
														/>
													)
												}
											</FormField>
										</div>
									),
								)}
							</FieldGroup>
						</div>
					))}

					<div className="space-y-4">
						<SectionLabel>Links</SectionLabel>
						{urls.length > 0 && (
							<div className="@container/admin-fields">
								<ul ref={rows} className="space-y-4">
									{urls.map((link, index) => {
										const name = linkName(index);
										const number = index + 1;
										return (
											<li
												key={index}
												className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-4 @max-[12rem]/admin-fields:grid-cols-1 @min-[480px]/admin-fields:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] @min-[480px]/admin-fields:gap-x-4"
											>
												<div className="col-span-full min-w-0 @min-[480px]/admin-fields:col-span-1">
													<FormField
														id={labelId(index)}
														label={`Link ${number} label`}
														error={errors[`urls.${index}.label`]}
														onBlur={() => touch(`urls.${index}.label`, `Link ${number} label`)}
													>
														{(control) => (
															<Input
																{...control}
																name={`urls.${index}.label`}
																value={link.label}
																onChange={(event) => setLink(index, { label: event.target.value })}
																placeholder="Website"
																autoComplete="off"
															/>
														)}
													</FormField>
												</div>
												<FormField
													id={urlId(index)}
													label={`Link ${number} address`}
													error={errors[name]}
													onBlur={() => {
														const url = normalizeUrl(link.url);
														if (url !== link.url) setLink(index, { url });
														touch(name, `Link ${number} address`);
													}}
												>
													{(control) => (
														<Input
															{...control}
															name={name}
															type="url"
															value={link.url}
															onChange={(event) => setLink(index, { url: event.target.value })}
															placeholder="https://example.com"
															autoComplete="off"
														/>
													)}
												</FormField>
												{/* Level with the box: the label's 20px line and the 8px under it. With very large text it has its own row. */}
												<Button
													variant="ghost"
													size="icon"
													className="mt-7 @max-[12rem]/admin-fields:mt-0"
													data-remove=""
													aria-label={`Remove link ${number}`}
													onClick={() => removeLink(index)}
												>
													<Trash2 aria-hidden="true" />
												</Button>
											</li>
										);
									})}
								</ul>
							</div>
						)}
						{urls.length < MAX_LINKS ? (
							<Button ref={add} variant="outline" size="sm" onClick={addLink}>
								<Plus aria-hidden="true" />
								Add a link
							</Button>
						) : (
							<p className="text-helper text-muted-foreground">
								A contact card holds {MAX_LINKS} links at most.
							</p>
						)}
					</div>
				</>
			)}
		</div>
	);
}
