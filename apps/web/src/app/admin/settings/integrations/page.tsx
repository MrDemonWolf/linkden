"use client";

import { Shield } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LoadError } from "@/components/admin/load-error";
import { SectionCard } from "@/components/admin/section-header";
import {
	CaptchaSection,
	type CaptchaState,
	captchaErrors,
	pairWarning,
	serviceName,
	usesCaptcha,
} from "@/components/admin/settings/captcha-section";
import { LoadingRegion, SettingsSkeleton } from "@/components/admin/skeleton-rows";
import { StickySaveBar } from "@/components/admin/sticky-save-bar";
import { useSettingsForm } from "@/hooks/use-settings-form";
import { notify } from "@/lib/notify";

/**
 * `secretService` and `secretSite` are not settings. They are the service and the site key a
 * typed secret key goes with. A new secret counts as an edit of both, so when another tab
 * changes one of the two, the save finds that change and stops. They are two fields, because
 * picking a service is not an edit of the site key: a site key changed only in another tab
 * must not stop that save. The secret can't be one field with them: the saved one comes back
 * masked, and the form's own save would then look like a change made somewhere else.
 */
interface SpamForm extends CaptchaState {
	secretService: string;
	secretSite: string;
}

function withPair(state: CaptchaState, saved: SpamForm): SpamForm {
	const isSecretTyped = state.captchaSecretKey !== saved.captchaSecretKey;
	const mark = (now: string, before: string, savedMark: string) => {
		if (now !== before) return now;
		return isSecretTyped ? `${now} ${state.captchaSecretKey}` : savedMark;
	};
	return {
		...state,
		secretService: mark(state.captchaProvider, saved.captchaProvider, saved.secretService),
		secretSite: mark(state.captchaSiteKey.trim(), saved.captchaSiteKey.trim(), saved.secretSite),
	};
}

const parse = (s: Record<string, string>): SpamForm => {
	const keys = {
		captchaProvider: s.captcha_provider || "none",
		captchaSiteKey: s.captcha_site_key ?? "",
		captchaSecretKey: s.captcha_secret_key ?? "",
	};
	return { ...keys, secretService: keys.captchaProvider, secretSite: keys.captchaSiteKey.trim() };
};

const serialize = (s: CaptchaState) => [
	{ key: "captcha_provider" as const, value: s.captchaProvider },
	{ key: "captcha_site_key" as const, value: s.captchaSiteKey.trim() },
	{ key: "captcha_secret_key" as const, value: s.captchaSecretKey },
];

/** One service, its site key and its secret: never stored apart. */
const TOGETHER = ["captcha_provider", "captcha_site_key", "captcha_secret_key"] as const;

const KEYS = ["captchaSiteKey", "captchaSecretKey"] as const;
const MARKS = ["secretService", "secretSite"] as const;
const NONE: ReadonlySet<string> = new Set();

/**
 * The form with only keys that may stand beside its service. A saved key belongs to the
 * saved service: None keeps exactly the saved pair, and another service must not show half
 * of it. The saved pair can change under the form: when a save ends after the service was
 * changed again, when a save arrives after its time ran out, or in another tab. `keysFor` is
 * the service the form had at the last edit made here. When the form has moved to another one
 * since, the typed keys are for the old one, and the saved pair takes their place.
 */
function withOwnKeys(
	state: CaptchaState,
	saved: CaptchaState,
	keysFor: string | null,
): CaptchaState {
	const hasMoved = keysFor !== null && state.captchaProvider !== keysFor;
	if (!usesCaptcha(state) || hasMoved) {
		const { captchaSiteKey, captchaSecretKey } = saved;
		return { ...state, captchaSiteKey, captchaSecretKey };
	}
	if (!usesCaptcha(saved) || state.captchaProvider === saved.captchaProvider) return state;
	return KEYS.some((key) => state[key] !== "" && state[key] === saved[key])
		? { ...state, captchaSiteKey: "", captchaSecretKey: "" }
		: state;
}

export default function SpamProtectionPage() {
	const root = useRef<HTMLFormElement>(null);
	const form = useSettingsForm<SpamForm>({
		parse,
		serialize,
		validate: captchaErrors,
		together: TOGETHER,
		root,
	});
	const [isRetrying, setIsRetrying] = useState(false);
	const retry = async () => {
		setIsRetrying(true);
		await form.refetch();
		setIsRetrying(false);
	};
	/** Keys that came on screen after the last save attempt: they start without an error. */
	const [fresh, setFresh] = useState(NONE);

	/** The service at the last edit made here. Newer saved settings can move the form to another. */
	const keysFor = useRef<string | null>(null);
	/** The page emptied Secret key, not the person. Discard keeps it, because of its Undo. */
	const hasEmptiedSecret = useRef(false);

	const { state, saved, setState } = form;
	const { changedElsewhere } = form;
	useEffect(() => {
		if (!state || !saved) return;
		const own = { ...withOwnKeys(state, saved, keysFor.current) };
		const isSavedService = usesCaptcha(own) && own.captchaProvider === saved.captchaProvider;
		const isSavedSite = own.captchaSiteKey.trim() === saved.captchaSiteKey.trim();
		if (
			changedElsewhere &&
			isSavedService &&
			!isSavedSite &&
			own.captchaSecretKey === saved.captchaSecretKey
		) {
			// The site key was edited here and in another tab: the saved secret goes with theirs.
			own.captchaSecretKey = "";
			hasEmptiedSecret.current = true;
		} else if (
			hasEmptiedSecret.current &&
			isSavedService &&
			isSavedSite &&
			own.captchaSecretKey === ""
		) {
			// Both sides have the same site key again, so the saved secret goes with it.
			own.captchaSecretKey = saved.captchaSecretKey;
			hasEmptiedSecret.current = false;
		}
		const next = withPair(own, saved);
		if (KEYS.every((key) => next[key] === state[key])) {
			if (MARKS.some((key) => next[key] !== state[key])) setState(next);
			return;
		}
		if (keysFor.current !== null && keysFor.current !== state.captchaProvider) {
			// The form is clean after this, so the save bar has no place to say it.
			notify.info(
				`The service was changed in another tab or on another device. What you typed was for ${serviceName(keysFor.current)}, so it wasn't saved.`,
			);
		}
		setState(next);
		setFresh(new Set(KEYS));
	}, [state, saved, setState, changedElsewhere]);
	if (!state || !saved) {
		return form.isError || isRetrying ? (
			<LoadError
				size="page"
				title="Couldn't load your spam protection settings"
				onRetry={() => void retry()}
				isRetrying={isRetrying}
			/>
		) : (
			<LoadingRegion label="Loading spam protection…">
				<SettingsSkeleton cards={1} />
			</LoadingRegion>
		);
	}

	const change = (patch: Partial<CaptchaState>) => {
		const next = { ...state, ...patch };
		if (patch.captchaSecretKey !== undefined || next.captchaProvider !== state.captchaProvider) {
			hasEmptiedSecret.current = false;
		}
		if (next.captchaProvider !== state.captchaProvider) {
			// Keys belong to one service, so another one starts without the saved pair. Going
			// back to the saved service brings the whole pair back: a key typed for another
			// one must not end up beside the saved secret. A key typed for the saved service, or
			// for the one being saved now, does not move on either. Between other services a
			// typed key stays, except under None, where it would be sent out of sight.
			const isSaved = next.captchaProvider === saved.captchaProvider;
			const isOther = usesCaptcha(next) && usesCaptcha(saved) && !isSaved;
			const isLeavingSaved = form.isSaving || state.captchaProvider === saved.captchaProvider;
			for (const key of KEYS) {
				const isTyped = state[key] !== "" && state[key] !== saved[key];
				if (!isTyped || isLeavingSaved || !usesCaptcha(next) || isSaved) {
					next[key] = isOther ? "" : saved[key];
				}
			}
			setFresh(new Set(KEYS));
		}
		keysFor.current = next.captchaProvider;
		setState(withPair(next, saved));
	};
	const touch = (name: string, label: string) => {
		// Left with a value in it: from here on it follows the usual rules.
		if (state[name as (typeof KEYS)[number]].trim()) {
			setFresh((names) => new Set([...names].filter((other) => other !== name)));
		}
		form.touch(name, label);
	};
	const save = () => {
		setFresh(NONE);
		return form.save();
	};
	const errors = Object.fromEntries(
		Object.entries(form.visibleErrors).filter(([name]) => !fresh.has(name)),
	);

	const warning = form.changedElsewhere ? pairWarning(state, saved) : null;

	return (
		<form
			ref={root}
			noValidate
			className="space-y-6"
			onSubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<SectionCard
				icon={Shield}
				title="Spam protection"
				description="A quick check for visitors before they send a message"
			>
				<CaptchaSection
					state={state}
					saved={saved}
					onChange={change}
					errors={errors}
					warning={warning}
					touch={touch}
				/>
			</SectionCard>
			{/* Lets Enter in a field save, as the button in the bar does. */}
			<button type="submit" hidden tabIndex={-1}>
				Save changes
			</button>
			<StickySaveBar
				isDirty={form.isDirty}
				isSaving={form.isSaving}
				errorCount={Math.min(form.errorCount, Object.keys(errors).length)}
				saveError={form.saveError}
				changedElsewhere={form.changedElsewhere}
				// The words at Secret key say more than the bar's own, so they are read in its place.
				announce={form.blurError ?? (form.isSaving ? null : warning)}
				onSave={save}
				onDiscard={() => {
					setFresh(NONE);
					form.discard();
				}}
			/>
		</form>
	);
}
