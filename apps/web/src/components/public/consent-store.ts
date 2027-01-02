import { parseConsentCategories } from "@linkden/validators/consent";
import { getEmbedSrc } from "@linkden/validators/embed";
import type { PageData } from "./page-data";

const CONSENT_KEY = "linkden-consent";
/**
 * Bump when the categories or what they gate change: every stored choice from
 * an older version is asked again, and until the visitor answers it grants
 * nothing.
 */
export const CONSENT_VERSION = 3;
/** A choice older than this is treated as absent and asked again (~12 months). */
export const CONSENT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

const CONSENT_CHANGE_EVENT = "linkden:consent";

export interface ConsentCategories {
	essential: boolean;
	analytics: boolean;
	marketing: boolean;
	functional: boolean;
}

export const ESSENTIAL_ONLY: ConsentCategories = {
	essential: true,
	analytics: false,
	marketing: false,
	functional: false,
};

interface StoredConsentRecord {
	choices: ConsentCategories;
	/** False for legacy values and older versions: asked again, and until then
	 * they grant nothing (a decline is still honoured). */
	current: boolean;
}

/**
 * Parse the stored choice. Returns null when nothing usable is stored or the
 * choice has expired (it then grants nothing). Legacy values — the
 * "accepted"/"declined" strings, the unversioned JSON and older versions — are
 * not `current`: the banner asks again, and `hasConsent` treats them as no
 * consent until it gets a dated choice under this version.
 */
export function parseStoredConsent(
	stored: string | null,
	now: number = Date.now(),
): StoredConsentRecord | null {
	if (!stored) return null;
	if (stored === "accepted")
		return { choices: { ...ESSENTIAL_ONLY, analytics: true }, current: false };
	if (stored === "declined") return { choices: ESSENTIAL_ONLY, current: false };
	try {
		const parsed = JSON.parse(stored) as Partial<ConsentCategories> & { v?: number; ts?: number };
		if (!parsed || typeof parsed !== "object") return null;
		const choices: ConsentCategories = {
			essential: true,
			analytics: parsed.analytics === true,
			marketing: parsed.marketing === true,
			functional: parsed.functional === true,
		};
		// A date still to come would never run out.
		if (typeof parsed.ts === "number" && (parsed.ts > now || now - parsed.ts > CONSENT_MAX_AGE_MS))
			return null;
		return {
			choices,
			current: parsed.v === CONSENT_VERSION && typeof parsed.ts === "number",
		};
	} catch {
		return null;
	}
}

/**
 * The last answer on this page. It comes before the stored one, so taking back
 * a choice holds for every embed, also when the browser refuses to store it.
 * Only a press sets it, so the server never does.
 */
let lastAnswer: ConsentCategories | null = null;

export function readStoredConsent(): StoredConsentRecord | null {
	if (lastAnswer) return { choices: lastAnswer, current: true };
	try {
		return parseStoredConsent(localStorage.getItem(CONSENT_KEY));
	} catch {
		return null;
	}
}

/** True if the visitor allowed embedded media under the present banner. */
export function hasConsent(): boolean {
	const record = readStoredConsent();
	return record?.current === true && record.choices.functional;
}

/** Subscribe to consent being saved on this page; returns the unsubscribe. */
export function onConsentChange(listener: (consent: ConsentCategories) => void): () => void {
	const handler = (e: Event) => listener((e as CustomEvent<ConsentCategories>).detail);
	window.addEventListener(CONSENT_CHANGE_EVENT, handler);
	return () => window.removeEventListener(CONSENT_CHANGE_EVENT, handler);
}

/** Keeps the visitor's answer and tells every embed on the page. */
export function saveConsent({ functional }: Pick<ConsentCategories, "functional">): void {
	const choices = { ...ESSENTIAL_ONLY, functional };
	lastAnswer = choices;
	try {
		localStorage.setItem(
			CONSENT_KEY,
			JSON.stringify({ ...choices, v: CONSENT_VERSION, ts: Date.now() }),
		);
	} catch {
		// An older grant must not come back on the next visit.
		try {
			localStorage.removeItem(CONSENT_KEY);
		} catch {
			// Storage refused altogether: nothing was kept.
		}
	}
	window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT, { detail: choices }));
}

/**
 * Whether there is anything to ask: the banner is on, embedded media (its only
 * category; profile analytics is retired) is offered, and the page renders an
 * embed. `blocks` are the rendered ones, so hidden, draft and out-of-schedule
 * blocks are already gone, and `getEmbedSrc` is what EmbedBlock loads from.
 * Otherwise there is no banner and no footer "Cookie settings" link.
 */
export function consentOffered(
	settings: Pick<PageData["settings"], "consentBannerEnabled" | "consentCategories">,
	blocks: readonly Pick<PageData["blocks"][number], "type" | "embedType" | "embedUrl">[],
): boolean {
	return (
		settings.consentBannerEnabled !== false &&
		parseConsentCategories(settings.consentCategories).functional &&
		blocks.some((b) => b.type === "embed" && getEmbedSrc(b.embedType, b.embedUrl) !== null)
	);
}
