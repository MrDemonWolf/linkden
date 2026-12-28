"use client";

import { useEffect, useEffectEvent } from "react";

// Each open sheet or dialog has one history entry with the page's own address.
// An entry carries how many are open there, plus a mark of this page load: after
// a reload the old marks count for nothing.
const LOAD = Math.random().toString(36).slice(2);

// biome-ignore lint/suspicious/noConfusingVoidType: most callers just close and return nothing
type OnBack = () => boolean | void;

interface Layer {
	onBack: OnBack;
}

/** Open layers, the top one last. */
const layers: Layer[] = [];
/** A step this module asked for is on its way; its `popstate` is not the person's. */
let isStepping = false;
let isListening = false;

function depthOf(state: unknown): number {
	const mark = (state as { ldLayers?: { load: string; depth: number } } | null)?.ldLayers;
	return mark?.load === LOAD ? mark.depth : 0;
}

/** Adds the entries that are missing, or steps back over the ones left behind. */
function matchHistory() {
	if (isStepping) return;
	let depth = depthOf(window.history.state);
	while (depth < layers.length) {
		depth += 1;
		// The router keeps its own data in the state, so that stays too.
		// No address: the router then leaves its own alone.
		window.history.pushState({ ...window.history.state, ldLayers: { load: LOAD, depth } }, "");
	}
	if (depth > layers.length) {
		isStepping = true;
		window.history.go(layers.length - depth);
	}
}

function onPopState(event: PopStateEvent) {
	if (isStepping) {
		isStepping = false;
	} else {
		// Back closes from the top. Forward onto an old entry closes nothing, and
		// `matchHistory` steps off it again.
		while (layers.length > depthOf(event.state)) {
			const top = layers.at(-1);
			if (top?.onBack() === false) break;
			const index = top ? layers.indexOf(top) : -1;
			if (index >= 0) layers.splice(index, 1);
		}
	}
	matchHistory();
}

/**
 * Browser Back closes this sheet, dialog or editor instead of leaving the page.
 * With several open it closes the top one. `onBack` closes it; return false to
 * stay open. Closing any other way removes the history entry.
 */
export function useBackToClose(open: boolean, onBack: OnBack): void {
	const back = useEffectEvent(onBack);
	useEffect(() => {
		if (!open) return;
		if (!isListening) {
			// Kept for good: Back from a later page can land on an entry left behind here.
			isListening = true;
			window.addEventListener("popstate", onPopState);
		}
		const layer: Layer = { onBack: () => back() };
		layers.push(layer);
		matchHistory();
		return () => {
			const index = layers.indexOf(layer);
			if (index < 0) return;
			layers.splice(index, 1);
			// Later, so a sheet that opens as this one closes takes over its entry.
			setTimeout(matchHistory, 0);
		};
	}, [open]);
}
