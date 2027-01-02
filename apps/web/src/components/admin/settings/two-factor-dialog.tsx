"use client";

import { Checkbox } from "@linkden/ui";
import { CircleAlert, Copy, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
	type AuthError,
	AuthFormError,
	AuthFormStatus,
	useAuthErrors,
} from "@/components/admin/auth-form";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	useBusyLock,
} from "@/components/ui/dialog";
import { type FieldControlProps, FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Skeleton } from "@/components/ui/skeleton";
import { useBackToClose } from "@/hooks/use-back-to-close";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useVisibleErrors } from "@/hooks/use-visible-errors";
import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/notify";
import { saveFile } from "@/lib/save-file";
import { type AccountFailure, accountFailure, NO_ANSWER } from "./password-form";

type Step = "password" | "key" | "codes";
/** Turn two-factor sign-in on or off, or get new backup codes while it is on. */
export type TwoFactorMode = "on" | "off" | "renew";

const TITLES: Record<TwoFactorMode, string> = {
	on: "Turn on two-factor sign-in",
	off: "Turn off two-factor sign-in",
	renew: "Get new backup codes",
};

const DESCRIPTIONS: Record<Step | "off" | "renew" | "renewed", string> = {
	password:
		"Step 1 of 3. After your password, you'll type a code from an authenticator app. Backup codes work too. Email sign-in links don't work while it's on. Devices that are already signed in stay signed in. To sign them out, change your password.",
	key: "Step 2 of 3. Add LinkDen to your authenticator app, then enter the 6-digit code it shows.",
	codes:
		"Step 3 of 3. Two-factor sign-in is on. Save these codes in case you lose your phone. Each one works once, and LinkDen won't show them again.",
	off: "Enter your current password. After this, you sign in without a code.",
	renew:
		"Enter your current password. Your old backup codes stop working as soon as you get new ones.",
	renewed:
		"Your old backup codes no longer work. Save these new ones in case you lose your phone. Each one works once, and LinkDen won't show them again.",
};
/** In place of the codes step's own words while nobody knows whether the code was accepted. */
const CODES_UNSURE =
	"Step 3 of 3. LinkDen didn't get an answer, so two-factor sign-in may be on. Save these codes in case it is. Each one works once.";

/** The base32 secret in an otpauth:// address: what an app's "enter a key" screen asks for. */
function setupKey(uri: string): string {
	try {
		return new URL(uri).searchParams.get("secret") || uri;
	} catch {
		return uri;
	}
}

const isTouch = () => window.matchMedia?.("(pointer: coarse)").matches ?? false;

interface TwoFactorDialogProps {
	/** What the person asked for. It stays the same while the dialog is open. */
	mode: TwoFactorMode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Two-factor sign-in was really turned on or off. */
	onChange: (isOn: boolean) => void;
}

/**
 * Turns two-factor sign-in on in three steps (password, key and code, backup
 * codes) or off in one, or gets new backup codes in two (password, codes). It is on
 * from the moment the code is accepted, so the last step can't be left until the
 * person says the codes are saved. Once a code
 * was sent and no clear answer came, it may be on too: leaving then shows the codes
 * first.
 */
export function TwoFactorDialog({ mode, open, onOpenChange, onChange }: TwoFactorDialogProps) {
	const [step, setStep] = useState<Step>("password");
	const [isBusy, setIsBusy] = useState(false);
	/** A code was sent and the server has not clearly said yes or no. */
	const [isUnsure, setIsUnsure] = useState(false);
	const title = useRef<HTMLHeadingElement>(null);
	const toTitle = useRef(false);
	const goTo = (next: Step) => {
		// The new step's words come first. The code field takes focus itself.
		toTitle.current = next === "codes" || isTouch();
		setStep(next);
	};
	// After the render, so the title already has the new step's words.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the step changes
	useEffect(() => {
		if (!toTitle.current) return;
		toTitle.current = false;
		title.current?.focus();
	}, [step]);

	const [wasOpen, setWasOpen] = useState(open);
	if (open !== wasOpen) {
		setWasOpen(open);
		if (open) {
			setStep("password");
			setIsUnsure(false);
		}
	}

	const leave = () => {
		if (step === "key" && isUnsure) goTo("codes");
		else onOpenChange(false);
	};

	const about =
		mode === "off" ? "off" : mode === "on" ? step : step === "codes" ? "renewed" : "renew";

	return (
		<Dialog
			open={open}
			busy={isBusy}
			disablePointerDismissal
			onOpenChange={(next, details) => {
				if (next) onOpenChange(true);
				else if (step === "codes" || (step === "key" && isUnsure)) {
					details.cancel();
					if (step === "key") leave();
				} else onOpenChange(false);
			}}
		>
			<DialogContent showCloseButton={step !== "codes"}>
				{/* The codes step has no Close button to leave room for. */}
				<DialogHeader className={step === "codes" ? "pe-0" : undefined}>
					<DialogTitle ref={title} tabIndex={-1} className="rounded-sm focus-ring">
						{step === "codes" ? "Save your backup codes" : TITLES[mode]}
					</DialogTitle>
					<DialogDescription>
						{step === "codes" && isUnsure ? CODES_UNSURE : DESCRIPTIONS[about]}
					</DialogDescription>
				</DialogHeader>
				{/* Its state, the codes included, goes when the dialog has closed. */}
				<Steps
					mode={mode}
					step={step}
					isOpen={open}
					isBusy={isBusy}
					onBusy={setIsBusy}
					isUnsure={isUnsure}
					onUnsure={setIsUnsure}
					onStep={goTo}
					onChange={onChange}
					onLeave={leave}
					onClose={() => onOpenChange(false)}
				/>
			</DialogContent>
		</Dialog>
	);
}

interface StepsProps {
	mode: TwoFactorMode;
	step: Step;
	isOpen: boolean;
	isBusy: boolean;
	onBusy: (isBusy: boolean) => void;
	/** A code was sent and the server has not clearly said yes or no. */
	isUnsure: boolean;
	onUnsure: (isUnsure: boolean) => void;
	onStep: (step: Step) => void;
	onChange: (isOn: boolean) => void;
	/** The person wants out. With an answer still open the codes come first. */
	onLeave: () => void;
	/** Done here: closes. */
	onClose: () => void;
}

function Steps({
	mode,
	step,
	isOpen,
	isBusy,
	onBusy,
	isUnsure,
	onUnsure,
	onStep,
	onChange,
	onLeave,
	onClose,
}: StepsProps) {
	const [setup, setSetup] = useState({ uri: "", codes: [] as string[] });
	/** Why the code was refused, when that came after the codes were already on screen. */
	const [lateRefusal, setLateRefusal] = useState<AccountFailure | null>(null);
	// The dialog was closed, and maybe opened again: these steps are gone.
	const isGone = useRef(false);
	useEffect(() => {
		isGone.current = false;
		return () => {
			isGone.current = true;
		};
	}, []);
	const latestStep = useRef(step);
	useEffect(() => {
		latestStep.current = step;
	}, [step]);
	const [hasTyped, setHasTyped] = useState(false);
	useUnsavedChanges(isOpen && (step !== "password" || hasTyped), isBusy);

	const confirmPassword = async (password: string): Promise<AccountFailure | null> => {
		if (mode === "off") {
			const { error } = await authClient.twoFactor.disable({ password });
			if (error) return accountFailure(error, "Couldn't turn off two-factor sign-in. Try again.");
			onChange(false);
			notify.success("Two-factor sign-in is off");
			if (!isGone.current) onClose();
			return null;
		}
		if (mode === "renew") {
			let answer: Awaited<ReturnType<typeof authClient.twoFactor.generateBackupCodes>>;
			try {
				answer = await authClient.twoFactor.generateBackupCodes({ password });
			} catch {
				return {
					text: "LinkDen didn't get an answer, so your old backup codes may no longer work. Try again to get new ones.",
					signIn: false,
				};
			}
			if (answer.error) {
				return accountFailure(answer.error, "Couldn't get new backup codes. Try again.");
			}
			// Closed before the answer: the old codes are gone, and nobody saw the new ones.
			if (isGone.current) {
				notify.error("Your old backup codes no longer work. Choose Get new codes to see new ones.");
				return null;
			}
			setSetup({ uri: "", codes: answer.data.backupCodes });
			onStep("codes");
			return null;
		}
		const { data, error } = await authClient.twoFactor.enable({ password });
		const fallback = "Couldn't turn on two-factor sign-in. Try again.";
		if (error) return accountFailure(error, fallback);
		if (data?.method !== "totp" || !data.totpURI) return { text: fallback, signIn: false };
		// Closed before the answer: nothing is on, and the next try gets a new key.
		if (isGone.current) return null;
		// Nothing is on yet. The codes show once the app's first code is accepted.
		setSetup({ uri: data.totpURI, codes: data.backupCodes });
		onStep("key");
		return null;
	};

	const confirmCode = async (code: string): Promise<AccountFailure | null> => {
		// From here it can be on, whatever happens to the answer.
		const wasUnsure = isUnsure;
		onUnsure(true);
		setLateRefusal(null);
		let error: AuthError | null;
		try {
			({ error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\D/g, "") }));
		} catch (cause) {
			// The codes on screen already say that no answer came.
			if (latestStep.current === "codes" && !isGone.current) return null;
			throw cause;
		}
		if (error) {
			const failed = accountFailure(error, "Couldn't turn on two-factor sign-in. Try again.");
			if (isGone.current) return failed;
			// Only a 4xx to the first code sent is a clear no. An earlier code may have
			// worked without its answer coming back, and that also ends this session.
			const isNo = error.status >= 400 && error.status < 500 && !wasUnsure;
			if (isNo) onUnsure(false);
			if (latestStep.current !== "codes") return failed;
			if (isNo) {
				setLateRefusal(failed);
				onStep("key");
			}
			return null;
		}
		onChange(true);
		// Closed after "I saved these codes" and Done: nothing is left to show.
		if (isGone.current) return null;
		onUnsure(false);
		if (latestStep.current !== "codes") onStep("codes");
		return null;
	};

	if (step === "codes") {
		return (
			<CodesStep
				codes={setup.codes}
				isOpen={isOpen}
				onDone={() => {
					if (mode === "renew") notify.success("Your new backup codes work now");
					else if (isUnsure) {
						notify.info("Reload this page to see whether two-factor sign-in is on.");
					} else notify.success("Two-factor sign-in is on");
					onClose();
				}}
			/>
		);
	}
	const shared = { isBusy, onBusy, onCancel: onLeave };
	if (mode === "on" && step === "key") {
		return (
			<OneFieldForm
				key="code"
				{...shared}
				name="code"
				label="Code from the app"
				fieldCodes={["INVALID_CODE", "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"]}
				check={(value) =>
					value.replace(/\D/g, "").length === 6 ? undefined : "Enter the 6-digit code."
				}
				submitLabel="Turn on"
				pendingLabel="Checking…"
				send={confirmCode}
				startFailure={lateRefusal}
				before={<SetupKey uri={setup.uri} />}
			>
				{(control) => (
					<Input
						{...control}
						inputMode="numeric"
						autoComplete="one-time-code"
						spellCheck={false}
						className="font-mono"
						// Opening the keyboard would cover the key.
						autoFocus={!isTouch()}
					/>
				)}
			</OneFieldForm>
		);
	}
	return (
		<OneFieldForm
			key="password"
			{...shared}
			name="password"
			label="Current password"
			fieldCodes={["INVALID_PASSWORD"]}
			check={(value) => (value ? undefined : "Enter your current password.")}
			submitLabel={mode === "off" ? "Turn off" : "Continue"}
			pendingLabel={mode === "off" ? "Turning off…" : "Checking…"}
			send={confirmPassword}
			onTyped={setHasTyped}
		>
			{(control) => <PasswordInput {...control} autoComplete="current-password" />}
		</OneFieldForm>
	);
}

interface OneFieldFormProps {
	name: "password" | "code";
	label: string;
	/** Error codes that are about this field. The rest show above the buttons. */
	fieldCodes: readonly string[];
	check: (value: string) => string | undefined;
	submitLabel: string;
	pendingLabel: string;
	isBusy: boolean;
	onBusy: (isBusy: boolean) => void;
	onCancel: () => void;
	/** Null when it worked. */
	send: (value: string) => Promise<AccountFailure | null>;
	onTyped?: (hasTyped: boolean) => void;
	/** Shown above the buttons from the start. */
	startFailure?: AccountFailure | null;
	before?: React.ReactNode;
	children: (
		control: FieldControlProps & {
			name: string;
			value: string;
			readOnly: boolean;
			onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
		},
	) => React.ReactNode;
}

/** A step with one field: its errors, its status line and its two buttons. */
function OneFieldForm({
	name,
	label,
	fieldCodes,
	check,
	submitLabel,
	pendingLabel,
	isBusy,
	onBusy,
	onCancel,
	send,
	onTyped,
	startFailure = null,
	before,
	children,
}: OneFieldFormProps) {
	const [value, setValue] = useState("");
	const [refused, setRefused] = useState<string | null>(null);
	const [failure, setFailure] = useState(startFailure);
	const isGone = useRef(false);
	useEffect(() => {
		isGone.current = false;
		return () => {
			isGone.current = true;
		};
	}, []);
	const root = useRef<HTMLFormElement>(null);
	const wrong = check(value);
	const form = useAuthErrors(
		{ [name]: refused ?? wrong },
		{ root, empty: value.trim() ? [] : [name] },
	);

	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (isBusy) return;
		setFailure(null);
		setRefused(null);
		if (!form.check({ [name]: wrong })) return;
		onBusy(true);
		try {
			const failed = await send(value);
			if (failed && isGone.current) notify.error(failed.text);
			else if (failed && fieldCodes.includes(failed.code ?? "")) {
				setRefused(failed.text);
				form.check({ [name]: failed.text });
			} else if (failed) setFailure(failed);
		} catch {
			if (isGone.current) notify.error(NO_ANSWER.text);
			else setFailure(NO_ANSWER);
		} finally {
			onBusy(false);
		}
	};

	return (
		<form
			ref={root}
			onSubmit={submit}
			noValidate
			className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
		>
			{before}
			<FormField
				id={`two-factor-${name}`}
				label={label}
				error={form.visibleErrors[name]}
				onBlur={() => form.touch(name, label)}
			>
				{(control) =>
					children({
						...control,
						name,
						value,
						// The answer is about the value that was sent.
						readOnly: isBusy,
						onChange: (event) => {
							setRefused(null);
							setValue(event.target.value);
							onTyped?.(event.target.value !== "");
						},
					})
				}
			</FormField>
			<div>
				<AuthFormError message={failure?.text ?? ""} signIn={failure?.signIn} />
				<DialogFooter>
					<CancelButton isBusy={isBusy} onCancel={onCancel} />
					<Button type="submit" loading={isBusy} loadingText={pendingLabel}>
						{submitLabel}
					</Button>
				</DialogFooter>
				<AuthFormStatus
					attempt={form.attempt}
					errorCount={form.errorCount}
					blurError={form.blurError}
					isBusy={isBusy}
				/>
			</div>
		</form>
	);
}

function CancelButton({ isBusy, onCancel }: { isBusy: boolean; onCancel: () => void }) {
	const isLocked = useBusyLock(isBusy);
	return (
		<Button variant="outline" disabled={isLocked} onClick={onCancel}>
			{isBusy && !isLocked ? "Close" : "Cancel"}
		</Button>
	);
}

/** The QR code and the same key as text. On a phone the key comes first: it can't scan itself. */
function SetupKey({ uri }: { uri: string }) {
	const [keyFirst] = useState(isTouch);
	const [picture, setPicture] = useState<string | "failed" | null>(null);
	useEffect(() => {
		let isCurrent = true;
		import("qrcode")
			// Twice the size it is shown at, for sharp edges.
			.then((QRCode) => QRCode.toDataURL(uri, { width: 400, margin: 2 }))
			.then(
				(url) => isCurrent && setPicture(url),
				() => isCurrent && setPicture("failed"),
			);
		return () => {
			isCurrent = false;
		};
	}, [uri]);

	const key = setupKey(uri);
	const qrCode = (
		<div key="qr" className="space-y-2">
			{keyFirst && (
				<p className="text-helper text-muted-foreground">
					Setting up on another device? Scan this code
				</p>
			)}
			{picture === "failed" ? (
				<p className="text-helper text-muted-foreground">
					Couldn't draw the QR code. Use the key instead.
				</p>
			) : picture ? (
				<img
					src={picture}
					alt="QR code for your authenticator app"
					width={200}
					height={200}
					className="mx-auto aspect-square h-auto w-full max-w-50 rounded-md"
				/>
			) : (
				<Skeleton className="mx-auto aspect-square w-full max-w-50" />
			)}
		</div>
	);
	const typed = (
		<div key="key" className="space-y-2">
			<p id="two-factor-key-label" className="text-helper text-muted-foreground">
				{keyFirst
					? "Copy this key into your authenticator app"
					: "Can't scan it? Type this key instead"}
			</p>
			<code className="block rounded-md bg-muted px-3 py-2 font-mono text-ui wrap-anywhere select-all">
				{key.replace(/.{4}(?=.)/g, "$& ")}
			</code>
			<CopyButton
				text={key}
				label="Copy key"
				done="Key copied"
				failed="Couldn't copy. Select the key and copy it yourself."
			/>
		</div>
	);
	return <div className="space-y-4">{keyFirst ? [typed, qrCode] : [qrCode, typed]}</div>;
}

/** A small button's label wraps before the button is wider than the dialog. */
const WRAPS = "h-auto min-h-(--control-height-compact) max-w-full py-1 whitespace-normal";

/** Says the result in a line kept free under the buttons: a toast would be behind the dialog. */
function CopyButton({
	text,
	label,
	done,
	failed,
	children,
}: {
	text: string;
	label: string;
	done: string;
	failed: string;
	/** A second button beside it. */
	children?: React.ReactNode;
}) {
	const [result, setResult] = useState("");
	const copy = async () => {
		setResult("");
		try {
			await navigator.clipboard.writeText(text);
			setResult(done);
		} catch {
			setResult(failed);
		}
	};
	return (
		<div className="min-w-0 space-y-1">
			<div className="flex flex-wrap items-start gap-2">
				<Button variant="outline" size="sm" className={WRAPS} onClick={() => void copy()}>
					<Copy aria-hidden="true" />
					{label}
				</Button>
				{children}
			</div>
			<p role="status" className="min-h-5 text-helper text-muted-foreground">
				{result}
			</p>
		</div>
	);
}

function downloadCodes(codes: string[]) {
	saveFile(
		new Blob([`LinkDen backup codes\n\n${codes.join("\n")}\n`], { type: "text/plain" }),
		"linkden-backup-codes.txt",
	);
}

function CodesStep({
	codes,
	isOpen,
	onDone,
}: {
	codes: string[];
	isOpen: boolean;
	onDone: () => void;
}) {
	const [isSaved, setIsSaved] = useState(false);
	const root = useRef<HTMLFormElement>(null);
	const form = useVisibleErrors(
		{ saved: isSaved ? undefined : "Check the box after you save your codes." },
		{ root },
	);
	useBackToClose(isOpen, () => {
		form.attempt();
		return false;
	});
	const error = form.visibleErrors.saved;

	return (
		<form
			ref={root}
			noValidate
			className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4"
			onSubmit={(event) => {
				event.preventDefault();
				if (form.attempt()) onDone();
			}}
		>
			{/* The space around a code is in px: it must not grow with the text and push a code onto two lines. */}
			<ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(12ch,50%_-_0.75rem)),1fr))] gap-x-4 gap-y-2 rounded-md bg-muted p-[10px] font-mono text-ui">
				{codes.map((code) => (
					<li key={code} className="whitespace-nowrap select-all">
						{code}
					</li>
				))}
			</ul>
			<CopyButton
				text={codes.join("\n")}
				label="Copy codes"
				done="Codes copied"
				failed="Couldn't copy. Select the codes and copy them yourself."
			>
				<Button variant="outline" size="sm" className={WRAPS} onClick={() => downloadCodes(codes)}>
					<Download aria-hidden="true" />
					Download codes
				</Button>
			</CopyButton>
			<p className="text-helper text-muted-foreground">
				If you lose these codes, choose Get new codes under Settings, Account. If you lose your
				phone too, you can only get back in with a command in your LinkDen folder.{" "}
				<a
					href="https://mrdemonwolf.github.io/linkden/docs/guide/security#account-recovery"
					target="_blank"
					rel="noopener"
					className="rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75"
				>
					How to get back in<span className="sr-only"> (opens in new tab)</span>
				</a>
			</p>
			<div className="space-y-2">
				<div className="flex items-center gap-2 pointer-coarse:min-h-11">
					<Checkbox
						id="two-factor-saved"
						name="saved"
						checked={isSaved}
						onCheckedChange={setIsSaved}
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? "two-factor-saved-error" : undefined}
					/>
					<Label htmlFor="two-factor-saved">I saved these codes</Label>
				</div>
				{error && (
					<p id="two-factor-saved-error" className="flex gap-2 text-helper text-destructive">
						<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
						{error}
					</p>
				)}
			</div>
			<div>
				<DialogFooter>
					<Button type="submit">Done</Button>
				</DialogFooter>
				<AuthFormStatus errorCount={form.errorCount} blurError={form.blurError} isBusy={false} />
			</div>
		</form>
	);
}
