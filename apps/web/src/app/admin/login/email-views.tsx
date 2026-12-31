"use client";

import { useEffect, useRef, useState } from "react";
import {
	AuthFormError,
	AuthFormStatus,
	AuthView,
	EmailInput,
	emailError,
	SERVER_UNREACHABLE,
	useAuthErrors,
	WIDE_BUTTON,
} from "@/components/admin/auth-form";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";

/** Resolves to a message when the request failed, else null. */
export type RequestEmail = (email: string) => Promise<string | null>;

export function BackToSignIn({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
	return (
		<Button type="button" variant="link" className="w-full" disabled={disabled} onClick={onClick}>
			Back to sign-in
		</Button>
	);
}

/** Asks for the address an email should go to. */
export function EmailRequestView({
	title,
	description,
	submit,
	focus,
	email,
	onEmailChange,
	request,
	onBack,
}: {
	title: string;
	description: string;
	/** The words on the button. */
	submit: string;
	focus: "load" | "step";
	email: string;
	onEmailChange: (email: string) => void;
	request: RequestEmail;
	onBack: () => void;
}) {
	const [isBusy, setIsBusy] = useState(false);
	const [failure, setFailure] = useState("");
	const formRef = useRef<HTMLFormElement>(null);
	const form = useAuthErrors(
		{ email: emailError(email) },
		{ empty: email.trim() ? [] : ["email"], root: formRef },
	);

	const send = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (isBusy) return;
		const typed = String(new FormData(event.currentTarget).get("email") ?? "");
		onEmailChange(typed);
		setFailure("");
		if (!form.check({ email: emailError(typed) })) return;
		setIsBusy(true);
		try {
			setFailure((await request(typed.trim())) ?? "");
		} catch {
			setFailure(SERVER_UNREACHABLE);
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<AuthView title={title} description={description} focus={focus}>
			<form ref={formRef} method="post" onSubmit={send} noValidate className="flex flex-col gap-4">
				<FormField
					id="request-email"
					label="Email"
					error={form.visibleErrors.email}
					onBlur={() => form.touch("email", "Email")}
				>
					{(control) => (
						<EmailInput
							{...control}
							autoComplete="email"
							readOnly={isBusy}
							value={email}
							onChange={(event) => onEmailChange(event.target.value)}
							data-first-focus=""
						/>
					)}
				</FormField>
				<div>
					<AuthFormError message={failure} />
					<Button
						type="submit"
						size="lg"
						className={WIDE_BUTTON}
						loading={isBusy}
						loadingText="Sending…"
					>
						{submit}
					</Button>
					<AuthFormStatus
						attempt={form.attempt}
						errorCount={form.errorCount}
						blurError={form.blurError}
						isBusy={isBusy}
					/>
				</div>
				{/* The answer opens the next screen, so nothing leaves this one before it. */}
				<BackToSignIn onClick={onBack} disabled={isBusy} />
			</form>
		</AuthView>
	);
}

const RESEND_MS = 30_000;

/**
 * After asking for a link. It reads the same whether or not the address has an
 * account, and never says that an email was sent: LinkDen does not know.
 */
export function CheckEmailView({
	email,
	kind,
	request,
	onBack,
}: {
	email: string;
	kind: "sign-in" | "reset";
	request: RequestEmail;
	onBack: () => void;
}) {
	/** How often the link was asked for again. */
	const [repeats, setRepeats] = useState(0);
	const [canRepeat, setCanRepeat] = useState(false);
	const [isBusy, setIsBusy] = useState(false);
	const [failure, setFailure] = useState("");

	// biome-ignore lint/correctness/useExhaustiveDependencies: each request starts the wait again
	useEffect(() => {
		setCanRepeat(false);
		const timer = setTimeout(() => setCanRepeat(true), RESEND_MS);
		return () => clearTimeout(timer);
	}, [repeats]);

	const repeat = async () => {
		if (isBusy || !canRepeat) return;
		setFailure("");
		setIsBusy(true);
		try {
			const text = await request(email);
			if (text) setFailure(text);
			else {
				setCanRepeat(false);
				setRepeats((count) => count + 1);
			}
		} catch {
			setFailure(SERVER_UNREACHABLE);
		} finally {
			setIsBusy(false);
		}
	};

	const address = <span className="font-medium wrap-anywhere text-foreground">{email}</span>;

	return (
		<AuthView
			title="Check your email"
			description={
				kind === "sign-in" ? (
					<>
						Check {address} for a sign-in link. It works once, for 10 minutes. Nothing there? Check
						spam, or sign in with your password.
					</>
				) : (
					<>
						Check {address} for a link to set a new password. It works once, for 1 hour. Nothing
						there? Check spam, then check that this is your sign-in email.
					</>
				)
			}
			focus="heading"
		>
			<div>
				<AuthFormError message={failure} />
				<Button
					type="button"
					variant="outline"
					size="lg"
					className={WIDE_BUTTON}
					loading={isBusy}
					loadingText="Sending…"
					disabled={!canRepeat || isBusy}
					focusableWhenDisabled
					aria-describedby={canRepeat ? undefined : "resend-wait"}
					onClick={repeat}
				>
					Send it again
				</Button>
				{!canRepeat && (
					<p id="resend-wait" className="mt-2 text-helper text-muted-foreground">
						{repeats > 0
							? "Asked for another link. You can ask for one every 30 seconds."
							: "You can ask for a new link every 30 seconds."}
					</p>
				)}
				{/* Empty while it is asked for, and new words each time: the second one is announced too. */}
				<p role="status" className="sr-only">
					{!isBusy &&
						!failure &&
						(canRepeat ? (
							<span key="ready">You can ask for another link now.</span>
						) : (
							repeats > 0 && (
								<span key={repeats}>Asked for another link. Check your email again.</span>
							)
						))}
				</p>
				<div className="mt-3">
					<BackToSignIn onClick={onBack} />
				</div>
			</div>
		</AuthView>
	);
}
