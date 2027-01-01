"use client";

import { CircleAlert } from "lucide-react";
import { type RefObject, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { SignInLink } from "@/components/admin/sticky-save-bar";
import { BrandMark } from "@/components/brand-mark";
import { useErrorTitle } from "@/components/page-load-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input, type InputProps } from "@/components/ui/input";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { useVisibleErrors, type VisibleErrorsOptions } from "@/hooks/use-visible-errors";
import { isValidEmail } from "@/lib/contact-form";
import { cn } from "@/lib/utils";

/** Shown when an auth request never got an answer (offline, API down). */
export const SERVER_UNREACHABLE = "Couldn't reach the server. Check your connection and try again.";

/** A large button as wide as the card. With enlarged text its words wrap instead of crossing its edge. */
export const WIDE_BUTTON =
	"h-auto min-h-(--control-height-large) w-full py-2 text-center whitespace-normal max-sm:px-3";

/** A link button in a row of the card. Its words start on the card's edge, and wrap there with enlarged text. */
export const LINK_BUTTON =
	"-mx-1 h-auto min-h-(--control-height) max-w-[calc(100%+0.5rem)] px-1 text-left whitespace-normal";

export interface AuthError {
	code?: string;
	/** The library's own English. Never shown. */
	message?: string;
	status: number;
	/** The Worker's own reason, on a 5xx it answered itself. */
	error?: unknown;
}

const MESSAGES = new Map([
	[
		"INVALID_EMAIL_OR_PASSWORD",
		"That email and password don't match. Try again, or reset your password.",
	],
	["INVALID_CODE", "That code didn't work. Try the newest one in your app."],
	["INVALID_BACKUP_CODE", "That backup code didn't work. Check it, or try one you haven't used."],
	["TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", "Too many wrong codes. Sign in again to enter a new one."],
	// The hour is `accountLockout` in packages/auth/src/auth-options.ts.
	["ACCOUNT_TEMPORARILY_LOCKED", "Too many wrong codes. Wait an hour, then sign in again."],
	["INVALID_TWO_FACTOR_COOKIE", "That sign-in attempt expired. Sign in again."],
	["PASSWORD_TOO_SHORT", "Use at least 8 characters."],
	["PASSWORD_TOO_LONG", "Shorten this to 128 characters or fewer."],
]);

/**
 * Message for a failed auth response, from its code and status, never from the
 * library's `message`. The code comes first: a locked account arrives as a 429,
 * and "wait a minute" would be wrong for it. 502/504 is the same-origin bridge
 * (or the platform) not reaching the API; on any other 5xx the API did answer,
 * usually with its reason in `error`.
 */
export function authErrorMessage(error: AuthError, fallback: string): string {
	const known = error.code ? MESSAGES.get(error.code) : undefined;
	if (known) return known;
	if (error.status === 429) return "Too many attempts. Wait a minute and try again.";
	if (error.status === 502 || error.status === 504) return SERVER_UNREACHABLE;
	if (error.status >= 500) {
		const reason = typeof error.error === "string" && error.error ? ` (${error.error})` : "";
		return `The server had a problem${reason}. Try again. If it keeps failing, check the server logs.`;
	}
	return fallback;
}

/** What is wrong with an email address, or undefined. */
export function emailError(value: string): string | undefined {
	if (!value.trim()) return "Enter your email.";
	return isValidEmail(value) ? undefined : "Enter an email address, like you@example.com";
}

/** What is wrong with a new password, or undefined. The limits are Better Auth's defaults. */
export function newPasswordError(value: string, empty: string): string | undefined {
	if (!value) return empty;
	if (value.length < 8) return MESSAGES.get("PASSWORD_TOO_SHORT");
	return value.length > 128 ? MESSAGES.get("PASSWORD_TOO_LONG") : undefined;
}

/** The site's own logo, or the LinkDen mark until one is set. */
export function AuthLogo({ logoUrl }: { logoUrl: string | null }) {
	return logoUrl ? (
		<img src={logoUrl} alt="" className="size-10 rounded-md object-cover" />
	) : (
		<BrandMark className="size-10" />
	);
}

/**
 * The frame of every screen outside the editor: sign-in, reset and setup. One
 * card, with the theme control and `footer` under it. `wide` is for a form with
 * a preview beside it, and changes nothing below 1024px.
 */
export function AuthFrame({
	width = "narrow",
	logoUrl,
	footer,
	children,
}: {
	width?: "narrow" | "wide";
	logoUrl: string | null;
	footer?: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<div className="flex min-h-dvh flex-col bg-background px-4 py-6 text-foreground sm:px-6 sm:py-8 lg:px-8">
			{/* From a fixed place, not centred: what arrives late then only grows downwards. */}
			<div
				className={cn(
					"mx-auto w-full max-w-[420px] sm:mt-[10dvh]",
					width === "wide" && "lg:mt-0 lg:max-w-[960px]",
				)}
			>
				<main className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-surface sm:p-6">
					<div className="mb-6">
						<AuthLogo logoUrl={logoUrl} />
					</div>
					{children}
				</main>
				<footer className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
					<ThemeToggle />
					{footer}
				</footer>
			</div>
		</div>
	);
}

/**
 * One screen inside the frame: its h1, its sentence and its content. Focus moves
 * here when it opens, so the change is heard and Tab goes on from here:
 *
 * - `load`: the page itself opened. The first field with a mouse, else the heading,
 *   because on touch a field would open the keyboard over the page.
 * - `step`: it replaced another screen. The first field with a mouse, else the heading.
 * - `heading`: always the heading, for a screen that has news.
 *
 * A field the person is already in keeps the focus.
 *
 * The first field is the one with `data-first-focus`; the value "always" is for a
 * screen whose only task is that field. The step and the sentence describe the
 * heading, so they are heard with it.
 */
export function AuthView({
	title,
	description,
	focus,
	progress,
	children,
}: {
	title: string;
	description?: React.ReactNode;
	focus: "load" | "step" | "heading";
	/** Setup's step line, above the heading. */
	progress?: React.ReactNode;
	children?: React.ReactNode;
}) {
	const id = useId();
	const root = useRef<HTMLDivElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const arrive = useEffectEvent(() => {
		// It replaced another screen, which may have been scrolled. Before the return below,
		// because the code screen's field has the focus already.
		if (focus === "step") document.documentElement.scrollTop = 0;
		// The person may have started in a field before the page was ready.
		if (root.current?.contains(document.activeElement)) {
			// With enlarged text the code field may be below a small window.
			if (focus === "step") document.activeElement?.scrollIntoView?.({ block: "nearest" });
			return;
		}
		if (focus === "heading") document.documentElement.scrollTop = 0;
		const field = root.current?.querySelector<HTMLElement>("[data-first-focus]");
		const isMouse = window.matchMedia?.("(pointer: fine)").matches ?? true;
		const takesField =
			focus !== "heading" && field && (isMouse || field.dataset.firstFocus === "always");
		(takesField ? field : heading.current)?.focus();
	});
	useEffect(() => arrive(), []);
	// The tab says which screen is open. The layouts' titles are for the first paint.
	useErrorTitle(`${title} · LinkDen`);

	return (
		<div ref={root} className="flex flex-col gap-6">
			<div className="flex flex-col gap-2">
				{progress && <div id={`${id}-progress`}>{progress}</div>}
				<h1
					ref={heading}
					tabIndex={-1}
					aria-describedby={
						[progress && `${id}-progress`, description && `${id}-description`]
							.filter(Boolean)
							.join(" ") || undefined
					}
					className="group/title font-display text-title-sm text-balance outline-none"
				>
					{/* Round the words: a block with two lines is as wide as the card. */}
					<span className="rounded-sm group-focus-visible/title:outline-2 group-focus-visible/title:outline-offset-2">
						{title}
					</span>
				</h1>
				{description && (
					<div id={`${id}-description`} className="text-ui text-pretty text-muted-foreground">
						{description}
					</div>
				)}
			</div>
			{children}
		</div>
	);
}

/**
 * A failure of the whole form, just above its buttons. The live region stays
 * mounted, so a new message is announced. `signIn` adds the link for a session
 * that ended.
 */
export function AuthFormError({
	id,
	message,
	signIn = false,
	children,
}: {
	id?: string;
	message: string;
	signIn?: boolean;
	/** More after the message, such as a link. */
	children?: React.ReactNode;
}) {
	return (
		<div role="alert">
			{message && (
				<Alert variant="destructive" className="mb-4">
					<CircleAlert aria-hidden="true" />
					{/* A link keeps its 44px target without making its line taller. */}
					<AlertDescription id={id} className="self-center [&_a]:-my-3 [&_a]:text-foreground">
						{message}
						{children}
						{signIn && (
							<>
								{" "}
								<SignInLink />
							</>
						)}
					</AlertDescription>
				</Alert>
			)}
		</div>
	);
}

/** `useVisibleErrors`, plus how many tries found errors, so `AuthFormStatus` says the count each time. */
export function useAuthErrors(
	errors: Record<string, string | undefined>,
	options?: VisibleErrorsOptions,
) {
	const form = useVisibleErrors(errors, options);
	const [attempt, setAttempt] = useState(0);
	const check = (checked: Record<string, string | undefined>) => {
		const isRight = form.check(checked);
		if (!isRight) setAttempt((count) => count + 1);
		return isRight;
	};
	return { ...form, check, attempt };
}

/**
 * Goes to the field that the server refused and selects its text, after the render that
 * marks it. A screen reader then reads the field with its message, but not when the focus
 * was there already (Enter pressed in the field). Then this returns the message, for
 * `AuthFormStatus` to say.
 */
export function useRefusedField(
	/** Null when no field was refused. A new object for each refusal. */
	refused: { text: string } | null,
	field: RefObject<HTMLInputElement | null>,
): string {
	const [unread, setUnread] = useState("");
	useEffect(() => {
		const input = refused && field.current;
		setUnread(input && input === document.activeElement ? refused.text : "");
		input?.focus();
		input?.select();
	}, [refused, field]);
	return unread;
}

const SLOW_MS = 20_000;

/**
 * The form's one status line. It says how many fields are wrong when a submit
 * finds some, a field's error when the person leaves it, what the server refused
 * when the focus did not move, and (in view) that a request is slow.
 */
export function AuthFormStatus({
	attempt = 0,
	errorCount,
	blurError,
	refusal = "",
	isBusy,
}: {
	/** Goes up with each try that found errors. */
	attempt?: number;
	errorCount: number;
	blurError: string | null;
	/** From `useRefusedField`. */
	refusal?: string;
	isBusy: boolean;
}) {
	/** The words, and the try they belong to. */
	const [said, setSaid] = useState({ text: "", attempt: 0 });
	const [isSlow, setIsSlow] = useState(false);

	const hasErrors = errorCount > 0;
	// On each try, and when all errors are gone. Fixing one field says nothing.
	const sayCount = useEffectEvent(() =>
		setSaid({
			attempt,
			text:
				errorCount === 0
					? ""
					: errorCount === 1
						? "1 field needs fixing"
						: `${errorCount} fields need fixing`,
		}),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs on each try, and when errors are all gone
	useEffect(() => sayCount(), [hasErrors, attempt]);
	useEffect(() => {
		if (!blurError) return;
		setSaid((before) => ({ ...before, text: blurError }));
		// Fixed or sent again: only these words go, so a new count stays.
		return () =>
			setSaid((before) => (before.text === blurError ? { ...before, text: "" } : before));
	}, [blurError]);
	// It replaces what was said before, which must not come back when it goes.
	useEffect(() => {
		if (refusal) setSaid((before) => ({ ...before, text: "" }));
	}, [refusal]);

	useEffect(() => {
		if (!isBusy) return;
		const timer = setTimeout(() => setIsSlow(true), SLOW_MS);
		return () => {
			clearTimeout(timer);
			setIsSlow(false);
		};
	}, [isBusy]);

	return (
		<p role="status" className={isSlow ? "mt-3 text-helper text-muted-foreground" : "sr-only"}>
			{isSlow ? (
				"This is taking longer than usual. It may still finish."
			) : refusal ? (
				<span key="refusal">{refusal}</span>
			) : (
				// New on each try: the same count twice is then announced twice.
				<span key={said.attempt}>{said.text}</span>
			)}
		</p>
	);
}

/** An email address field, 44px high. Give it `autoComplete`: "username" at sign-in, else "email". */
export function EmailInput(props: Omit<InputProps, "type" | "size">) {
	return (
		<Input
			name="email"
			placeholder="you@example.com"
			autoCapitalize="none"
			spellCheck={false}
			{...props}
			type="email"
			size="lg"
		/>
	);
}
