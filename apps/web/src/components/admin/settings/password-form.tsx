"use client";

import { useEffect, useRef, useState } from "react";
import {
	type AuthError,
	AuthFormError,
	AuthFormStatus,
	authErrorMessage,
	newPasswordError,
	SERVER_UNREACHABLE,
	useAuthErrors,
} from "@/components/admin/auth-form";
import { Button } from "@/components/ui/button";
import { useBusyLock } from "@/components/ui/dialog";
import { FormField } from "@/components/ui/form-field";
import { PasswordInput } from "@/components/ui/password-input";
import { reportSignedOut } from "@/hooks/use-admin-session";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/notify";

/** The label wraps before the button is wider than its card. */
export const WRAPS = "h-auto min-h-(--control-height) max-w-full py-1 whitespace-normal";

/** A refused account request, ready to show. `code` tells the form which field it is about. */
export interface AccountFailure {
	code?: string;
	text: string;
	/** The session ended: show the "Sign in" link. */
	signIn: boolean;
}

/** The request never got an answer. */
export const NO_ANSWER: AccountFailure = { text: SERVER_UNREACHABLE, signIn: false };

/**
 * Words for a refused request on the Account page, from its code and status. The
 * auth library's own `message` never shows.
 */
export function accountFailure(error: AuthError, fallback: string): AccountFailure {
	const { code } = error;
	if (code === "INVALID_PASSWORD") {
		return { code, text: "That isn't your current password.", signIn: false };
	}
	// With a live session only a wrong code answers 401.
	if (error.status === 401 && code !== "INVALID_CODE") {
		reportSignedOut();
		return { text: "You're signed out.", signIn: true };
	}
	return { code, text: authErrorMessage(error, fallback), signIn: false };
}

/**
 * For a form that can be closed while its request runs: whether Cancel is locked (20
 * seconds at most), and whether the form is gone when the answer comes.
 */
export function useLeavableRequest(isBusy: boolean) {
	const isLocked = useBusyLock(isBusy);
	const isGone = useRef(false);
	useEffect(() => {
		isGone.current = false;
		return () => {
			isGone.current = true;
		};
	}, []);
	return { isLocked, isGone, cancelLabel: isBusy && !isLocked ? "Close" : "Cancel" };
}

/** The error the server gave one field. It goes when that field changes. */
export interface RefusedField {
	name: string;
	text: string;
}

const FIELD_OF_CODE: Record<string, string> = {
	INVALID_PASSWORD: "password",
	PASSWORD_TOO_SHORT: "new-password",
	PASSWORD_TOO_LONG: "new-password",
};

/** Changes the password. Its own form: the page's save bar never sends it. */
export function PasswordForm({ onClose }: { onClose: () => void }) {
	const [current, setCurrent] = useState("");
	const [next, setNext] = useState("");
	const [repeated, setRepeated] = useState("");
	const [isSaving, setIsSaving] = useState(false);
	const [refused, setRefused] = useState<RefusedField | null>(null);
	const [failure, setFailure] = useState<AccountFailure | null>(null);
	const root = useRef<HTMLFormElement>(null);
	const { isLocked, isGone, cancelLabel } = useLeavableRequest(isSaving);
	// Not the current password: a password manager may fill that one by itself.
	useUnsavedChanges(next !== "" || repeated !== "", isSaving);

	const wrong: Record<string, string | undefined> = {
		password: current ? undefined : "Enter your current password.",
		"new-password": newPasswordError(next, "Enter a new password."),
		"confirm-password": !repeated
			? "Enter the new password again."
			: repeated === next
				? undefined
				: "The two new passwords don't match.",
	};
	const form = useAuthErrors(
		{ ...wrong, ...(refused && { [refused.name]: refused.text }) },
		{
			root,
			empty: [
				...(current ? [] : ["password"]),
				...(next ? [] : ["new-password"]),
				...(repeated ? [] : ["confirm-password"]),
			],
		},
	);

	const save = async (event: React.FormEvent) => {
		event.preventDefault();
		if (isSaving) return;
		setFailure(null);
		setRefused(null);
		if (!form.check(wrong)) return;
		setIsSaving(true);
		try {
			const { error } = await authClient.changePassword({
				currentPassword: current,
				newPassword: next,
				// A password change is usually "someone else may have my session".
				revokeOtherSessions: true,
			});
			if (!error) {
				notify.success("Password changed");
				if (!isGone.current) onClose();
				return;
			}
			const failed = accountFailure(
				error,
				"Couldn't change your password. Check the current one and try again.",
			);
			const name = FIELD_OF_CODE[failed.code ?? ""];
			if (isGone.current) {
				notify.error(name ? `Couldn't change your password. ${failed.text}` : failed.text);
			} else if (name) {
				setRefused({ name, text: failed.text });
				form.check({ [name]: failed.text });
			} else setFailure(failed);
		} catch {
			if (isGone.current) notify.error(NO_ANSWER.text);
			else setFailure(NO_ANSWER);
		} finally {
			setIsSaving(false);
		}
	};

	const field = (name: string, set: (value: string) => void) => ({
		name,
		// The password that is saved is the one that was sent.
		readOnly: isSaving,
		onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
			if (refused?.name === name) setRefused(null);
			set(event.target.value);
		},
	});

	return (
		<form ref={root} onSubmit={save} noValidate className="space-y-4" aria-label="Change password">
			<FormField
				id="account-current-password"
				label="Current password"
				layout="row"
				error={form.visibleErrors.password}
				onBlur={() => form.touch("password", "Current password")}
			>
				{(control) => (
					<PasswordInput
						{...control}
						{...field("password", setCurrent)}
						value={current}
						autoComplete="current-password"
					/>
				)}
			</FormField>
			<FormField
				id="account-new-password"
				label="New password"
				hint="At least 8 characters. Every other device is signed out."
				layout="row"
				error={form.visibleErrors["new-password"]}
				onBlur={() => form.touch("new-password", "New password")}
			>
				{(control) => (
					<PasswordInput
						{...control}
						{...field("new-password", setNext)}
						value={next}
						autoComplete="new-password"
					/>
				)}
			</FormField>
			<FormField
				id="account-confirm-password"
				label="Confirm new password"
				layout="row"
				error={form.visibleErrors["confirm-password"]}
				onBlur={() => form.touch("confirm-password", "Confirm new password")}
			>
				{(control) => (
					<PasswordInput
						{...control}
						{...field("confirm-password", setRepeated)}
						value={repeated}
						autoComplete="new-password"
					/>
				)}
			</FormField>
			<div>
				<AuthFormError message={failure?.text ?? ""} signIn={failure?.signIn} />
				<div className="flex flex-wrap justify-end gap-2">
					<Button variant="ghost" disabled={isLocked} onClick={onClose}>
						{cancelLabel}
					</Button>
					<Button
						type="submit"
						variant="outline"
						className={WRAPS}
						loading={isSaving}
						loadingText="Changing…"
					>
						Change password
					</Button>
				</div>
				<AuthFormStatus
					attempt={form.attempt}
					errorCount={form.errorCount}
					blurError={form.blurError}
					isBusy={isSaving}
				/>
			</div>
		</form>
	);
}
