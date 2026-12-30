"use client";

import { DEFAULT_BRANDING_TEXT } from "@linkden/validators/public-settings";
import type { SettingKey } from "@linkden/validators/settings";
import { hasVcardContent } from "@linkden/validators/vcard";
import { useQuery } from "@tanstack/react-query";
import { Contact, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DesignForm, DesignLoading } from "@/components/admin/appearance/design-form";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { usePreviewSlot } from "@/components/admin/preview-slot";
import { SectionCard } from "@/components/admin/section-header";
import {
	BrandingSection,
	type BrandingValues,
	brandingErrors,
	heldLegalFields,
} from "@/components/admin/settings/branding-section";
import { ConsentSection, consentErrors } from "@/components/admin/settings/consent-section";
import {
	countBlanks,
	hasOtherBrackets,
	type LegalDocument,
	unfinishedText,
} from "@/components/admin/settings/legal-templates";
import type { SaveFailure } from "@/components/admin/settings/mutation-error";
import { useVCardForm, VCardSection } from "@/components/admin/settings/vcard-section";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { useSettingsForm } from "@/hooks/use-settings-form";
import { notify, SAVED_TOAST_ID } from "@/lib/notify";
import { saveResultText } from "@/lib/save-result";
import { normalizeUrl } from "@/lib/validate";
import { trpc } from "@/utils/trpc";
import { parseConsentCategories, serializeConsentCategories } from "./consent-categories";

interface BrandingForm extends BrandingValues {
	consentBannerEnabled: boolean;
	consentBannerText: string;
	consentPrivacyUrl: string;
	/** Canonical JSON from serializeConsentCategories — always parseable. */
	consentCategories: string;
}

function parse(s: Record<string, string>): BrandingForm {
	return {
		siteName: s.branding_site_name ?? "",
		logoUrl: s.branding_logo_url ?? "",
		faviconUrl: s.branding_favicon_url ?? "",
		ppUrl: s.branding_pp_url ?? "",
		tosUrl: s.branding_tos_url ?? "",
		ppMode: s.branding_pp_mode === "text" ? "text" : "url",
		tosMode: s.branding_tos_mode === "text" ? "text" : "url",
		ppText: s.branding_pp_text ?? "",
		tosText: s.branding_tos_text ?? "",
		footerBrandingEnabled: s.branding_enabled !== "false",
		footerBrandingText: s.branding_text ?? "",
		footerBrandingLink: s.branding_link ?? "",
		consentBannerEnabled: s.consent_banner_enabled !== "false",
		consentBannerText: s.consent_banner_text ?? "",
		consentPrivacyUrl: s.consent_privacy_url ?? "",
		// Normalized on load: a malformed restored value can't crash the render.
		consentCategories: serializeConsentCategories(parseConsentCategories(s.consent_categories)),
	};
}

function serialize(f: BrandingForm): Array<{ key: SettingKey; value: string }> {
	return [
		{ key: "branding_site_name", value: f.siteName },
		{ key: "branding_logo_url", value: f.logoUrl },
		{ key: "branding_favicon_url", value: f.faviconUrl },
		{ key: "branding_pp_url", value: f.ppUrl },
		{ key: "branding_tos_url", value: f.tosUrl },
		{ key: "branding_pp_mode", value: f.ppMode },
		{ key: "branding_tos_mode", value: f.tosMode },
		{ key: "branding_pp_text", value: f.ppText },
		{ key: "branding_tos_text", value: f.tosText },
		{ key: "branding_enabled", value: String(f.footerBrandingEnabled) },
		{ key: "branding_text", value: f.footerBrandingText },
		{ key: "branding_link", value: f.footerBrandingLink },
		{ key: "consent_banner_enabled", value: String(f.consentBannerEnabled) },
		{ key: "consent_banner_text", value: f.consentBannerText },
		{ key: "consent_privacy_url", value: f.consentPrivacyUrl },
		{ key: "consent_categories", value: f.consentCategories },
	];
}

const normalize = (f: BrandingForm): BrandingForm => ({
	...f,
	footerBrandingLink: normalizeUrl(f.footerBrandingLink),
	ppUrl: normalizeUrl(f.ppUrl),
	tosUrl: normalizeUrl(f.tosUrl),
	consentPrivacyUrl: normalizeUrl(f.consentPrivacyUrl),
});

/** `saved` holds the addresses that may stay as they are. */
function validate(f: BrandingForm, saved?: BrandingForm | null): Record<string, string> {
	return {
		...brandingErrors(f, saved),
		...consentErrors(
			{
				enabled: f.consentBannerEnabled,
				bannerText: f.consentBannerText,
				privacyUrl: f.consentPrivacyUrl,
			},
			saved?.consentPrivacyUrl,
		),
	};
}

/** The own texts a save would show with brackets in them, when it changes the text or the choice. */
function unfinishedDocuments(next: BrandingForm, saved: BrandingForm): LegalDocument[] {
	const documents: Array<LegalDocument & { isChanged: boolean; isShown: boolean }> = [
		{
			kind: "privacy",
			text: next.ppText,
			isShown: next.ppMode === "text",
			isChanged: next.ppText !== saved.ppText || next.ppMode !== saved.ppMode,
		},
		{
			kind: "terms",
			text: next.tosText,
			isShown: next.tosMode === "text",
			isChanged: next.tosText !== saved.tosText || next.tosMode !== saved.tosMode,
		},
	];
	return documents.filter(
		({ text, isShown, isChanged }) =>
			isShown && isChanged && (countBlanks(text) > 0 || hasOtherBrackets(text)),
	);
}

/** The switches that hide text fields, and those fields. */
const HIDDEN_BY = [
	["footerBrandingEnabled", ["footerBrandingText", "footerBrandingLink"]],
	["consentBannerEnabled", ["consentBannerText", "consentPrivacyUrl"]],
] as const;
type HiddenField = (typeof HIDDEN_BY)[number][1][number];

const changedNames = (next: BrandingForm, saved: BrandingForm) =>
	(Object.keys(next) as Array<keyof BrandingForm>).filter((name) => next[name] !== saved[name]);

/** The id of a document's block: its active field, and its held line with `-held`. */
const LEGAL_ID = {
	ppUrl: "branding-pp",
	ppText: "branding-pp",
	tosUrl: "branding-tos",
	tosText: "branding-tos",
	privacy: "branding-pp",
	terms: "branding-tos",
} as const;

/** The card is saved and the rest is not: says both, with the reason the form gave. */
const partlySaved = (failure: SaveFailure): SaveFailure => ({
	...failure,
	text: failure.text
		.replace(/^Couldn't save\./, "Contact card saved. Couldn't save branding.")
		.replace(/ Your changes are still here\.$/, ""),
});

/** Design → Branding: site name and logo, footer, legal texts, privacy banner and contact card. */
export default function DesignBrandingPage() {
	const root = useRef<HTMLFormElement>(null);

	/** Undo for a Discard that also dropped contact card edits. It ends at the next edit or save. */
	const removeUndo = useRef<(() => void) | null>(null);
	const endUndo = useCallback(() => {
		removeUndo.current?.();
		removeUndo.current = null;
	}, []);
	useEffect(() => endUndo, [endUndo]);

	// Above the form: when both have errors, focus goes to the form's, which come first on the page.
	const isBarBusy = useRef(false);
	const card = useVCardForm({ root, onEdit: endUndo, isBarBusy });
	const settingsQuery = useQuery(trpc.settings.getAll.queryOptions());
	/** `form.saved`, for the checks that the form itself asks for. */
	const [stored, setStored] = useState<BrandingForm | null>(null);
	const form = useSettingsForm<BrandingForm>({
		parse,
		serialize,
		validate: (next) => validate(next, stored),
		normalize,
		heldBack: (next) => heldLegalFields(next, stored),
		root,
	});
	// Before anything is drawn, so the errors are never those of older saved values.
	if (form.saved !== stored) setStored(form.saved);
	const effect = useSaveEffect();
	const pageQuery = useQuery(trpc.public.getPage.queryOptions());
	const { state: f, setState, touch, visibleErrors: errors } = form;
	// Before the card's own effect, which asks for it.
	useLayoutEffect(() => {
		isBarBusy.current = form.isSaving || form.saveError !== null || form.errorCount > 0;
	});

	/** The saved settings when the bar last had room for the 4.14 text. The form knows nothing of the card. */
	const seenSaved = useRef(form.saved);
	const latestSaved = useRef(form.saved);
	useEffect(() => {
		latestSaved.current = form.saved;
		const isCardBusy = card.isSaving || card.saveError !== null || card.errorCount > 0;
		if (!isBarBusy.current && !isCardBusy) seenSaved.current = form.saved;
	});
	/** Settings that an Undo brought back over a newer value. The form's reset forgets those. */
	const [undone, setUndone] = useState<ReadonlyArray<keyof BrandingForm>>([]);
	useEffect(() => {
		// One ends for good when both sides hold the same value: saved, dropped or typed back.
		const open = undone.filter((name) => f?.[name] !== form.saved?.[name]);
		if (open.length < undone.length) setUndone(open);
	}, [undone, f, form.saved]);

	/** Wrong values that a switch hid, for when it is switched on again. */
	const putAway = useRef<Partial<Record<HiddenField, string>>>({});
	const change = (patch: Partial<BrandingForm>) => {
		endUndo();
		setState((prev) => {
			if (!prev) return prev;
			const next = { ...prev, ...patch };
			for (const [toggle, names] of HIDDEN_BY) {
				if (next[toggle] === prev[toggle]) continue;
				const wrong = validate(normalize(prev), stored);
				for (const name of names) {
					if (next[toggle]) next[name] = putAway.current[name] ?? next[name];
					// Out of sight, a wrong value would stop every save unseen.
					else if (wrong[name] && form.saved) next[name] = form.saved[name];
					putAway.current[name] = !next[toggle] && wrong[name] ? prev[name] : undefined;
				}
			}
			return next;
		});
	};

	const contactCard = card.card;
	usePreviewSlot({
		overrides: f
			? {
					settings: {
						brandingEnabled: f.footerBrandingEnabled,
						brandingText: f.footerBrandingText || DEFAULT_BRANDING_TEXT,
						brandingPpUrl: f.ppMode === "url" ? f.ppUrl || null : null,
						brandingPpText: f.ppMode === "text" ? f.ppText || null : null,
						brandingLink: f.footerBrandingLink || null,
						consentBannerEnabled: f.consentBannerEnabled,
						consentBannerText: f.consentBannerText || null,
						consentPrivacyUrl: f.consentPrivacyUrl || null,
						consentCategories: f.consentCategories,
						...(contactCard && {
							vcardEnabled: contactCard.enabled,
							vcardDownloadAvailable: contactCard.enabled && hasVcardContent(contactCard),
						}),
					},
				}
			: undefined,
	});

	/** "Save with brackets" was the answer, and it still holds for trying the same save again. */
	const agreed = useRef(false);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a change of any of these ends the agreement
	useEffect(() => {
		agreed.current = false;
	}, [
		f?.ppText,
		f?.ppMode,
		f?.tosText,
		f?.tosMode,
		form.saved?.ppText,
		form.saved?.ppMode,
		form.saved?.tosText,
		form.saved?.tosMode,
	]);
	const [isAsking, setIsAsking] = useState(false);
	const [unfinished, setUnfinished] = useState<LegalDocument[]>([]);

	/** A save got the contact card through, and the rest is still waiting. */
	const [isCardSaved, setIsCardSaved] = useState(false);
	const isSending = useRef(false);
	/** The card was saved just now, and no toast has said so. */
	const isCardNews = useRef(false);
	useEffect(() => {
		if (form.isSaving || !isCardNews.current) return;
		isCardNews.current = false;
		// The bar says why the rest was stopped, but not that the card is saved.
		if (form.changedElsewhere && form.saveError === null) {
			notify.success("Contact card saved", { id: SAVED_TOAST_ID });
		}
	});

	if (!f || !form.saved) {
		return (
			<DesignLoading
				name="branding"
				cards={4}
				isError={form.isError}
				refetch={() => form.refetch()}
			/>
		);
	}
	const { saved } = form;
	const changedElsewhere = form.changedElsewhere || undone.some((name) => f[name] !== saved[name]);
	/** Typed values that are out of sight and not in the save. The ref only changes together with the form. */
	const hidden = HIDDEN_BY.flatMap(([toggle, names]) => (f[toggle] ? [] : names)).filter((name) => {
		const typed = putAway.current[name];
		return typed !== undefined && typed !== saved[name];
	});

	/** The contact card first, then the rest. The card waits until the rest has been compared. */
	const send = async (isCardRetry = false) => {
		if (isSending.current) return;
		isSending.current = true;
		try {
			// Not from `saveError`: a press that stopped early has cleared it.
			const hasCard = card.hasWork();
			const pressed = card.snapshot();
			const first = async () => {
				const isSaved = await card.save(pressed);
				if (isSaved) {
					isCardNews.current = true;
					setIsCardSaved(true);
				}
				return isSaved;
			};
			// Both take what is on screen now. The card is not sent while the rest has a conflict.
			if (!(await form.save(hasCard ? { first } : {}))) return;
			isCardNews.current = false;
			setIsCardSaved(false);
			// Last, in the same toast: the form's own sentence knows nothing of the card. Try again
			// always gets an answer, also when a load has shown that the failed card arrived.
			if (hasCard || isCardRetry) {
				notify.success(saveResultText({ ...effect, audience: "visitors" }), { id: SAVED_TOAST_ID });
			}
		} finally {
			card.release();
			isSending.current = false;
		}
	};

	const handleSave = async () => {
		if (isSending.current) return;
		endUndo();

		// Both show what is wrong. The form's save sends nothing while it has errors.
		const next = normalize(f);
		// Before `validate`, which clears it.
		const isCardRetry = card.saveError !== null;
		const isCardValid = card.validate();
		if (Object.keys(validate(next, stored)).length > 0) {
			await form.save();
			return;
		}
		if (!isCardValid) return;

		const changed = changedNames(next, saved);
		// Changed elsewhere under the card's failure, where nobody reads it: only read, and show the text.
		if (
			form.changedElsewhere &&
			changed.some((name) => seenSaved.current?.[name] !== saved[name])
		) {
			await form.save({ first: async () => false });
			return;
		}

		const held = heldLegalFields(next, stored).filter((name) => changed.includes(name));
		const [firstHeld] = held;
		const hasOther = card.hasWork() || isCardRetry || form.saveError !== null;
		if (firstHeld && held.length === changed.length && !hasOther) {
			document.getElementById(`${LEGAL_ID[firstHeld]}-held`)?.focus();
			return;
		}
		if (card.hasHeld && changed.length === 0 && !hasOther) {
			document.getElementById("s-vc-held")?.focus();
			return;
		}

		const documents = agreed.current ? [] : unfinishedDocuments(next, saved);
		if (documents.length > 0) {
			setUnfinished(documents);
			setIsAsking(true);
			return;
		}
		await send(isCardRetry);
	};

	const handleDiscard = () => {
		setIsCardSaved(false);
		const typed = putAway.current;
		putAway.current = {};
		const isFormOnly = !card.isDirty && !card.hasHeld && !Object.values(typed).some(Boolean);
		if (isFormOnly && undone.length === 0) {
			card.reset();
			form.discard();
			return;
		}
		endUndo();
		const names = changedNames(f, saved);
		const edits = Object.fromEntries(names.map((name) => [name, f[name]]));
		const restoreCard = card.reset();
		form.reset();
		removeUndo.current = notify.undo("Changes discarded", () => {
			removeUndo.current = null;
			putAway.current = typed;
			restoreCard();
			setState((prev) => (prev ? { ...prev, ...edits } : prev));
			// The Undo has no timer, so the saved settings may have changed since. The form doesn't
			// say which fields its warning was for, so that one stays for all of them.
			const newest = latestSaved.current;
			setUndone(
				names.filter((name) => changedElsewhere || (newest && newest[name] !== saved[name])),
			);
		});
	};

	const formError = form.saveError && isCardSaved ? partlySaved(form.saveError) : form.saveError;
	const errorCount = form.errorCount + card.errorCount;

	return (
		<>
			<DesignForm
				root={root}
				bar={{
					isDirty: form.isDirty || card.isDirty || card.hasHeld,
					isSaving: form.isSaving || card.isSaving,
					errorCount,
					// Fields to fix are newer than a failure of the other half.
					saveError: errorCount > 0 ? null : (card.saveError ?? formError),
					changedElsewhere: changedElsewhere || card.changedElsewhere,
					announce: form.blurError ?? card.blurError,
					onSave: handleSave,
					onDiscard: handleDiscard,
				}}
			>
				<BrandingSection
					values={f}
					saved={saved}
					hidden={hidden}
					onChange={change}
					errors={errors}
					touch={touch}
					// As on the live page, a blank name is the account's own.
					profileName={
						settingsQuery.data?.profile_name?.trim() || pageQuery.data?.profile?.name || ""
					}
				/>

				<div id="privacy-banner" className="scroll-mt-20">
					<SectionCard
						icon={ShieldCheck}
						title="Privacy banner"
						description="Asks visitors before embeds load from other sites."
					>
						<ConsentSection
							enabled={f.consentBannerEnabled}
							hidden={hidden}
							bannerText={f.consentBannerText}
							privacyUrl={f.consentPrivacyUrl}
							categories={parseConsentCategories(f.consentCategories)}
							onEnabledChange={(consentBannerEnabled) => change({ consentBannerEnabled })}
							onBannerTextChange={(consentBannerText) => change({ consentBannerText })}
							onPrivacyUrlChange={(consentPrivacyUrl) => change({ consentPrivacyUrl })}
							onCategoriesChange={(categories) =>
								change({ consentCategories: serializeConsentCategories(categories) })
							}
							errors={errors}
							touch={touch}
						/>
					</SectionCard>
				</div>

				<div id="contact-card" className="scroll-mt-20">
					<SectionCard
						icon={Contact}
						title="Contact card"
						description="Lets visitors save your details to their phone."
					>
						<VCardSection form={card} />
					</SectionCard>
				</div>
			</DesignForm>

			<ConfirmDialog
				open={isAsking}
				onOpenChange={setIsAsking}
				title="Save with parts still in square brackets?"
				description={unfinishedText(unfinished, effect.mode)}
				cancelLabel="Keep editing"
				confirmLabel="Save with brackets"
				onConfirm={() => {
					agreed.current = true;
					// Not returned: the dialog closes, and the save bar shows the progress.
					void send();
				}}
				finalFocus={() => {
					const [first] = unfinished;
					return agreed.current || !first ? null : document.getElementById(LEGAL_ID[first.kind]);
				}}
			/>
		</>
	);
}
