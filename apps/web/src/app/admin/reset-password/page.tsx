"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { LegalLinks } from "@/app/admin/login/legal-links";
import {
	AuthFormError,
	AuthFormStatus,
	AuthFrame,
	AuthView,
	authErrorMessage,
	newPasswordError,
	SERVER_UNREACHABLE,
	useAuthErrors,
	useRefusedField,
	WIDE_BUTTON,
} from "@/components/admin/auth-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { trpc } from "@/utils/trpc";

const LOGIN = "/admin/login";
const passwordError = (value: string) => newPasswordError(value, "Enter a new password.");

function BackToSignIn({ disabled = false }: { disabled?: boolean }) {
	// A link can't be turned off, so a button stands in for it.
	return disabled ? (
		<Button type="button" variant="link" className="w-full" disabled>
			Back to sign-in
		</Button>
	) : (
		<Link href={LOGIN} className={cn(buttonVariants({ variant: "link" }), "w-full")}>
			Back to sign-in
		</Link>
	);
}

/** The form can't work without a good link, so this takes its place. */
function NewLinkView({
	title,
	description,
	focus,
}: {
	title: string;
	description: string;
	focus: "load" | "heading";
}) {
	return (
		<AuthView title={title} description={description} focus={focus}>
			<div className="flex flex-col gap-3">
				<Link
					href={`${LOGIN}?forgot=1`}
					className={cn(buttonVariants({ size: "lg" }), WIDE_BUTTON)}
				>
					Reset your password
				</Link>
				<BackToSignIn />
			</div>
		</AuthView>
	);
}

function NewPasswordForm({
	token,
	onDone,
	onLinkExpired,
}: {
	token: string;
	onDone: () => void;
	onLinkExpired: () => void;
}) {
	const [password, setPassword] = useState("");
	const [isSaving, setIsSaving] = useState(false);
	const [failure, setFailure] = useState<{ isPassword: boolean; text: string } | null>(null);
	const formRef = useRef<HTMLFormElement>(null);
	const field = useRef<HTMLInputElement>(null);
	const form = useAuthErrors(
		{ password: passwordError(password) },
		{ empty: password ? [] : ["password"], root: formRef },
	);

	const refusal = useRefusedField(failure?.isPassword ? failure : null, field);

	const save = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (isSaving) return;
		// From the field itself: a password manager can fill it without an event.
		const newPassword = String(new FormData(event.currentTarget).get("new-password") ?? "");
		setPassword(newPassword);
		setFailure(null);
		if (!form.check({ password: passwordError(newPassword) })) return;
		setIsSaving(true);
		try {
			const { error } = await authClient.resetPassword({ newPassword, token });
			if (!error) onDone();
			else if (error.code === "INVALID_TOKEN") onLinkExpired();
			else {
				setFailure({
					isPassword: error.code === "PASSWORD_TOO_SHORT" || error.code === "PASSWORD_TOO_LONG",
					text: authErrorMessage(
						error,
						"Couldn't change your password. Try again, or get a new link.",
					),
				});
			}
		} catch {
			setFailure({ isPassword: false, text: SERVER_UNREACHABLE });
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<AuthView
			title="Set a new password"
			description="You'll be signed out everywhere."
			focus="load"
		>
			<form
				ref={formRef}
				// Until the script runs the browser sends this form itself, and GET would put the password in the address.
				method="post"
				onSubmit={save}
				noValidate
				className="flex flex-col gap-4"
			>
				<FormField
					id="new-password"
					label="New password"
					hint="At least 8 characters."
					error={form.visibleErrors.password ?? (failure?.isPassword ? failure.text : undefined)}
					onBlur={() => form.touch("password", "New password")}
				>
					{(control) => (
						<PasswordInput
							{...control}
							ref={field}
							name="new-password"
							size="lg"
							// The answer is about the password that was sent.
							readOnly={isSaving}
							autoComplete="new-password"
							value={password}
							onChange={(event) => {
								if (failure?.isPassword) setFailure(null);
								setPassword(event.target.value);
							}}
							data-first-focus=""
						/>
					)}
				</FormField>
				<div>
					<AuthFormError message={failure && !failure.isPassword ? failure.text : ""} />
					<Button
						type="submit"
						size="lg"
						className={WIDE_BUTTON}
						loading={isSaving}
						loadingText="Saving…"
					>
						Set a new password
					</Button>
					<AuthFormStatus
						attempt={form.attempt}
						errorCount={form.errorCount}
						blurError={form.blurError}
						refusal={refusal}
						isBusy={isSaving}
					/>
				</div>
				{/* The answer says which password works, so nothing leaves this screen before it. */}
				<BackToSignIn disabled={isSaving} />
			</form>
		</AuthView>
	);
}

export default function ResetPasswordPage() {
	const search = useSearchParams();
	const token = search.get("token") ?? "";
	const [outcome, setOutcome] = useState<"done" | "expired" | null>(null);
	const { data: setup } = useQuery(trpc.public.getSetupStatus.queryOptions());

	const screen = () => {
		if (outcome === "done") {
			return (
				<AuthView
					title="Password changed"
					description="Sign in with your new password."
					focus="heading"
				>
					<Link href={LOGIN} className={cn(buttonVariants({ size: "lg" }), WIDE_BUTTON)}>
						Sign in
					</Link>
				</AuthView>
			);
		}
		// The API sends a link that is already dead here with an error and no token.
		if (outcome === "expired" || (!token && search.has("error"))) {
			return (
				<NewLinkView
					title="This link doesn't work anymore"
					description="Reset links work once and last 1 hour. Start again below."
					focus="heading"
				/>
			);
		}
		if (!token) {
			return (
				<NewLinkView
					title="This link is incomplete"
					description="Open it again from the email, or start again below."
					focus="heading"
				/>
			);
		}
		return (
			<NewPasswordForm
				token={token}
				onDone={() => setOutcome("done")}
				onLinkExpired={() => setOutcome("expired")}
			/>
		);
	};

	return (
		<AuthFrame
			logoUrl={setup?.branding.logoUrl ?? null}
			footer={<LegalLinks branding={setup?.branding} />}
		>
			{screen()}
		</AuthFrame>
	);
}
