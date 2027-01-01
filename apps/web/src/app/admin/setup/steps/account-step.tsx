"use client";

import { env } from "@linkden/env/web";
import { useRef, useState } from "react";
import { readSessionEmail } from "@/app/admin/login/session";
import {
	AuthFormError,
	AuthFormStatus,
	AuthView,
	authErrorMessage,
	EmailInput,
	emailError,
	newPasswordError,
	SERVER_UNREACHABLE,
	useAuthErrors,
	WIDE_BUTTON,
} from "@/components/admin/auth-form";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { authClient } from "@/lib/auth-client";
import { localHttpUrl } from "@/lib/local-development";
import { StepProgress } from "./step-parts";

interface Account {
	name: string;
	email: string;
	password: string;
}

const accountErrors = ({ name, email, password }: Account) => ({
	name: name.trim() ? undefined : "Enter your name.",
	email: emailError(email),
	password: newPasswordError(password, "Enter a password."),
});

const FAILED =
	"Couldn't create your account. Try again. If it keeps failing, check the server logs.";

export function AccountStep({
	name,
	onNameChange,
	prefill,
	onCreated,
}: {
	name: string;
	onNameChange: (name: string) => void;
	/** Development only (`?test=true`). */
	prefill?: { email: string; password: string };
	onCreated: (name: string) => void;
}) {
	// Kept here and nowhere else: neither is ever stored.
	const [email, setEmail] = useState(prefill?.email ?? "");
	const [password, setPassword] = useState(prefill?.password ?? "");
	const [isBusy, setIsBusy] = useState(false);
	const [failure, setFailure] = useState<"" | "taken" | (string & {})>("");
	const [emailRefused, setEmailRefused] = useState("");
	const formRef = useRef<HTMLFormElement>(null);
	const values = { name, email, password };
	const form = useAuthErrors(
		{ ...accountErrors(values), ...(emailRefused && { email: emailRefused }) },
		{
			empty: Object.entries(values).flatMap(([key, value]) => (value.trim() ? [] : [key])),
			root: formRef,
		},
	);

	const create = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (isBusy) return;
		// From the fields themselves: a password manager can fill them without an event.
		const data = new FormData(event.currentTarget);
		const typed: Account = {
			name: String(data.get("name") ?? ""),
			email: String(data.get("email") ?? ""),
			password: String(data.get("new-password") ?? ""),
		};
		onNameChange(typed.name);
		setEmail(typed.email);
		setPassword(typed.password);
		setFailure("");
		setEmailRefused("");
		if (!form.check(accountErrors(typed))) return;
		const account = { ...typed, name: typed.name.trim(), email: typed.email.trim() };
		setIsBusy(true);
		try {
			const { error } = await authClient.signUp.email(account).catch(() => ({
				error: { status: 0, code: undefined },
			}));
			if (!error) {
				onCreated(account.name);
				return;
			}
			if (error.code === "INVALID_EMAIL") {
				const text = "Enter an email address, like you@example.com";
				setEmailRefused(text);
				form.check({ email: text });
				return;
			}
			// No answer, or "there is an account already": an earlier try may have worked
			// without its answer arriving. Then this browser is signed in with this email.
			// With another one, another tab made the account. The server keeps emails in
			// lower case.
			const mayExist = error.status === 0 || error.status === 403 || error.status >= 500;
			if (mayExist && (await readSessionEmail()) === account.email.toLowerCase()) {
				onCreated(account.name);
				return;
			}
			setFailure(
				error.status === 0
					? SERVER_UNREACHABLE
					: error.status === 403
						? "taken"
						: authErrorMessage(error, FAILED),
			);
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<AuthView
			title="Create your account"
			description="This is the only account. Nobody else can sign up after you."
			focus="load"
			progress={<StepProgress step={1} />}
		>
			<form
				ref={formRef}
				method="post"
				onSubmit={create}
				noValidate
				className="flex flex-col gap-4"
			>
				<FormField
					id="setup-name"
					label="Name"
					hint={
						localHttpUrl(env.NEXT_PUBLIC_SITE_URL) !== null
							? "Your page shows this name. You can change it in the next step."
							: "Your page shows this name. Visitors may see it as soon as you create your account."
					}
					error={form.visibleErrors.name}
					onBlur={() => form.touch("name", "Name")}
				>
					{(control) => (
						<Input
							{...control}
							name="name"
							size="lg"
							// The answer is about the values that were sent, here and below.
							readOnly={isBusy}
							autoComplete="name"
							value={name}
							onChange={(event) => onNameChange(event.target.value)}
							data-first-focus=""
						/>
					)}
				</FormField>
				<FormField
					id="setup-email"
					label="Email"
					hint="You sign in with this. Check the spelling, because LinkDen doesn't send an email to confirm it."
					error={form.visibleErrors.email}
					onBlur={() => form.touch("email", "Email")}
				>
					{(control) => (
						<EmailInput
							{...control}
							readOnly={isBusy}
							autoComplete="email"
							value={email}
							onChange={(event) => {
								setEmailRefused("");
								setEmail(event.target.value);
							}}
						/>
					)}
				</FormField>
				<FormField
					id="setup-password"
					label="Password"
					hint="At least 8 characters."
					error={form.visibleErrors.password}
					onBlur={() => form.touch("password", "Password")}
				>
					{(control) => (
						<PasswordInput
							{...control}
							data-field="password"
							name="new-password"
							size="lg"
							readOnly={isBusy}
							autoComplete="new-password"
							value={password}
							onChange={(event) => setPassword(event.target.value)}
						/>
					)}
				</FormField>
				<div>
					<AuthFormError
						message={failure === "taken" ? "This LinkDen already has an account." : failure}
					>
						{failure === "taken" && (
							<>
								{" "}
								<a
									href="/admin/login"
									className="inline-flex min-h-11 items-center rounded-sm focus-ring"
								>
									Sign in to it
								</a>
								.
							</>
						)}
					</AuthFormError>
					<Button
						type="submit"
						size="lg"
						className={WIDE_BUTTON}
						loading={isBusy}
						loadingText="Creating…"
					>
						Create account
					</Button>
					<AuthFormStatus
						attempt={form.attempt}
						errorCount={form.errorCount}
						blurError={form.blurError}
						isBusy={isBusy}
					/>
				</div>
			</form>
		</AuthView>
	);
}
