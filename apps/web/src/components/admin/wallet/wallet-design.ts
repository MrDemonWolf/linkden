"use client";

import type { PassTemplatePreset } from "@linkden/validators/wallet";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { PassZone } from "@/components/admin/wallet-pass-preview";
import { notify } from "@/lib/notify";
import { trpc } from "@/utils/trpc";
import { UNFINISHED_DATE } from "./date-time-input";
import { ownReads, useWalletPart } from "./use-wallet-part";
import {
	combinePlaces,
	normalizeWallet,
	type PassRow,
	type Place,
	parseWallet,
	readTemplate,
	type TemplateFields,
	templateFields,
	type WalletForm,
	walletChanges,
	writeRows,
	writeTemplate,
} from "./wallet-form";
import { blankPlaceNames, tabOf, type WalletTab, walletErrors } from "./wallet-validation";

const configReads = ownReads();

/**
 * Reads the saved design now. A read that is already running may be older than what the caller
 * just did, so this one takes its place, and whoever waits for the old one gets this answer.
 * `fetchQuery` would join the old one, and `cancelQueries` would answer it with the cache.
 */
export function readConfigNow(qc: QueryClient) {
	const options = qc.defaultQueryOptions({
		...trpc.wallet.getConfig.queryOptions(),
		retry: false,
		meta: configReads.meta,
	});
	return configReads.read(() =>
		qc.getQueryCache().build(qc, options).fetch(options, { cancelRefetch: true }),
	);
}

/** The pass design: its form, its request, its tabs and the Undo of a template. */
export function useWalletDesign({
	root,
	onEdit,
	isBarTaken,
}: {
	root: RefObject<HTMLElement | null>;
	onEdit?: () => void;
	/** The save bar shows something of the signing keys. */
	isBarTaken?: boolean;
}) {
	const qc = useQueryClient();
	const query = useQuery({ ...trpc.wallet.getConfig.queryOptions(), meta: configReads.meta });
	const saveContext = useRef<{ deadline?: number }>({});
	const mutation = useMutation(
		trpc.wallet.updateConfig.mutationOptions({ trpc: { context: saveContext.current } }),
	);
	const [tab, setTab] = useState<WalletTab>("details");

	const { queryKey } = trpc.wallet.getConfig.queryOptions();
	const part = useWalletPart({
		data: query.data,
		loadedAt: query.dataUpdatedAt,
		parse: parseWallet,
		read: () => readConfigNow(qc),
		cached: () => qc.getQueryData(queryKey),
		send: (next, { saved, deadline }) => {
			const changes = walletChanges(next, saved);
			if (!changes) return null;
			saveContext.current.deadline = deadline;
			return mutation.mutateAsync(changes);
		},
		normalize: normalizeWallet,
		validate: walletErrors,
		blankInLists: blankPlaceNames,
		combine: (name, base, mine, theirs) =>
			name === "places"
				? combinePlaces(base as Place[], mine as Place[], theirs as Place[])
				: undefined,
		isBarTaken,
		root,
		reveal: (name) => setTab(tabOf(name)),
		onEdit,
		onSaved: () => {
			void qc.invalidateQueries({ queryKey: trpc.wallet.generatePreview.queryOptions().queryKey });
			return qc.invalidateQueries({ queryKey });
		},
	});
	const { change } = part;

	/** What the fields were before the first template of a row of choices: arrow keys choose each tile they pass. */
	const beforeTemplate = useRef<TemplateFields | null>(null);
	const removeUndo = useRef<(() => void) | null>(null);
	const endTemplateUndo = useCallback(() => {
		beforeTemplate.current = null;
		removeUndo.current?.();
		removeUndo.current = null;
	}, []);
	useEffect(() => endTemplateUndo, [endTemplateUndo]);

	const chooseTemplate = (preset: PassTemplatePreset) => {
		if (!part.form || part.form.templatePreset === preset) return;
		const before = beforeTemplate.current ?? readTemplate(part.form);
		endTemplateUndo();
		beforeTemplate.current = before;
		change((form) => writeTemplate(form, templateFields(preset)));
		const end = () => {
			beforeTemplate.current = null;
			removeUndo.current = null;
		};
		removeUndo.current = notify.undo(
			"Template fields replaced yours",
			() => {
				end();
				change((form) => writeTemplate(form, before));
			},
			// Dismissed: the next template starts a new row of choices.
			end,
		);
	};

	const changeRows = (zone: PassZone, rows: PassRow[]) => {
		endTemplateUndo();
		change((form) => writeRows(form, zone, rows));
	};

	/** Goes up with each Discard. An upload still on its way then belongs to no field any more. */
	const [discards, setDiscards] = useState(0);
	const reset = () => {
		setDiscards((count) => count + 1);
		// Undo can't put half a date back into the browser's field, so it brings the saved one back.
		if (part.saved && part.form?.relevantDate === UNFINISHED_DATE) {
			change({ relevantDate: part.saved.relevantDate });
		}
		return part.reset();
	};

	return {
		...part,
		reset,
		discards,
		query,
		tab,
		setTab,
		chooseTemplate,
		changeRows,
		endTemplateUndo,
	};
}

export type WalletDesign = ReturnType<typeof useWalletDesign>;
/** The design once it has loaded. */
export type LoadedDesign = Omit<WalletDesign, "form"> & { form: WalletForm };
