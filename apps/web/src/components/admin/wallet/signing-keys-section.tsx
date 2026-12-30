"use client";

import { SECRET_MASK } from "@linkden/validators/settings-registry";
import { normalizeSigningMaterial, type WalletSigningKeys } from "@linkden/validators/wallet";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CircleDashed, Upload } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { LoadError } from "@/components/admin/load-error";
import { FieldGroup } from "@/components/admin/settings/field-group";
import { SecretInput, secretHint } from "@/components/admin/settings/secret-input";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { trpc } from "@/utils/trpc";
import { GUIDE_LINK, WALLET_GUIDE } from "./guide";
import {
	acceptSigningMaterial,
	isWholePem,
	readSigningFile,
	type SigningMaterialKind,
	type SigningMaterialResult,
} from "./signing-material";
import { ownReads, useWalletPart } from "./use-wallet-part";

/** The three files hold SECRET_MASK while a saved one is unchanged, "" for none, else new text. */
type KeysForm = Required<WalletSigningKeys>;
type KeyFile = "signerCert" | "signerKey" | "wwdrCert";

const LABELS: Record<keyof KeysForm, string> = {
	signerCert: "Signing certificate",
	signerKey: "Signing key",
	wwdrCert: "Apple WWDR certificate",
	teamId: "Team ID",
	passTypeId: "Pass type ID",
};
const ITEMS = Object.keys(LABELS) as Array<keyof KeysForm>;

const CERTIFICATE = {
	kind: "certificate",
	accept: ".pem,.cer,.crt",
	types: ".pem, .cer or .crt, up to 20 KB.",
} as const;
const FILES: ReadonlyArray<{
	name: KeyFile;
	kind: SigningMaterialKind;
	accept: string;
	types: string;
	/** What it is and where it comes from, while there is none. */
	help: string;
}> = [
	{
		name: "signerCert",
		...CERTIFICATE,
		help: "Your pass certificate, signer_cert.pem from step 4 of the guide. Paste the text, or choose the file.",
	},
	{
		name: "signerKey",
		kind: "privateKey",
		accept: ".pem,.key",
		types: ".pem or .key, RSA only, up to 20 KB.",
		help: "The private key of that certificate, signer_key.pem from step 4. Paste the text, or choose the file. A .p12 file won't work.",
	},
	{
		name: "wwdrCert",
		...CERTIFICATE,
		help: "Apple's own certificate, AppleWWDRCAG4.cer from step 4. Choose the file.",
	},
];
const PASS_TYPE_ID_MAX = 100;

function parseKeys(data: {
	hasSignerCert: boolean;
	hasSignerKey: boolean;
	hasWwdrCert: boolean;
	teamId: string;
	passTypeId: string;
}): KeysForm {
	const mask = (isSaved: boolean) => (isSaved ? SECRET_MASK : "");
	return {
		signerCert: mask(data.hasSignerCert),
		signerKey: mask(data.hasSignerKey),
		wwdrCert: mask(data.hasWwdrCert),
		teamId: data.teamId,
		passTypeId: data.passTypeId,
	};
}

/** The IDs the server has. One that wasn't changed is left as it is, also when it looks wrong. */
type SavedIds = Pick<KeysForm, "teamId" | "passTypeId"> | undefined;

const normalizeKeys = (form: KeysForm, saved: SavedIds): KeysForm => ({
	signerCert: normalizeSigningMaterial(form.signerCert),
	signerKey: normalizeSigningMaterial(form.signerKey),
	wwdrCert: normalizeSigningMaterial(form.wwdrCert),
	teamId: form.teamId === saved?.teamId ? form.teamId : form.teamId.trim().toUpperCase(),
	passTypeId: form.passTypeId === saved?.passTypeId ? form.passTypeId : form.passTypeId.trim(),
});

function keysErrors(form: KeysForm, saved: SavedIds): Record<string, string> {
	const errors: Record<string, string> = {};
	for (const { name, kind } of FILES) {
		if (form[name] === "" || form[name] === SECRET_MASK) continue;
		const result = acceptSigningMaterial(form[name], kind);
		if (!result.ok) errors[name] = result.error;
	}
	const teamId = form.teamId.trim().toUpperCase();
	if (teamId && form.teamId !== saved?.teamId && !/^[A-Z0-9]{10}$/.test(teamId)) {
		errors.teamId = "Enter the 10 letters and numbers of your Team ID.";
	}
	const passTypeId = form.passTypeId.trim();
	if (passTypeId && form.passTypeId !== saved?.passTypeId) {
		if (passTypeId.length > PASS_TYPE_ID_MAX) {
			errors.passTypeId = `Shorten this to ${PASS_TYPE_ID_MAX} characters or fewer.`;
		} else if (!/^pass\.[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*$/.test(passTypeId)) {
			errors.passTypeId =
				'Enter an identifier that starts with "pass.", like pass.com.example.linkden.';
		}
	}
	return errors;
}

/** Once saved, a key is only the mask here, so it leaves the page too. */
const settleKeys = (sent: KeysForm): KeysForm =>
	parseKeys({
		...sent,
		hasSignerCert: sent.signerCert !== "",
		hasSignerKey: sent.signerKey !== "",
		hasWwdrCert: sent.wwdrCert !== "",
	});

/** The mask stands for the saved key, so with none saved it stands for nothing. */
const fitKeys = (form: KeysForm, saved: KeysForm): KeysForm => {
	const wrong = FILES.filter(({ name }) => form[name] === SECRET_MASK && saved[name] === "");
	return wrong.length === 0
		? form
		: { ...form, ...Object.fromEntries(wrong.map(({ name }) => [name, ""])) };
};

/** What was pasted or chosen last and can't be used. It is not kept, only why. */
interface Refusal {
	from: "paste" | "file";
	error: string;
}

const keyReads = ownReads();

/** The signing keys: their form, their request and the check of what the server can use. */
export function useSigningKeys({
	root,
	onEdit,
}: {
	root: RefObject<HTMLElement | null>;
	onEdit?: () => void;
}) {
	const qc = useQueryClient();
	const query = useQuery({ ...trpc.wallet.getSigningKeys.queryOptions(), meta: keyReads.meta });
	// After the keys, so in a request of its own: opening certificates and a key takes the server
	// processing time, and if it runs out, only this answer is missing and not the whole page.
	const status = useQuery({
		...trpc.wallet.getSigningStatus.queryOptions(),
		enabled: query.isFetched,
		// The page shows a failed check itself, in the place of its answer.
		meta: { skipErrorToast: true },
	});
	const statusKey = trpc.wallet.getSigningStatus.queryOptions().queryKey;
	/** The last save, until a check that began after it has answered. `status` is older than that save. */
	const [uncheckedSave, setUncheckedSave] = useState<object | null>(null);
	/** Goes up when the check has answered about a save, so its result is read out. */
	const [checkedSaves, setCheckedSaves] = useState(0);
	const saveContext = useRef<{ deadline?: number }>({});
	const mutation = useMutation({
		...trpc.wallet.updateSigningKeys.mutationOptions({ trpc: { context: saveContext.current } }),
		// What was sent can hold the private key, so it does not stay in the cache.
		gcTime: 0,
	});
	/** Each stays until something else goes into that field. */
	const [refusals, setRefusals] = useState<Partial<Record<KeyFile, Refusal>>>({});
	const [newestRefusal, setNewestRefusal] = useState<string | null>(null);
	/** Goes up with each refusal, so the same words are read out again. */
	const [refusalCount, setRefusalCount] = useState(0);
	/** The newest read of each field. An older one, or one from before Discard, is dropped. */
	const reads = useRef<Partial<Record<KeyFile, object>>>({});
	useEffect(
		() => () => {
			reads.current = {};
		},
		[],
	);

	const { queryKey } = trpc.wallet.getSigningKeys.queryOptions();
	/** Until this has answered, nothing from an earlier check is shown as current. */
	const checkAgain = async (after?: Promise<unknown>) => {
		const save = {};
		setUncheckedSave(save);
		// The old answer goes at once: `uncheckedSave` is gone for someone who leaves the page, and
		// on coming back they would see that answer as current.
		qc.getQueryCache().find({ queryKey: statusKey })?.reset();
		await after;
		// A check that is still running may have begun before the save.
		await qc.cancelQueries({ queryKey: statusKey });
		await qc.resetQueries({ queryKey: statusKey });
		setUncheckedSave((newest) => (newest === save ? null : newest));
		setCheckedSaves((count) => count + 1);
	};
	/** What is saved now, after a save that may have arrived with only its answer lost. */
	const readKeys = async () => {
		await qc.cancelQueries({ queryKey });
		const options = trpc.wallet.getSigningKeys.queryOptions();
		// The save bar says that something is wrong.
		const read = { ...options, staleTime: 0, retry: false, meta: keyReads.meta };
		return keyReads.read(() => qc.fetchQuery(read));
	};
	const part = useWalletPart({
		data: query.data,
		loadedAt: query.dataUpdatedAt,
		parse: parseKeys,
		// No `read`: the server never sends a key back, so there is nothing to compare.
		cached: () => qc.getQueryData(queryKey),
		// The mask is never sent, so put back after a removal it may stand for a key that is gone.
		confirm: (next, names) =>
			FILES.some(({ name }) => names.has(name) && next[name] === SECRET_MASK) ? readKeys() : null,
		send: (next, { names, deadline }) => {
			const changes = Object.fromEntries(
				[...names]
					.map((name) => [name, next[name as keyof KeysForm]] as const)
					.filter(([, value]) => value !== SECRET_MASK),
			);
			if (Object.keys(changes).length === 0) return null;
			saveContext.current.deadline = deadline;
			return (
				mutation
					.mutateAsync(changes)
					.catch((error) => {
						// It may have arrived, with only its answer lost.
						void checkAgain(readKeys().catch(() => undefined));
						throw error;
					})
					// Also after a failure. The form still has what was typed.
					.finally(() => mutation.reset())
			);
		},
		settle: settleKeys,
		fit: fitKeys,
		normalize: (form) => normalizeKeys(form, query.data),
		validate: (form) => keysErrors(form, query.data),
		root,
		onEdit,
		onSaved: () => {
			const refreshed = qc.invalidateQueries({ queryKey });
			void checkAgain(refreshed);
			return refreshed;
		},
	});

	const setRefusal = (name: KeyFile, refusal?: Refusal) => {
		setRefusals((all) => ({ ...all, [name]: refusal }));
		setNewestRefusal(refusal ? `${LABELS[name]}: ${refusal.error}` : null);
		if (refusal) setRefusalCount((count) => count + 1);
	};
	/** A new value for a file field. What came before it, also a file still being read, is over. */
	const setMaterial = (name: KeyFile, value: string) => {
		delete reads.current[name];
		setRefusal(name);
		part.change({ [name]: value });
	};
	/** Keeps text that can be used. Anything else, such as a key in a certificate field, never gets in. */
	const receive = (name: KeyFile, from: Refusal["from"], result: SigningMaterialResult) => {
		if (result.ok) setMaterial(name, result.value);
		else {
			// A file still being read is older than this, so it is dropped as well.
			delete reads.current[name];
			setRefusal(name, { from, error: result.error });
		}
	};
	const chooseFile = async (name: KeyFile, kind: SigningMaterialKind, file: File) => {
		const read = {};
		reads.current[name] = read;
		// Gone while the new file is read.
		setRefusal(name);
		const result = await readSigningFile(file, kind);
		if (reads.current[name] === read) receive(name, "file", result);
	};
	const reset = () => {
		reads.current = {};
		setRefusals({});
		setNewestRefusal(null);
		return part.reset();
	};

	const isChecking = uncheckedSave !== null;
	const isError = !isChecking && status.isError;
	const data = isChecking ? undefined : status.data;
	const readyCount = data ? ITEMS.filter((item) => data[item]).length : null;
	return {
		...part,
		reset,
		query,
		status,
		/** The keys were saved and the check has not answered about that yet. */
		isChecking,
		checkedSaves,
		/** How many of the five the server can sign with; null before the check has answered. */
		readyCount,
		/** Every key is there and the server can sign with it. */
		isReady: !isError && readyCount === ITEMS.length,
		/** Something is there, but it can't be used. */
		hasProblem: !!data && ITEMS.some((item) => !data[item] && data.source[item] !== "missing"),
		/**
		 * Why the server can't use what is saved here and unchanged, as the start of the field's
		 * hint. "" when it can, or when the check has not looked at it.
		 */
		problemAt: (name: keyof KeysForm): string => {
			const value = part.form?.[name];
			// The form can be ahead of the check, and an item from the environment has no field.
			if (isError || !data || data[name] || data.source[name] !== "settings") return "";
			if (!value || value !== part.saved?.[name]) return "";
			const reason = PROBLEMS[name][data.problem?.[name] ?? "unreadable"];
			return `Saved, but it can't be used. ${reason ?? ""}`.trim();
		},
		refusals,
		setMaterial,
		receive,
		chooseFile,
		/** The newest refused file or paste, for the save bar's status line. */
		fileError: newestRefusal,
		refusalCount,
	};
}

type SigningKeys = ReturnType<typeof useSigningKeys>;

function KeyFileField({
	file: { name, kind, accept, types, help },
	keys,
	form,
	saved,
}: {
	file: (typeof FILES)[number];
	keys: SigningKeys;
	form: KeysForm;
	saved: KeysForm;
}) {
	const button = useRef<HTMLButtonElement>(null);
	const picker = useRef<HTMLInputElement>(null);
	const label = LABELS[name];
	const value = form[name];
	const isSaved = saved[name] === SECRET_MASK;
	const isChanged = value !== saved[name];
	const refusal = keys.refusals[name];
	const fileError = refusal?.from === "file" ? refusal.error : undefined;
	const pasteError = refusal?.from === "paste" ? refusal.error : undefined;
	const id = `wallet-${name}`;
	const set = (next: string) => keys.setMaterial(name, next);
	const isWhole = isWholePem(value, kind);

	const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		if (!file) return;
		void keys.chooseFile(name, kind, file);
		// The same file can then be chosen again.
		event.target.value = "";
		// Now, and not when the file has been read: the person may have moved on by then.
		button.current?.focus();
	};

	let hint = keys.problemAt(name) || secretHint(value, help);
	if (isSaved && value === "") {
		hint = "Will be removed when you save. If the server has its own copy, that one is used.";
	} else if (isChanged) {
		hint = isWhole ? "Not saved yet. Paste again to replace it." : "Not saved yet.";
	}

	return (
		<div className="space-y-2">
			<FormField
				id={id}
				label={label}
				hint={hint}
				error={pasteError ?? keys.errors[name]}
				onBlur={() => keys.touch(name, label)}
			>
				{(control) => (
					<SecretInput
						{...control}
						data-field={name}
						type={name === "signerKey" ? "password" : "text"}
						className="font-mono"
						// Whole PEM text shows as dots, like a saved one: in a one-line field it would lose
						// its line breaks with the next key press, and an encrypted key can't do without.
						value={isWhole ? SECRET_MASK : value}
						onValueChange={set}
						onDrop={(event) => {
							const text = event.dataTransfer.getData("text");
							if (!text) return;
							event.preventDefault();
							// Nothing but spaces changes nothing, here and below.
							if (!text.trim()) return;
							keys.receive(name, "paste", acceptSigningMaterial(text, kind));
						}}
						onPaste={(event) => {
							const text = event.clipboardData.getData("text");
							if (!text) return;
							event.preventDefault();
							if (!text.trim()) return;
							keys.receive(name, "paste", acceptSigningMaterial(text, kind));
						}}
					/>
				)}
			</FormField>
			<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
				<Button
					ref={button}
					variant="outline"
					size="sm"
					// With large text the words wrap instead of leaving the card.
					className="h-auto min-h-(--control-height-compact) max-w-full py-1 text-start whitespace-normal"
					aria-describedby={`${id}-types${fileError ? ` ${id}-file-error` : ""}`}
					onClick={() => picker.current?.click()}
				>
					<Upload aria-hidden="true" />
					Choose a file… <span className="sr-only">{label}</span>
				</Button>
				{isChanged ? (
					<Button
						variant="ghost"
						size="sm"
						// The request on its way has the change, so it can't be taken back until that is over.
						disabled={keys.isSaving}
						focusableWhenDisabled
						aria-label={`Undo the change to ${label}`}
						onClick={() => {
							set(saved[name]);
							// With nothing saved this button goes away.
							if (!isSaved) button.current?.focus();
						}}
					>
						Undo
					</Button>
				) : (
					isSaved && (
						<Button
							variant="ghost"
							size="sm"
							aria-label={`Remove ${label}`}
							onClick={() => set("")}
						>
							Remove
						</Button>
					)
				)}
				<span id={`${id}-types`} className="text-helper text-muted-foreground max-sm:basis-full">
					{types}
				</span>
				<input
					ref={picker}
					type="file"
					accept={accept}
					hidden
					aria-label={`${label} file`}
					onChange={choose}
				/>
			</div>
			{fileError && (
				<p id={`${id}-file-error`} className="flex gap-2 text-helper text-destructive">
					<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
					<span className="min-w-0">{fileError}</span>
				</p>
			)}
		</div>
	);
}

const STATES = {
	added: { text: "Added", icon: CircleCheck, tone: "text-success" },
	env: { text: "From environment", icon: CircleCheck, tone: "text-success" },
	unusable: { text: "Can't be used", icon: CircleAlert, tone: "text-destructive" },
	missing: { text: "Missing", icon: CircleDashed, tone: "text-muted-foreground" },
	/** The same rows as with an answer, so the form below does not jump after a save. */
	checking: { text: "Checking…", icon: CircleDashed, tone: "text-muted-foreground" },
} as const;

/** Why an item can't be used and what to do, by the code of the signing check. */
const PROBLEMS: Record<keyof KeysForm, Partial<Record<string, string>>> = {
	signerCert: {
		unreadable: "Replace it with a .pem, .cer or .crt certificate.",
		expired: "It has expired. Make a new one at Apple, then replace the certificate and the key.",
		notYet: "It isn't valid yet. Check its dates at Apple.",
	},
	signerKey: {
		unreadable: "Replace it with an RSA private key in PEM format. A .p12 file won't work.",
		password:
			"LinkDen can't open it. Check WALLET_SIGNER_KEY_PASSPHRASE on the server, or add a key without a password.",
		otherCertificate:
			"It doesn't belong to the signing certificate. Export both together again, then replace both.",
	},
	wwdrCert: {
		unreadable: "Replace it with a .pem, .cer or .crt certificate.",
		expired: "It has expired. Replace it with Apple's current WWDR certificate.",
		otherIssuer:
			"It isn't the one your signing certificate needs. The guide shows which to download.",
	},
	teamId: {
		otherTeam:
			"It isn't the team of your signing certificate. Check it under Membership details at Apple.",
	},
	passTypeId: {
		otherPassType:
			"It isn't the identifier of your signing certificate. Use the one you made the certificate for.",
	},
};

/** The five things the signature needs, and where the server has each from. */
function SigningStatus({
	status,
	isReady,
	isChecking,
	readyCount,
	checkedSaves,
}: Pick<SigningKeys, "status" | "isReady" | "isChecking" | "readyCount" | "checkedSaves">) {
	const { isError, isFetching } = status;
	const data = isChecking ? undefined : status.data;
	if (isError && !isChecking) {
		return (
			<LoadError
				title="Couldn't check your signing keys"
				onRetry={() => void status.refetch()}
				isRetrying={isFetching}
			/>
		);
	}
	if (!data && !isChecking) {
		return (
			<p role="status" className="text-helper text-muted-foreground">
				Checking signing keys…
			</p>
		);
	}
	const stateOf = (item: keyof KeysForm) => {
		if (!data) return STATES.checking;
		const source = data.source[item];
		if (source === "missing") return STATES.missing;
		if (!data[item]) return STATES.unusable;
		return source === "env" ? STATES.env : STATES.added;
	};
	let next = "";
	if (isReady) {
		next =
			"LinkDen can sign the pass. To check that Apple accepts it, open a downloaded pass in Wallet.";
	} else if (data && ITEMS.some((item) => data.source[item] === "missing")) {
		next =
			"Add what is missing below, or set it as an environment variable on the server. What you add here wins.";
	}
	return (
		<div className="space-y-3">
			<ul
				aria-label="What signing needs"
				className="@container/signing-items divide-y divide-border"
			>
				{ITEMS.map((item) => {
					const state = stateOf(item);
					const { text, icon: Icon, tone } = state;
					const reason =
						state === STATES.unusable && PROBLEMS[item][data?.problem?.[item] ?? "unreadable"];
					return (
						// Large text on a small screen: the state goes under the name.
						<li
							key={item}
							className="flex items-start justify-between gap-4 py-2 text-ui @max-[15rem]/signing-items:flex-col @max-[15rem]/signing-items:gap-1"
						>
							<span className="min-w-0">
								{LABELS[item]}
								{reason && (
									<span className="block text-helper wrap-anywhere text-muted-foreground">
										{reason}
									</span>
								)}
							</span>
							<span className="flex min-h-5 shrink-0 items-center gap-2 text-helper text-muted-foreground">
								<Icon className={`size-3.5 ${tone}`} aria-hidden="true" />
								{text}
							</span>
						</li>
					);
				})}
			</ul>
			{/* Always here, so its words are read out. After a save, how the check ended is said once. */}
			<p role="status" className={isChecking ? "text-helper text-muted-foreground" : "sr-only"}>
				{isChecking ? (
					"Checking signing keys…"
				) : (
					<span key={checkedSaves}>
						{checkedSaves > 0 && `${readyCount} of 5 signing items are ready.`}
					</span>
				)}
			</p>
			<p className="text-helper text-muted-foreground">
				{next}{" "}
				<a
					href={`${WALLET_GUIDE}#4-extract-pem-files`}
					target="_blank"
					rel="noopener"
					className={GUIDE_LINK}
				>
					How to make these files
					<span className="sr-only"> (opens in new tab)</span>
				</a>
			</p>
		</div>
	);
}

/** The keys that sign the pass. The page's save bar saves them, before the design. */
export function SigningKeysSection({ keys }: { keys: SigningKeys }) {
	const { form, saved, errors, touch, change } = keys;
	if (!form || !saved) return null;
	return (
		<div className="space-y-6">
			<SigningStatus {...keys} />
			{FILES.map((file) => (
				<KeyFileField key={file.name} file={file} keys={keys} form={form} saved={saved} />
			))}
			<FieldGroup columns={2}>
				<FormField
					id="wallet-teamId"
					label={LABELS.teamId}
					hint={
						keys.problemAt("teamId") ||
						"10 letters and numbers, under Membership details in your Apple Developer account."
					}
					error={errors.teamId}
					onBlur={() => touch("teamId", LABELS.teamId)}
				>
					{(control) => (
						<Input
							{...control}
							data-field="teamId"
							autoComplete="off"
							autoCapitalize="characters"
							spellCheck={false}
							value={form.teamId}
							onChange={(event) => change({ teamId: event.target.value })}
						/>
					)}
				</FormField>
				<FormField
					id="wallet-passTypeId"
					label={LABELS.passTypeId}
					hint={
						keys.problemAt("passTypeId") ||
						`Starts with "pass." It's the identifier from step 1 of the guide. At Apple it's under Identifiers.`
					}
					error={errors.passTypeId}
					onBlur={() => touch("passTypeId", LABELS.passTypeId)}
				>
					{(control) => (
						<Input
							{...control}
							data-field="passTypeId"
							autoComplete="off"
							autoCapitalize="none"
							spellCheck={false}
							value={form.passTypeId}
							onChange={(event) => change({ passTypeId: event.target.value })}
						/>
					)}
				</FormField>
			</FieldGroup>
			<p className="text-helper text-muted-foreground">
				If your signing key has a password, set it on the server as{" "}
				<code className="rounded-sm bg-muted px-1 font-mono wrap-anywhere">
					WALLET_SIGNER_KEY_PASSPHRASE
				</code>
				. You can't enter it here. Or make the key without a password, as in step 4 of the guide.
			</p>
		</div>
	);
}
