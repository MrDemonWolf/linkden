import { toast } from "sonner";

/** Shared by every "Changes saved" toast, so a new one replaces the last. Pass it as `id`. */
export const SAVED_TOAST_ID = "saved";

const SHORT_MS = 4_000;
/** A long sentence, or an action other than Undo, needs more time to read and reach. */
const LONG_MS = 10_000;
const LONG_TEXT = 40;
const TICK_MS = 250;

type ToastId = string | number;

/**
 * Sonner stops its countdown for the mouse only, so timed toasts are opened
 * without a duration and closed from here. The countdown stands still while the
 * toaster has the pointer or focus, or the tab is hidden.
 */
const countdowns = new Map<ToastId, { left: number; since: number; held: boolean }>();
let ticker: ReturnType<typeof setInterval> | null = null;

function tick() {
	// A test's document is torn down while this interval still runs.
	if (typeof document === "undefined") {
		countdowns.clear();
		if (ticker !== null) clearInterval(ticker);
		ticker = null;
		return;
	}
	const now = Date.now();
	const held =
		document.hidden ||
		document.querySelector("[data-sonner-toaster]:hover, [data-sonner-toaster]:focus-within") !==
			null;
	for (const [id, timer] of countdowns) {
		if (held) {
			timer.held = true;
			continue;
		}
		if (timer.held) {
			timer.held = false;
			timer.left = Math.max(timer.left, SHORT_MS);
			timer.since = now;
		}
		timer.left -= now - timer.since;
		timer.since = now;
		if (timer.left <= 0) {
			stopCountdown(id);
			toast.dismiss(id);
		}
	}
}

function stopCountdown(id: ToastId) {
	countdowns.delete(id);
	if (countdowns.size > 0 || ticker === null) return;
	clearInterval(ticker);
	ticker = null;
}

interface ShowOptions {
	id?: ToastId;
	action?: { label: string; onClick: () => void };
	/** Milliseconds, or null to stay until dismissed. */
	time: number | null;
	onDismiss?: () => void;
}

function show(
	kind: "success" | "info" | "error",
	text: string,
	{ id, action, time, onDismiss }: ShowOptions,
): ToastId {
	// Every option is passed each time: a toast that reuses an id keeps whatever is left out.
	const shown = toast[kind](text, {
		...(id !== undefined && { id }),
		action: action && { label: action.label, onClick: () => action.onClick() },
		duration: Number.POSITIVE_INFINITY,
		onDismiss: () => {
			stopCountdown(shown);
			onDismiss?.();
		},
	});
	if (time === null) {
		stopCountdown(shown);
	} else {
		countdowns.set(shown, { left: time, since: Date.now(), held: false });
		ticker ??= setInterval(tick, TICK_MS);
	}
	return shown;
}

const readingTime = (text: string, action?: unknown) =>
	action || text.length > LONG_TEXT ? LONG_MS : SHORT_MS;

/** The only place in the editor that raises a toast. */
export const notify = {
	success(
		text: string,
		options: { action?: { label: string; onClick: () => void }; id?: string } = {},
	): void {
		show("success", text, { ...options, time: readingTime(text, options.action) });
	},

	info(text: string): void {
		show("info", text, { time: readingTime(text) });
	},

	/** A row action that saved at once. `canPublish` comes from `useSaveEffect`. */
	saved(text: string, { canPublish }: { canPublish: boolean }): void {
		notify.success(canPublish ? `${text}. Publish to update your page.` : text, {
			id: SAVED_TOAST_ID,
		});
	},

	/** Stays until dismissed. */
	error(text: string, { retry, id }: { retry?: () => void; id?: string } = {}): void {
		show("error", text, {
			id,
			action: retry && { label: "Try again", onClick: retry },
			time: null,
		});
	},

	/**
	 * Stays until Undo, Dismiss, or the returned function. Call that function when
	 * the thing Undo would restore has changed. `onUndo` runs once at most.
	 * `onDismiss` runs when the person closes the offer without Undo.
	 */
	undo(text: string, onUndo: () => void, onDismiss?: () => void): () => void {
		// Sonner keeps every toast it has shown, so both callbacks are let go when the offer is over.
		// They can hold a signing key. The functions below must not use the parameters themselves.
		let offer: { onUndo: () => void; onDismiss?: () => void } | null = { onUndo, onDismiss };
		const id = show("success", text, {
			time: null,
			action: {
				label: "Undo",
				onClick: () => {
					const ended = offer;
					offer = null;
					ended?.onUndo();
				},
			},
			onDismiss: () => {
				const ended = offer;
				offer = null;
				ended?.onDismiss?.();
			},
		});
		return () => {
			if (!offer) return;
			offer = null;
			toast.dismiss(id);
		};
	},

	dismiss(id: string): void {
		stopCountdown(id);
		toast.dismiss(id);
	},
};
