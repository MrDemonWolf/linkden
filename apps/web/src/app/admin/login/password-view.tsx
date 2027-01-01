"use client";

import { Checkbox } from "@linkden/ui";
import { useEffect, useRef, useState } from "react";
import {
	AuthFormError,
	AuthFormStatus,
	AuthView,
	authErrorMessage,
	EmailInput,
	emailError,
	LINK_BUTTON,
	SERVER_UNREACHABLE,
	useAuthErrors,
	useRefusedField,
	WIDE_BUTTON,
} from "@/components/admin/auth-form";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

export interface Credentials {
	email: string;
	password: string;
	rememberMe: boolean;
}

/** An answer from the server about one field, or about the whole form. */
interface Failure {
	field?: "email" | "password";
	text: string;
}

const signInErrors = ({ email, password }: { email: string; password: string }) => ({
	email: emailError(email),
	password: password ? undefined : "Enter your password.",
});

const blankNames = (values: Record<string, string>) =>
	Object.keys(values).filter((name) => !values[name]?.trim());

export function PasswordView({
	title = "Sign in",
	description,
	focus,
	notice = "",
	credentials,
	onChange,
	canEmailLink,
	canDevLogin,
	onSignedIn,
	onCodeNeeded,
	onForgot,
	requestLink,
}: {
	title?: string;
	description: string;
	focus: "load" | "step" | "heading";
	/** Why the person is back here, such as a locked account. */
	notice?: string;
	credentials: Credentials;
	onChange: (change: Partial<Credentials>) => void;
	canEmailLink: boolean;
	canDevLogin: boolean;
	onSignedIn: () => void;
	onCodeNeeded: () => void;
	onForgot: () => void;
	/** Asks for a sign-in link and shows the next screen. Resolves to a message on failure. */
	requestLink: (email: string) => Promise<string | null>;
}) {
	const { email, password, rememberMe } = credentials;
	const [busy, setBusy] = useState<"password" | "link" | "dev" | null>(null);
	const [failure, setFailure] = useState<Failure | null>(null);
	const formRef = useRef<HTMLFormElement>(null);
	const emailRef = useRef<HTMLInputElement>(null);
	const passwordRef = useRef<HTMLInputElement>(null);
	const form = useAuthErrors(signInErrors(credentials), {
		empty: blankNames({ email, password }),
		root: formRef,
	});

	// After the first render: a live region has to be there before its text changes.
	useEffect(() => {
		if (notice) setFailure({ text: notice });
	}, [notice]);

	const failedField = failure?.field;
	const refusal = useRefusedField(
		failedField ? failure : null,
		failedField === "email" ? emailRef : passwordRef,
	);

	const change = (values: Partial<Credentials>) => {
		// Typing answers a message about a field. One about the form stays until the next try.
		if (failure?.field) setFailure(null);
		onChange(values);
	};

	const run = async (kind: NonNullable<typeof busy>, action: () => Promise<Failure | null>) => {
		setFailure(null);
		setBusy(kind);
		try {
			setFailure(await action());
		} catch {
			setFailure({ text: SERVER_UNREACHABLE });
		} finally {
			setBusy(null);
		}
	};

	const signIn = (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (busy) return;
		// From the fields themselves: a password manager can fill them without an event.
		const data = new FormData(event.currentTarget);
		const typed = {
			email: String(data.get("email") ?? ""),
			password: String(data.get("password") ?? ""),
		};
		onChange(typed);
		setFailure(null);
		if (!form.check(signInErrors(typed))) return;
		void run("password", async () => {
			const { data: result, error } = await authClient.signIn.email({
				email: typed.email.trim(),
				password: typed.password,
				rememberMe,
			});
			if (error) {
				const isMismatch =
					error.code === "INVALID_EMAIL_OR_PASSWORD" || (!error.code && error.status === 401);
				if (isMismatch) {
					return {
						field: "password",
						text: authErrorMessage(
							{ ...error, code: "INVALID_EMAIL_OR_PASSWORD" },
							"Couldn't sign you in. Try again.",
						),
					};
				}
				return { text: authErrorMessage(error, "Couldn't sign you in. Try again.") };
			}
			// The password was right and the account also asks for a code: there is no
			// session yet.
			if (result && "twoFactorRedirect" in result && result.twoFactorRedirect) onCodeNeeded();
			else onSignedIn();
			return null;
		});
	};

	const emailLink = () => {
		if (busy) return;
		const typed = emailRef.current?.value ?? email;
		onChange({ email: typed });
		setFailure(null);
		if (!form.check({ email: emailError(typed) })) return;
		void run("link", async () => {
			const text = await requestLink(typed.trim());
			return text ? { text } : null;
		});
	};

	const devLogin = () => {
		if (busy) return;
		void run("dev", async () => {
			// better-fetch resolves { data, error } instead of throwing on 4xx/5xx: a
			// disabled bypass (404) would otherwise fall through to the success path.
			const { error } = await authClient.$fetch("/dev-login", { method: "POST", body: {} });
			if (error)
				return { text: "Dev login failed. Check that DEV_LOGIN=true is set on the server." };
			onSignedIn();
			return null;
		});
	};

	return (
		<AuthView title={title} description={description} focus={focus}>
			<form
				ref={formRef}
				// Until the script runs the browser sends this form itself, and GET would put the password in the address.
				method="post"
				onSubmit={signIn}
				noValidate
				className="flex flex-col gap-4"
			>
				<FormField
					id="email"
					label="Email"
					error={form.visibleErrors.email ?? (failedField === "email" ? failure?.text : undefined)}
					onBlur={() => form.touch("email", "Email")}
				>
					{(control) => (
						<EmailInput
							{...control}
							ref={emailRef}
							autoComplete="username"
							// The answer is about the values that were sent.
							readOnly={busy !== null}
							value={email}
							onChange={(event) => change({ email: event.target.value })}
							data-first-focus=""
						/>
					)}
				</FormField>
				<FormField
					id="password"
					label="Password"
					error={
						form.visibleErrors.password ?? (failedField === "password" ? failure?.text : undefined)
					}
					onBlur={() => form.touch("password", "Password")}
				>
					{(control) => (
						<PasswordInput
							{...control}
							ref={passwordRef}
							name="password"
							size="lg"
							autoComplete="current-password"
							readOnly={busy !== null}
							value={password}
							onChange={(event) => change({ password: event.target.value })}
						/>
					)}
				</FormField>

				<div className="flex flex-wrap items-center justify-between gap-x-4">
					<div className="flex items-center gap-2">
						<Checkbox
							id="remember-me"
							checked={rememberMe}
							disabled={busy !== null}
							onCheckedChange={(checked) => onChange({ rememberMe: checked === true })}
						/>
						<Label htmlFor="remember-me" className="min-h-11 cursor-pointer font-normal">
							Keep me signed in
						</Label>
					</div>
					<Button
						type="button"
						variant="link"
						className={LINK_BUTTON}
						// An answer that is still on its way would replace the next screen.
						disabled={busy !== null}
						onClick={onForgot}
					>
						Forgot password?
					</Button>
				</div>

				<div>
					<AuthFormError id="login-error" message={failure && !failedField ? failure.text : ""} />
					<Button
						type="submit"
						size="lg"
						className={WIDE_BUTTON}
						disabled={busy !== null}
						loading={busy === "password"}
						loadingText="Signing in…"
					>
						Sign in
					</Button>
					<AuthFormStatus
						attempt={form.attempt}
						errorCount={form.errorCount}
						blurError={form.blurError}
						refusal={refusal}
						isBusy={busy !== null}
					/>
				</div>
			</form>

			{(canEmailLink || canDevLogin) && (
				<div className="flex flex-col gap-3">
					{canEmailLink && (
						<>
							<div className="flex items-center gap-3 text-helper text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
								or
							</div>
							<Button
								type="button"
								variant="outline"
								size="lg"
								className={WIDE_BUTTON}
								disabled={busy !== null}
								loading={busy === "link"}
								loadingText="Sending…"
								onClick={emailLink}
							>
								Email me a sign-in link
							</Button>
						</>
					)}
					{canDevLogin && (
						<Button
							type="button"
							variant="outline"
							size="lg"
							className={cn(WIDE_BUTTON, "border-dashed")}
							disabled={busy !== null}
							loading={busy === "dev"}
							loadingText="Signing in…"
							onClick={devLogin}
						>
							Dev login (bypass)
						</Button>
					)}
				</div>
			)}
		</AuthView>
	);
}
