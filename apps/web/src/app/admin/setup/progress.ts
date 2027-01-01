import { themePresets } from "@linkden/ui/themes";

/**
 * What setup keeps in this browser, so a refresh, or signing in again, goes on
 * where the owner was. Never the email or the password: the computer may be shared.
 */
export interface SetupProgress {
	/** The step to come back to. None until the account exists. */
	step: 2 | 3 | null;
	name: string;
	/** Name on the page. */
	displayName: string;
	bio: string;
	linkTitle: string;
	linkUrl: string;
	/**
	 * The first link's block id, made just before it is first sent. With an id here
	 * the link may be on the server, so ask before sending it again.
	 */
	linkId: string | null;
	/** The page text was typed and not saved, so Look can say so, also after a refresh. */
	isPageUnsaved: boolean;
	themePreset: string;
}

export const PROGRESS_KEY = "linkden_setup_progress";
export const DEFAULT_PRESET = "default";

const EMPTY: SetupProgress = {
	step: null,
	name: "",
	displayName: "",
	bio: "",
	linkTitle: "",
	linkUrl: "",
	linkId: null,
	isPageUnsaved: false,
	themePreset: DEFAULT_PRESET,
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Anything could be in there, so every part is checked. */
export function loadProgress(): SetupProgress {
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null");
		if (!stored || typeof stored !== "object") return EMPTY;
		const saved = stored as Partial<Record<keyof SetupProgress, unknown>>;
		// Only what the Look step offers: with any other id no tile would show what it sends.
		const preset = themePresets.find(({ name }) => name === saved.themePreset);
		return {
			step: saved.step === 2 || saved.step === 3 ? saved.step : null,
			name: text(saved.name),
			displayName: text(saved.displayName),
			bio: text(saved.bio),
			linkTitle: text(saved.linkTitle),
			linkUrl: text(saved.linkUrl),
			linkId: /^[\w-]{1,64}$/.test(text(saved.linkId)) ? text(saved.linkId) : null,
			isPageUnsaved: saved.isPageUnsaved === true,
			themePreset: preset?.name ?? DEFAULT_PRESET,
		};
	} catch {
		return EMPTY;
	}
}

export function saveProgress(progress: SetupProgress): void {
	try {
		// Named one by one, so nothing else can slip in.
		const { step, name, displayName, bio, linkTitle, linkUrl, linkId, isPageUnsaved, themePreset } =
			progress;
		localStorage.setItem(
			PROGRESS_KEY,
			JSON.stringify({
				step,
				name,
				displayName,
				bio,
				linkTitle,
				linkUrl,
				linkId,
				isPageUnsaved,
				themePreset,
			}),
		);
	} catch {
		// Blocked site data: setup still works, it just can't come back after a refresh.
	}
}

export function clearProgress(): void {
	try {
		localStorage.removeItem(PROGRESS_KEY);
	} catch {
		// Blocked site data: nothing was saved, so there is nothing to clear.
	}
}
