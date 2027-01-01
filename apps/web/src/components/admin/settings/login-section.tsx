"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AuthFormError, AuthFormStatus, emailError } from "@/components/admin/auth-form";
import { SectionCard } from "@/components/admin/section-header";
import { mutationErrorMessage } from "@/components/admin/settings/mutation-error";
import { Button } from "@/components/ui/button";
import { FormField, SettingList } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useVisibleErrors } from "@/hooks/use-visible-errors";
import { authClient } from "@/lib/auth-client";
import { notify } from "@/lib/notify";
import { trpc } from "@/utils/trpc";
import { isEmailSetUp } from "./email-section";
import {
	type AccountFailure,
	accountFailure,
	NO_ANSWER,
	PasswordForm,
	useLeavableRequest,
	WRAPS,
} from "./password-form";
import { TwoFactorDialog, type TwoFactorMode } from "./two-factor-dialog";

// Padding on an inline link makes it 25px high, 45px on touch, without moving the lines.
const LINK =
	"rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:py-3.75";

/** What the settings say about sending email. "unknown": they didn't load. */
type EmailState = "loading" | "unknown" | "missing" | "ready";

/** Preferences, the next card, reads the same query and has its Try again button. */
const NOT_CHECKED = "Couldn't check your email settings. Choose Try again under Preferences.";

function emailState(saved: Record<string, string> | undefined, isError: boolean): EmailState {
	if (!saved) return isError ? "unknown" : "loading";
	return isEmailSetUp({
		emailProvider: saved.email_provider ?? "",
		// A saved key comes back as a mask, so "not empty" is all there is to know.
		emailApiKey: saved.email_api_key ?? "",
		emailFrom: saved.email_from ?? "",
	})
		? "ready"
		: "missing";
}

/**
 * Email, password, two-factor sign-in and email sign-in links. Each one acts by
 * itself: the page's save bar covers none of them.
 */
export function LoginSection() {
	const { data: session } = authClient.useSession();
	const user = session?.user;
	const settings = useQuery(trpc.settings.getAll.queryOptions());
	const email = emailState(settings.data, settings.isError);

	// The session answers a moment after a change. Without one, keep the last answer.
	const reported = user ? !!(user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled : null;
	const [lastReported, setLastReported] = useState(reported);
	const [isTwoFactorOn, setIsTwoFactorOn] = useState(reported === true);
	if (reported !== null && reported !== lastReported) {
		setLastReported(reported);
		setIsTwoFactorOn(reported);
	}
	const [dialog, setDialog] = useState<{ mode: TwoFactorMode; isOpen: boolean }>({
		mode: "on",
		isOpen: false,
	});

	return (
		<SectionCard icon={Lock} title="Sign-in and security">
			<SettingList>
				<EditRow
					title="Email"
					text={<span dir="auto">{user?.email ?? "…"}</span>}
					action="Change email"
					blocked={
						email === "loading"
							? "Checking your email settings…"
							: email === "unknown"
								? NOT_CHECKED
								: email === "missing" && (
										<>
											<Link href="/admin/settings/email" className={LINK}>
												Set up email
											</Link>{" "}
											to change your address.
										</>
									)
					}
				>
					{(close) => <EmailForm currentEmail={user?.email} state={email} onClose={close} />}
				</EditRow>
				<EditRow
					title="Password"
					text="Use one you don't use anywhere else."
					action="Change password"
				>
					{(close) => <PasswordForm onClose={close} />}
				</EditRow>
				<Row
					title="Two-factor sign-in"
					text={
						<>
							<span className="font-medium text-foreground">{isTwoFactorOn ? "On" : "Off"}</span>
							<span className="block">
								Asks for a code from an app on your phone when you sign in.
							</span>
						</>
					}
				>
					<Button
						variant="outline"
						aria-label={`Turn ${isTwoFactorOn ? "off" : "on"} two-factor sign-in`}
						onClick={() => setDialog({ mode: isTwoFactorOn ? "off" : "on", isOpen: true })}
					>
						{isTwoFactorOn ? "Turn off" : "Turn on"}
					</Button>
				</Row>
				{isTwoFactorOn && (
					<Row title="Backup codes" text="Let you sign in without your phone. Each one works once.">
						<Button variant="outline" onClick={() => setDialog({ mode: "renew", isOpen: true })}>
							Get new codes
						</Button>
					</Row>
				)}
				<SignInLinksRow
					isOn={settings.data?.magic_link_enabled === "true"}
					email={email}
					isTwoFactorOn={isTwoFactorOn}
				/>
			</SettingList>
			<TwoFactorDialog
				mode={dialog.mode}
				open={dialog.isOpen}
				onOpenChange={(isOpen) => setDialog((before) => ({ ...before, isOpen }))}
				onChange={setIsTwoFactorOn}
			/>
		</SectionCard>
	);
}

function Row({
	title,
	text,
	children,
}: {
	title: string;
	text: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
			<div className="min-w-0 grow basis-36 space-y-1">
				<p className="text-ui font-medium">{title}</p>
				<div className="text-helper wrap-anywhere text-muted-foreground">{text}</div>
			</div>
			<div className="shrink-0">{children}</div>
		</div>
	);
}

/** A row whose button opens a small form under it. Closing gives the focus back to the button. */
function EditRow({
	title,
	text,
	action,
	blocked,
	children,
}: {
	title: string;
	text: React.ReactNode;
	/** The button's full name. "Change" is what it shows. */
	action: string;
	/** Why it can't be changed now. */
	blocked?: React.ReactNode;
	children: (close: () => void) => React.ReactNode;
}) {
	const [isOpen, setIsOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const form = useRef<HTMLDivElement>(null);
	const hasOpened = useRef(false);
	useEffect(() => {
		if (isOpen) {
			hasOpened.current = true;
			// On touch a text field would open the keyboard.
			const isTouch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
			(isTouch ? form.current : form.current?.querySelector("input"))?.focus();
		} else if (hasOpened.current) button.current?.focus();
	}, [isOpen]);
	const reasonId = `account-${title.toLowerCase()}-reason`;

	return (
		<div className="space-y-4">
			<Row
				title={title}
				text={
					<>
						{text}
						{/* On touch the link's area starts above its line: 12px keep it off the text there. */}
						{blocked && (
							<span id={reasonId} className="block pointer-coarse:pt-3">
								{blocked}
							</span>
						)}
					</>
				}
			>
				{!isOpen && (
					<Button
						ref={button}
						variant="outline"
						aria-label={action}
						disabled={!!blocked}
						focusableWhenDisabled={!!blocked}
						aria-describedby={blocked ? reasonId : undefined}
						onClick={() => setIsOpen(true)}
					>
						Change
					</Button>
				)}
			</Row>
			{isOpen && (
				<div ref={form} tabIndex={-1} className="rounded-sm focus-ring">
					{children(() => setIsOpen(false))}
				</div>
			)}
		</div>
	);
}

/** Asks for a new sign-in address. Nothing changes until both emailed links are opened. */
function EmailForm({
	currentEmail,
	state,
	onClose,
}: {
	currentEmail?: string;
	/** Email can stop being set up, in another tab, while the form is open. */
	state: EmailState;
	onClose: () => void;
}) {
	const [email, setEmail] = useState("");
	const [isSending, setIsSending] = useState(false);
	const [failure, setFailure] = useState<AccountFailure | null>(null);
	const root = useRef<HTMLFormElement>(null);
	const { isLocked, isGone, cancelLabel } = useLeavableRequest(isSending);
	useUnsavedChanges(email !== "", isSending);
	const isSame = email.trim().toLowerCase() === currentEmail?.toLowerCase();
	const form = useVisibleErrors(
		{ email: isSame ? "You already sign in with this address." : emailError(email) },
		{ root, empty: email.trim() ? [] : ["email"] },
	);

	const send = async (event: React.FormEvent) => {
		event.preventDefault();
		if (isSending) return;
		setFailure(null);
		if (state !== "ready") {
			const text = state === "missing" ? "Set up email to change your address." : NOT_CHECKED;
			setFailure({ text, signIn: false });
			return;
		}
		if (!form.attempt()) return;
		setIsSending(true);
		try {
			// The client answers `{ error }` instead of throwing.
			const { error } = await authClient.changeEmail({
				newEmail: email.trim(),
				callbackURL: "/admin/login?email-change=next",
			});
			if (error) {
				const failed = accountFailure(error, "Couldn't change your email. Try again.");
				if (isGone.current) notify.error(failed.text);
				else setFailure(failed);
				return;
			}
			notify.success(
				"Check your current email for the first link. Your email changes after you open both links.",
			);
			if (!isGone.current) onClose();
		} catch {
			if (isGone.current) notify.error(NO_ANSWER.text);
			else setFailure(NO_ANSWER);
		} finally {
			setIsSending(false);
		}
	};

	return (
		<form ref={root} onSubmit={send} noValidate className="space-y-4" aria-label="Change email">
			<FormField
				id="account-new-email"
				label="New email address"
				hint="Two emails confirm the change: first at your current address, then at the new one. Nothing changes until you open both links."
				layout="row"
				error={form.visibleErrors.email}
				onBlur={() => form.touch("email", "New email address")}
			>
				{(control) => (
					<Input
						{...control}
						name="email"
						type="email"
						autoComplete="email"
						autoCapitalize="none"
						spellCheck={false}
						placeholder="you@example.com"
						readOnly={isSending}
						value={email}
						onChange={(event) => setEmail(event.target.value)}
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
						loading={isSending}
						loadingText="Sending…"
					>
						Change email
					</Button>
				</div>
				<AuthFormStatus
					errorCount={form.errorCount}
					blurError={form.blurError}
					isBusy={isSending}
				/>
			</div>
		</form>
	);
}

const LINKS_TOAST = "sign-in-links";
const LINKS_UNKNOWN = "Couldn't check whether email sign-in links are on.";

// Both outlive the row: a change or a read goes on after its page is left, and must know of a press
// made after coming back.
/** The `wanted` of the row that was pressed last, while its change runs. An older row stops. */
let newestPress: object | null = null;
/** Goes up with every press, on the switch or on Try again: only the newest Try again may answer. */
let turn = 0;

function SignInLinksRow({
	isOn,
	email,
	isTwoFactorOn,
}: {
	isOn: boolean;
	email: EmailState;
	isTwoFactorOn: boolean;
}) {
	const qc = useQueryClient();
	// One after the other, also after leaving the page and coming back: the last press is the last one saved.
	const save = useMutation({
		...trpc.settings.updateBulk.mutationOptions(),
		scope: { id: "magic_link_enabled" },
	});
	/** What the person just chose, until the server has answered. */
	const [chosen, setChosen] = useState<boolean | null>(null);
	const isShownOn = chosen ?? isOn;
	const isBlocked = email !== "ready" || isTwoFactorOn;
	/** The newest choice while a request runs. A second press waits for its turn, so the last one wins. */
	const wanted = useRef<boolean | null>(null);

	const { queryKey } = trpc.settings.getAll.queryOptions();
	const show = (isStored: boolean) =>
		qc.setQueryData(queryKey, (old) => old && { ...old, magic_link_enabled: String(isStored) });
	/** What the server has now; null when that can't be read. A read of its own: one of all the
	 * settings may have started before the change. */
	const readStored = async () => {
		const one = trpc.settings.get.queryOptions({ key: "magic_link_enabled" });
		// A read still on its way may be older than the change, and a second one would join it.
		await qc.cancelQueries({ queryKey: one.queryKey, exact: true });
		return qc
			.fetchQuery({
				...one,
				staleTime: 0,
				gcTime: 0,
				retry: false,
				meta: { skipErrorToast: true },
			})
			.then((row) => row?.value === "true")
			.catch(() => null);
	};
	const say = (isStored: boolean) => {
		notify.dismiss(LINKS_TOAST);
		notify.saved(`Email sign-in links are ${isStored ? "on" : "off"}`, { canPublish: false });
	};
	/** Try again, when nobody knows what is stored: asks, and changes nothing. */
	const check = async () => {
		// A change that is running gives its own answer, and needs its own read.
		if (newestPress) return;
		const mine = ++turn;
		// Sonner removes the pressed toast after 200ms and two animation frames, and a new one with
		// the same id along with it.
		const isGone = new Promise((done) => setTimeout(done, 400));
		const [stored] = await Promise.all([readStored(), isGone]);
		// So does a press made meanwhile, also one that is done by now: this read is older.
		if (turn !== mine) return;
		if (stored === null) {
			notify.error(LINKS_UNKNOWN, { id: LINKS_TOAST, retry: () => void check() });
			return;
		}
		show(stored);
		say(stored);
	};

	const change = async (next: boolean) => {
		turn += 1;
		newestPress = wanted;
		setChosen(next);
		const isRunning = wanted.current !== null;
		wanted.current = next;
		if (isRunning) return;
		let sent = next;
		const isNewest = () => newestPress === wanted;
		try {
			do {
				sent = wanted.current ?? sent;
				try {
					await save.mutateAsync([{ key: "magic_link_enabled", value: String(sent) }]);
					show(sent);
				} catch (error) {
					// A newer choice is sent whatever became of this one: it may have arrived, with
					// only its answer lost. With no newer one, a read tells.
					if (!isNewest() || wanted.current !== sent) continue;
					const stored = await readStored();
					if (!isNewest() || wanted.current !== sent) continue;
					if (stored === null) {
						notify.error(mutationErrorMessage(error, LINKS_UNKNOWN), {
							id: LINKS_TOAST,
							retry: () => void check(),
						});
						return;
					}
					show(stored);
					if (stored !== sent) {
						const failed = "Couldn't change email sign-in links. Try again.";
						notify.error(mutationErrorMessage(error, failed), { id: LINKS_TOAST });
						return;
					}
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

	return (
		<FormField
			id="account-sign-in-links"
			label="Email sign-in links"
			layout="switch"
			hint={
				email === "loading" ? (
					"Checking your email settings…"
				) : email === "unknown" ? (
					NOT_CHECKED
				) : email === "missing" ? (
					// 12px on touch, as in EditRow: the field adds the other 4.
					<span className="block pointer-coarse:pt-2">
						<Link href="/admin/settings/email" className={LINK}>
							Set up email
						</Link>{" "}
						to use this.
					</span>
				) : isTwoFactorOn ? (
					isShownOn ? (
						"Paused while two-factor sign-in is on. They work again when you turn two-factor off, unless you switch this off."
					) : (
						"Not available while two-factor sign-in is on."
					)
				) : (
					"Get a link by email instead of typing your password. Takes effect right away."
				)
			}
		>
			{(control) => (
				<Switch
					{...control}
					checked={isShownOn}
					onCheckedChange={(next) => void change(next)}
					// It can always be turned off.
					disabled={!isShownOn && isBlocked}
				/>
			)}
		</FormField>
	);
}
