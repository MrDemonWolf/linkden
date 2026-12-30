"use client";

import { env } from "@linkden/env/web";
import { PASS_FIELD_LIMITS, withProfileFallback } from "@linkden/validators/wallet";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	CircleAlert,
	CircleCheck,
	CircleDashed,
	Download,
	KeyRound,
	PenLine,
	WalletCards,
} from "lucide-react";
import Link from "next/link";
import { type MouseEvent, useCallback, useEffect, useRef, useState } from "react";
import { DesignForm, DesignLoading } from "@/components/admin/appearance/design-form";
import { LoadError } from "@/components/admin/load-error";
import { usePreviewSlot } from "@/components/admin/preview-slot";
import { SectionCard } from "@/components/admin/section-header";
import { mutationErrorMessage } from "@/components/admin/settings/mutation-error";
import { GUIDE_LINK, WALLET_GUIDE } from "@/components/admin/wallet/guide";
import { SigningKeysSection, useSigningKeys } from "@/components/admin/wallet/signing-keys-section";
import { WalletBuilderSection } from "@/components/admin/wallet/wallet-builder-section";
import { readConfigNow, useWalletDesign } from "@/components/admin/wallet/wallet-design";
import { readRows, type WalletForm } from "@/components/admin/wallet/wallet-form";
import { type PassZone, WalletPassPreview } from "@/components/admin/wallet-pass-preview";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Switch } from "@/components/ui/switch";
import { focusFirstInvalid } from "@/lib/focus-first-invalid";
import { notify, SAVED_TOAST_ID } from "@/lib/notify";
import { SAVE_TIMEOUT_MS, saveResultText } from "@/lib/save-result";
import { cn } from "@/lib/utils";
import { normalizeHex } from "@/lib/validate";
import { trpc } from "@/utils/trpc";

/** `problem`: something is there, but it can't be used. */
type SetupState = "checking" | "ready" | "missing" | "problem" | "unavailable";

const SETUP = {
	checking: { text: "Checking setup", tone: "neutral", icon: CircleDashed },
	ready: { text: "Ready", tone: "success", icon: CircleCheck },
	missing: { text: "Not set up", tone: "warning", icon: CircleAlert },
	problem: { text: "Needs attention", tone: "warning", icon: CircleAlert },
	unavailable: { text: "Unavailable", tone: "neutral", icon: CircleAlert },
} as const;

/** Why downloads can't be turned on yet. */
const BLOCKED: Record<Exclude<SetupState, "ready">, string> = {
	checking: "Checking your signing keys…",
	missing: "To turn this on, first add the signing keys below.",
	problem: "To turn this on, first fix the signing keys below.",
	unavailable: "This can't be turned on until your signing keys have been checked.",
};

const CANT_SIGN =
	"Downloads are on, but the pass can't be signed yet. Finish the signing keys below, or turn this off.";
/** Why there is no download while downloads are on. */
const NO_DOWNLOAD: typeof BLOCKED = {
	checking: BLOCKED.checking,
	missing: CANT_SIGN,
	problem: CANT_SIGN,
	unavailable:
		"Your signing keys couldn't be checked, so there is no download right now. Try again under Signing keys.",
};

/** What `generatePreview` knows that the form doesn't. */
interface PassProfile {
	profile?: { name?: string | null; email?: string | null } | null;
	showName?: boolean;
	showEmail?: boolean;
}

/** The signed pass fills an empty main field and second row from the profile. */
const passFields = (form: WalletForm, { profile, showName, showEmail }: PassProfile) => {
	// Stored fields can repeat a key, and the row's id never does.
	const fields = (zone: PassZone) =>
		readRows(form, zone)
			.slice(0, PASS_FIELD_LIMITS[zone])
			.map(({ id, label, value }) => ({ key: id, label, value }));
	return {
		headerFields: fields("header"),
		auxiliaryFields: fields("auxiliary"),
		backFields: fields("back"),
		...withProfileFallback(
			{ primaryFields: fields("primary"), secondaryFields: fields("secondary") },
			profile,
			{ showName: showName ?? true, showEmail: showEmail ?? true },
		),
	};
};

/**
 * The text that came last. An older error of one part then doesn't hide a newer one of
 * another. Set during the render, so it is in the same one as the error count.
 */
function useNewest(blurErrors: (string | null)[], refusal: string | null, refusals: number) {
	const texts = [...blurErrors, refusal];
	const [seen, setSeen] = useState({ texts, refusals });
	const [newest, setNewest] = useState<string | null>(null);
	// A refusal with the same words as the last one is new too.
	const isRefused = refusals !== seen.refusals;
	if (isRefused || texts.some((text, index) => text !== seen.texts[index])) {
		const added = isRefused
			? refusal
			: texts.find((text, index) => text !== null && text !== seen.texts[index]);
		setSeen({ texts, refusals });
		if (added) setNewest(added);
		else if (!texts.includes(newest)) setNewest(null);
	}
	return newest;
}

/** Settings → Wallet pass: downloads, the pass design and the keys that sign it. */
export default function WalletSettingsPage() {
	const root = useRef<HTMLFormElement>(null);
	const [highlightedZone, setHighlightedZone] = useState<PassZone | null>(null);

	/** Undo for a Discard, of both halves at once. It ends at the next edit or save. */
	const removeUndo = useRef<(() => void) | null>(null);
	const endUndo = useCallback(() => {
		removeUndo.current?.();
		removeUndo.current = null;
	}, []);
	useEffect(() => endUndo, [endUndo]);

	const isRunning = useRef(false);
	const [isSending, setIsSending] = useState(false);
	/** A save got the keys through, and the design is still waiting. */
	const areKeysSaved = useRef(false);
	// Each half focuses its own first error, and the last hook wins: the design's. That is right
	// while the design comes first on the page. `topError` is for the other order.
	const keys = useSigningKeys({ root, onEdit: endUndo });
	const design = useWalletDesign({
		root,
		onEdit: endUndo,
		isBarTaken: isSending || keys.errorCount > 0 || keys.saveError !== null,
	});
	const { form } = design;
	const isPending =
		isSending || keys.isDirty || design.isDirty || !!keys.saveError || !!design.saveError;
	useEffect(() => {
		if (!isPending) areKeysSaved.current = false;
	}, [isPending]);
	const [topError, setTopError] = useState<object | null>(null);
	useEffect(() => {
		if (!topError) return;
		const frame = requestAnimationFrame(() => {
			if (root.current) focusFirstInvalid(root.current);
		});
		return () => cancelAnimationFrame(frame);
	}, [topError]);

	/**
	 * Setup first while it is incomplete. Decided once, from the first answer of the signing
	 * check, so a save never moves a card under the pointer.
	 */
	const [keysFirst, setKeysFirst] = useState<boolean | null>(null);
	if (keysFirst === null && (keys.status.data || keys.status.isError)) {
		setKeysFirst(!keys.isReady);
	}

	const announce = useNewest([design.blurError, keys.blurError], keys.fileError, keys.refusalCount);

	const previewQuery = useQuery(trpc.wallet.generatePreview.queryOptions());
	const preview = previewQuery.data;
	const hasFailed = (!preview && previewQuery.isError) || (!form && design.query.isError);
	usePreviewSlot({
		size: "wide",
		preview: hasFailed ? (
			<LoadError
				title="Couldn't load your Wallet preview"
				onRetry={() =>
					void Promise.all([!preview && previewQuery.refetch(), !form && design.query.refetch()])
				}
				isRetrying={previewQuery.isFetching || design.query.isFetching}
			/>
		) : !form || !preview ? (
			<p role="status" className="py-6 text-center text-helper text-muted-foreground">
				Loading your Wallet preview…
			</p>
		) : (
			// Bottom padding: the preview column scrolls, so it would clip the card's shadow.
			<div className="mx-auto w-full max-w-[349px] self-start max-sm:pt-4 lg:mx-0 lg:pb-12">
				<WalletPassPreview
					backgroundColor={normalizeHex(form.backgroundColor) ?? undefined}
					foregroundColor={normalizeHex(form.foregroundColor) ?? undefined}
					labelColor={normalizeHex(form.labelColor) ?? undefined}
					logoUrl={form.logoUrl || undefined}
					thumbnailUrl={form.thumbnailUrl || undefined}
					stripUrl={form.stripUrl || undefined}
					organizationName={form.organizationName}
					qrUrl={env.NEXT_PUBLIC_SITE_URL}
					showQrCode={form.showQrCode}
					highlightedZone={highlightedZone}
					{...passFields(form, preview)}
				/>
			</div>
		),
	});

	if (!form || !keys.form || keysFirst === null) {
		return (
			<DesignLoading
				name="Wallet pass"
				cards={3}
				isError={(!form && design.query.isError) || (!keys.form && keys.query.isError)}
				refetch={() =>
					Promise.all([!form && design.query.refetch(), !keys.form && keys.query.refetch()])
				}
			/>
		);
	}

	/** The keys first, then the design. */
	const handleSave = async () => {
		if (isRunning.current) return;
		// Before `validate`, which tidies: a space typed after a value still gets its "Changes saved".
		const hasKeys = keys.hasUnsent();
		const hasDesign = design.hasUnsent();
		// A load may have shown meanwhile that the failed save did arrive. That is said too.
		const hasFailed = !!keys.saveError || !!design.saveError;
		// Both show what is wrong before anything is sent.
		const isKeysValid = keys.validate();
		const isDesignValid = design.validate();
		if (!isKeysValid && !isDesignValid && keysFirst) setTopError({});
		if (!isKeysValid || !isDesignValid) return;
		endUndo();
		design.endTemplateUndo();

		isRunning.current = true;
		setIsSending(true);
		// Both parts as they are now: the design is sent only once the keys have saved.
		design.hold();
		try {
			if (hasKeys) {
				if ((await keys.save()) !== "saved") return;
				areKeysSaved.current = true;
			}
			// Also on each further try that fails, until the design is saved or discarded.
			const lead = areKeysSaved.current
				? "Signing keys saved. Couldn't save the pass design."
				: undefined;
			const result = hasDesign ? await design.save(lead) : "saved";
			// The bar says why it stopped, but not that the keys are stored.
			if (result === "stopped" && hasKeys) {
				notify.success("Signing keys saved", { id: SAVED_TOAST_ID });
			}
			if (result !== "saved") return;
			areKeysSaved.current = false;
			if (hasKeys || hasDesign || hasFailed) {
				const text = saveResultText({ mode: undefined, canPublish: false, audience: "owner" });
				notify.success(text, { id: SAVED_TOAST_ID });
			}
		} finally {
			design.release();
			isRunning.current = false;
			setIsSending(false);
		}
	};

	const handleDiscard = () => {
		endUndo();
		design.endTemplateUndo();
		areKeysSaved.current = false;
		const hasEdits = keys.isEdited || design.isEdited;
		const restoreKeys = keys.reset();
		const restoreDesign = design.reset();
		// With only a failed save left there is nothing to bring back.
		if (!hasEdits) return;
		removeUndo.current = notify.undo("Changes discarded", () => {
			removeUndo.current = null;
			restoreKeys();
			restoreDesign();
		});
	};

	let setup: SetupState = "missing";
	if (keys.isChecking) setup = "checking";
	else if (keys.status.isError) setup = "unavailable";
	else if (!keys.status.data) setup = "checking";
	else if (keys.isReady) setup = "ready";
	else if (keys.hasProblem) setup = "problem";

	const errorCount = design.errorCount + keys.errorCount;
	/**
	 * Whether the pass takes the account's name or email comes from the saved settings, never from
	 * the preview's request: a person must know it also when that is slow or fails. The preview
	 * only adds the address.
	 */
	const config = design.query.data;
	const showsName = config?.wallet_show_name !== "false" && preview?.profile?.name !== "";
	const showsEmail = config?.wallet_show_email !== "false";
	const email = preview?.profile?.email;
	const atEmail = email ? `, ${email}` : "";
	const isRowEmpty = (of: WalletForm | null) => !!of && readRows(of, "secondary").length === 0;
	let emailNote: string | null = null;
	if (showsEmail && isRowEmpty(design.saved) && !design.isUnsure) {
		emailNote = `This pass has the email you sign in with${atEmail}. To keep it off, add a field to the second row.`;
	} else if (
		showsEmail &&
		design.isUnsure &&
		(isRowEmpty(design.saved) || isRowEmpty(design.unsureForm))
	) {
		emailNote = `The file may have the email you sign in with${atEmail}.`;
	}

	const bar = {
		isDirty: design.isDirty || keys.isDirty,
		isSaving: isSending,
		errorCount,
		// Fields to fix are newer than a failure of the other half.
		saveError: errorCount > 0 ? null : (keys.saveError ?? design.saveError),
		changedElsewhere: design.changedElsewhere,
		announce,
		announceCount: keys.refusalCount,
		onSave: handleSave,
		onDiscard: handleDiscard,
	};

	const designCard = (
		<SectionCard key="design" icon={PenLine} title="Pass design">
			<WalletBuilderSection
				design={{ ...design, form }}
				onZoneFocus={setHighlightedZone}
				emptyNotes={{
					primary: showsName ? "Until then the pass shows the name on your account." : undefined,
					secondary: showsEmail
						? `Until then the pass shows the email you sign in with${atEmail}. To keep it off, add a field here.`
						: undefined,
				}}
			/>
		</SectionCard>
	);
	const keysCard = (
		<SectionCard
			key="keys"
			icon={KeyRound}
			title="Signing keys"
			description="Certificates from your Apple Developer account. Apple requires them to sign the pass."
		>
			<SigningKeysSection keys={keys} />
		</SectionCard>
	);

	return (
		<div className="space-y-6">
			<DownloadsCard
				isOn={design.query.data?.wallet_pass_enabled === "true"}
				setup={setup}
				isSettingUp={keysFirst}
				readyCount={keys.status.isError ? null : keys.readyCount}
				note={
					design.isUnsure
						? "Couldn't check whether your last changes were saved. Look at the file before you send it to anyone."
						: design.isDirty || keys.isDirty
							? "You have unsaved changes. The file has your last saved design, not what the preview shows."
							: null
				}
				emailNote={emailNote}
			/>
			<DesignForm root={root} bar={bar}>
				{/* In the page itself, not with CSS, so that Tab and screen readers have the same order. */}
				{keysFirst ? [keysCard, designCard] : [designCard, keysCard]}
			</DesignForm>
		</div>
	);
}

const DOWNLOADS_TOAST = "wallet-downloads";
const DOWNLOADS_UNKNOWN = "Couldn't check whether downloads are on.";
/** Sonner removes a pressed toast after 200ms and two animation frames, and a new one with the
 * same id along with it. */
const TOAST_LEAVES_MS = 400;

// Both outlive the card: a change or a check goes on after the page is left, and must know of a
// press made after coming back.
/** The `wanted` of the switch that was pressed last, while its change runs. An older one stops. */
let newestPress: object | null = null;
/** Goes up with each press and each check, so an older check says nothing. */
let turn = 0;

function saveFile(file: Blob, name: string) {
	const url = URL.createObjectURL(file);
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	URL.revokeObjectURL(url);
}

/** What to do about a refused download. */
async function refusalText(res: Response) {
	if (res.status === 401) return "You're signed out.";
	if (res.status === 404) return "Turn on Allow downloads, then try again.";
	if (res.status === 429) return "Wait a minute and try again.";
	// The server's own sentence. Anything else with this status is not meant for a person.
	if (res.status === 503 && res.headers.get("Content-Type")?.startsWith("text/plain")) {
		return res.text();
	}
	return "Try again.";
}

/** Outside the form: its switch takes effect right away and never counts as an unsaved change. */
function DownloadsCard({
	isOn,
	setup,
	isSettingUp,
	readyCount,
	note,
	emailNote,
}: {
	isOn: boolean;
	setup: SetupState;
	/** Signing was not ready when the page opened. Stays for the visit, so nothing moves. */
	isSettingUp: boolean;
	/** How many of the five signing items are ready; null while that is not known. */
	readyCount: number | null;
	/** Why the file may differ from what is on screen. */
	note: string | null;
	/** Says that the saved pass has the sign-in email, while it has or may have. */
	emailNote: string | null;
}) {
	const qc = useQueryClient();
	// One after the other, also after leaving the page and coming back: the last press is the last one saved.
	const save = useMutation({
		...trpc.wallet.updateConfig.mutationOptions(),
		scope: { id: "wallet_pass_enabled" },
	});
	/** What the person just chose, until the server has answered. */
	const [chosen, setChosen] = useState<boolean | null>(null);
	const isShownOn = chosen ?? isOn;
	/** The newest choice while a request runs. A second press waits for its turn, so the last one wins. */
	const wanted = useRef<boolean | null>(null);

	const { queryKey } = trpc.wallet.getConfig.queryOptions();
	/** What the server has now; null when that can't be read. */
	const readStored = () =>
		readConfigNow(qc)
			.then((stored) => stored.wallet_pass_enabled === "true")
			.catch(() => null);
	const say = (isStored: boolean) => {
		notify.dismiss(DOWNLOADS_TOAST);
		notify.saved(`Downloads are ${isStored ? "on" : "off"}`, { canPublish: false });
	};
	/** Try again, when nobody knows what is stored: asks, and changes nothing. */
	const check = async () => {
		// A change that is running gives its own answer, and needs its own read.
		if (newestPress) return;
		const mine = ++turn;
		// The pressed toast fades out, and would take a new one with the same id along.
		const isGone = new Promise((done) => setTimeout(done, TOAST_LEAVES_MS));
		const [stored] = await Promise.all([readStored(), isGone]);
		// So does a press made meanwhile, also one that is done by now: this read is older.
		if (turn !== mine) return;
		if (stored === null) {
			notify.error(DOWNLOADS_UNKNOWN, { id: DOWNLOADS_TOAST, retry: () => void check() });
		} else say(stored);
	};

	const change = async (enabled: boolean) => {
		turn += 1;
		newestPress = wanted;
		setChosen(enabled);
		const isRunning = wanted.current !== null;
		wanted.current = enabled;
		if (isRunning) return;
		/** The choice that was sent last. */
		let sent = enabled;
		const isNewest = () => newestPress === wanted;
		try {
			do {
				sent = wanted.current ?? sent;
				try {
					await save.mutateAsync({ enabled: sent });
					const stored = String(sent);
					// Not an answer of the server: after a failed design save, only that shows whether it arrived.
					const updatedAt = qc.getQueryState(queryKey)?.dataUpdatedAt;
					qc.setQueryData(queryKey, (old) => old && { ...old, wallet_pass_enabled: stored }, {
						updatedAt,
					});
				} catch (error) {
					// A newer choice is sent whatever became of this one: it may have arrived, with only
					// its answer lost. With no newer one, a read tells.
					if (!isNewest() || wanted.current !== sent) continue;
					const stored = await readStored();
					if (!isNewest() || wanted.current !== sent || stored === sent) continue;
					if (stored === null) {
						notify.error(mutationErrorMessage(error, DOWNLOADS_UNKNOWN), {
							id: DOWNLOADS_TOAST,
							retry: () => void check(),
						});
						return;
					}
					const failed = `Couldn't turn downloads ${sent ? "on" : "off"}. Try again.`;
					notify.error(mutationErrorMessage(error, failed), { id: DOWNLOADS_TOAST });
					return;
				}
			} while (isNewest() && wanted.current !== sent);
			// The newer press gives the answer.
			if (!isNewest()) return;
			say(sent);
			void qc.invalidateQueries({ queryKey });
		} finally {
			if (isNewest()) newestPress = null;
			wanted.current = null;
			setChosen(null);
		}
	};

	const isDownloading = useRef(false);
	/** Left to itself, a download link says nothing when the server refuses. */
	const download = async (event: MouseEvent<HTMLAnchorElement>) => {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		if (isDownloading.current) return;
		isDownloading.current = true;
		const link = event.currentTarget;
		notify.dismiss(DOWNLOADS_TOAST);
		// The old toast fades out, and would take a new one with the same id along.
		const isGone = new Promise((done) => setTimeout(done, TOAST_LEAVES_MS));
		let failure: string | null = "Check your connection and try again.";
		try {
			const res = await fetch("/api/admin/wallet-pass", {
				credentials: "include",
				// Without an answer, every later press would wait too.
				signal: AbortSignal.timeout(SAVE_TIMEOUT_MS),
			});
			if (res.ok) {
				const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
				saveFile(await res.blob(), name ?? "linkden.pkpass");
				failure = null;
			} else failure = await refusalText(res);
			if (res.status === 401) {
				void import("@/hooks/use-admin-session").then((session) => session.reportSignedOut());
			} else if (res.status === 404) {
				// The link goes with the next read, and the switch is what to press.
				if (document.activeElement === link) document.getElementById("wallet-downloads")?.focus();
				void qc.invalidateQueries({ queryKey });
			}
		} catch {
			// `failure` says it.
		}
		if (failure) {
			await isGone;
			notify.error(`Couldn't download the pass. ${failure}`, { id: DOWNLOADS_TOAST });
		}
		isDownloading.current = false;
	};

	const { text, tone, icon } = SETUP[setup];
	const rest =
		readyCount === 5
			? `signing items are ready. ${
					isOn ? "You can download your pass." : "Turn on Allow downloads to get your pass."
				}`
			: "signing items are ready.";
	return (
		<SectionCard
			icon={WalletCards}
			title="Apple Wallet pass"
			action={
				<Badge tone={tone} icon={icon}>
					{text}
				</Badge>
			}
		>
			<div className="space-y-4">
				<p className="text-helper text-muted-foreground">
					A card for Apple Wallet with your contact details and a QR code to your page. Only you can
					download it, here. Keep it on your phone, or send it to people yourself. To let visitors
					save your details from your page, set up a{" "}
					<Link href="/admin/design/branding" className={GUIDE_LINK}>
						contact card
					</Link>
					.
				</p>
				{isSettingUp && (
					<div className="space-y-2 text-helper text-muted-foreground">
						<h3 className="text-ui font-medium text-foreground">Set it up once</h3>
						<p>
							You need a paid Apple Developer Program membership and a Mac. The first five steps of
							the guide get you the signing files. You do them once, and again when the certificate
							expires.
						</p>
						<p>Start with step 1, a pass type ID. Step 5 brings you back to Signing keys below.</p>
						<p>
							<a
								href={`${WALLET_GUIDE}#setup-guide`}
								target="_blank"
								rel="noopener"
								className={GUIDE_LINK}
							>
								Open the setup guide
								<span className="sr-only"> (opens in new tab)</span>
							</a>
						</p>
						{readyCount !== null && (
							<p>
								<span className="font-medium text-foreground tabular-nums">
									{readyCount === 5 ? "All 5" : `${readyCount} of 5`}
								</span>{" "}
								{rest}
							</p>
						)}
					</div>
				)}
				<FormField
					id="wallet-downloads"
					label="Allow downloads"
					layout="switch"
					hint={
						<>
							Lets you download the signed pass here. Visitors can't. Takes effect right away.
							{setup !== "ready" && (
								<span className="mt-1 block">{(isShownOn ? NO_DOWNLOAD : BLOCKED)[setup]}</span>
							)}
						</>
					}
				>
					{(control) => (
						<Switch
							{...control}
							checked={isShownOn}
							onCheckedChange={(next) => void change(next)}
							disabled={!isShownOn && setup !== "ready"}
						/>
					)}
				</FormField>
				{isOn && setup === "ready" && (
					<div className="space-y-2 text-helper text-muted-foreground">
						<a
							href="/api/admin/wallet-pass"
							download
							onClick={(event) => void download(event)}
							// `cn` drops the base's transparent border, which would hide the outline.
							// With large text the words wrap instead of leaving the card.
							className={cn(
								buttonVariants({ variant: "outline" }),
								"h-auto min-h-(--control-height) max-w-full py-1 text-start whitespace-normal",
							)}
							aria-describedby={
								[note && "wallet-download-note", emailNote && "wallet-download-email"]
									.filter(Boolean)
									.join(" ") || undefined
							}
						>
							<Download aria-hidden="true" />
							Download pass
						</a>
						{note && <p id="wallet-download-note">{note}</p>}
						{emailNote && (
							<p id="wallet-download-email" className="wrap-anywhere">
								{emailNote}
							</p>
						)}
					</div>
				)}
			</div>
		</SectionCard>
	);
}
