"use client";

import { Checkbox } from "@linkden/ui";
import { useRef, useState } from "react";
import {
	AuthFormError,
	AuthFormStatus,
	AuthView,
	authErrorMessage,
	LINK_BUTTON,
	SERVER_UNREACHABLE,
	useAuthErrors,
	useRefusedField,
	WIDE_BUTTON,
} from "@/components/admin/auth-form";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { ResetCommand } from "./reset-command";

type Mode = "app" | "backup";

/** After one of these no code can work, so the person starts again with the password. */
const STARTS_OVER = new Set([
	"INVALID_TWO_FACTOR_COOKIE",
	"TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
	"ACCOUNT_TEMPORARILY_LOCKED",
]);

const MODES = {
	app: {
		description: "Enter the 6-digit code from your authenticator app.",
		label: "Code from your app",
		other: "Use a backup code",
		wrong: "INVALID_CODE",
		/** "123 456" and "123-456" both work. */
		clean: (typed: string) => typed.replace(/\D/g, ""),
		check: (code: string) => {
			if (!code) return "Enter the code from your app.";
			return code.length === 6 ? undefined : "Enter all 6 digits of the code.";
		},
	},
	backup: {
		description: "Enter one of your saved backup codes. Each works once.",
		label: "Backup code",
		other: "Use your app instead",
		wrong: "INVALID_BACKUP_CODE",
		clean: (typed: string) => typed.trim(),
		check: (code: string) => (code ? undefined : "Enter a backup code."),
	},
} as const;

/**
 * The second step after a correct password when two-factor sign-in is on. The
 * session exists only once a code is accepted.
 */
export function CodeView({
	trustDevice,
	onTrustDeviceChange,
	onSignedIn,
	onStartOver,
}: {
	trustDevice: boolean;
	onTrustDeviceChange: (trust: boolean) => void;
	onSignedIn: () => void;
	/** Back to the password, with the reason when it was not the person's choice. */
	onStartOver: (notice?: string) => void;
}) {
	const [mode, setMode] = useState<Mode>("app");
	const [typed, setTyped] = useState("");
	const [isBusy, setIsBusy] = useState(false);
	const [failure, setFailure] = useState<{ isCode: boolean; text: string } | null>(null);
	const formRef = useRef<HTMLFormElement>(null);
	const field = useRef<HTMLInputElement>(null);
	const { description, label, other, wrong, clean, check } = MODES[mode];
	const form = useAuthErrors(
		{ code: check(clean(typed)) },
		{ empty: typed.trim() ? [] : ["code"], root: formRef },
	);

	const refusal = useRefusedField(failure?.isCode ? failure : null, field);

	const verify = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (isBusy) return;
		const code = clean(field.current?.value ?? typed);
		setTyped(field.current?.value ?? typed);
		setFailure(null);
		if (!form.check({ code: check(code) })) return;
		setIsBusy(true);
		try {
			const { error } =
				mode === "app"
					? await authClient.twoFactor.verifyTotp({ code, trustDevice })
					: await authClient.twoFactor.verifyBackupCode({ code, trustDevice });
			if (!error) {
				onSignedIn();
				return;
			}
			if (error.code && STARTS_OVER.has(error.code)) {
				onStartOver(authErrorMessage(error, ""));
				return;
			}
			// Without a code, a plain refusal is about what was typed.
			const isCode =
				error.code === wrong || (!error.code && error.status !== 429 && !(error.status >= 500));
			setFailure({
				isCode,
				text: authErrorMessage(
					isCode ? { ...error, code: wrong } : error,
					"Couldn't check the code. Try again.",
				),
			});
		} catch {
			setFailure({ isCode: false, text: SERVER_UNREACHABLE });
		} finally {
			setIsBusy(false);
		}
	};

	const switchMode = () => {
		setMode(mode === "app" ? "backup" : "app");
		setTyped("");
		setFailure(null);
		form.clear();
	};

	return (
		<AuthView title="Enter your code" description={description} focus="step">
			<form
				ref={formRef}
				method="post"
				onSubmit={verify}
				noValidate
				className="flex flex-col gap-4"
			>
				<FormField
					id="two-factor-code"
					label={label}
					error={form.visibleErrors.code ?? (failure?.isCode ? failure.text : undefined)}
					onBlur={() => form.touch("code", label)}
				>
					{(control) => (
						<Input
							// A new field for each mode, so its autofill hints and focus start again.
							key={mode}
							{...control}
							ref={field}
							name={mode === "app" ? "code" : "backup-code"}
							size="lg"
							inputMode={mode === "app" ? "numeric" : "text"}
							autoComplete={mode === "app" ? "one-time-code" : "off"}
							autoCapitalize="none"
							spellCheck={false}
							placeholder={mode === "backup" ? "xxxxx-xxxxx" : undefined}
							className="font-mono tabular-nums"
							// The answer is about the code that was sent.
							readOnly={isBusy}
							value={typed}
							onChange={(event) => {
								if (failure?.isCode) setFailure(null);
								setTyped(event.target.value);
							}}
							data-first-focus="always"
							// The only task on this screen, also after changing the kind of code.
							autoFocus
						/>
					)}
				</FormField>

				<div className="flex items-center gap-2">
					<Checkbox
						id="trust-device"
						checked={trustDevice}
						disabled={isBusy}
						onCheckedChange={(checked) => onTrustDeviceChange(checked === true)}
					/>
					<Label htmlFor="trust-device" className="min-h-11 flex-1 cursor-pointer font-normal">
						Don&apos;t ask for a code on this device for 30 days
					</Label>
				</div>

				<div>
					<AuthFormError message={failure && !failure.isCode ? failure.text : ""} />
					<Button
						type="submit"
						size="lg"
						className={WIDE_BUTTON}
						loading={isBusy}
						loadingText="Signing in…"
					>
						Sign in
					</Button>
					<AuthFormStatus
						attempt={form.attempt}
						errorCount={form.errorCount}
						blurError={form.blurError}
						refusal={refusal}
						isBusy={isBusy}
					/>
				</div>
				<div className="flex flex-wrap justify-between gap-x-4">
					{/* Not while a code is checked: the answer belongs to this field, and may sign in. */}
					<Button
						type="button"
						variant="link"
						className={LINK_BUTTON}
						disabled={isBusy}
						focusableWhenDisabled
						onClick={switchMode}
					>
						{other}
					</Button>
					<Button
						type="button"
						variant="link"
						className={LINK_BUTTON}
						disabled={isBusy}
						focusableWhenDisabled
						onClick={() => onStartOver()}
					>
						Back to sign-in
					</Button>
				</div>
			</form>
			{/* Outside the form, so nothing in it can send the form. */}
			{mode === "backup" && (
				<div className="border-t border-border pt-4 text-ui text-muted-foreground">
					<p>
						Lost your backup codes too? In your LinkDen folder, run this command with your sign-in
						email. It sets a new password and turns off two-factor sign-in:
					</p>
					<ResetCommand disablesTwoFactor />
				</div>
			)}
		</AuthView>
	);
}
