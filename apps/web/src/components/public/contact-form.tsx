import { type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useKeyboardInset } from "@/hooks/use-keyboard-inset";
import {
	CONTACT_LIMITS,
	type ContactFormField,
	type ContactFormValues,
	contactSubmitErrorMessage,
	FORM_UNAVAILABLE,
	isCaptchaRequired,
	NOT_SENT_OFFLINE,
	resolveCaptchaProvider,
	shouldAskWhereMet,
	validateContactForm,
	WHERE_MET_OPTIONS,
	whereMetLabel,
} from "@/lib/contact-form";
import { createContactSubmit } from "@/lib/public-contact";
import { CaptchaWidget } from "./captcha-widget";
import {
	AgreementRow,
	CAPTCHA_HEIGHTS,
	type ContactFormProps,
	controlClasses,
	fieldBoxClasses,
	fieldRowClasses,
	formClasses,
	messageClasses,
	nameGridClasses,
	narrowLabelClasses,
	PreviewCaption,
	policyLinkClasses,
	SEND_LABEL,
	sendButtonClasses,
} from "./contact-form-layout";
import { palette } from "./page-colors";
import { ownerWords } from "./page-direction";
import { PrivacyNoticeLink } from "./privacy-notice";
import { pageLocale } from "./use-lazy-part";

/** A send with no answer after this stops waiting (SPEC 5.13). */
const SEND_LIMIT_MS = 30_000;

const EMPTY_FORM: ContactFormValues = {
	firstName: "",
	lastName: "",
	email: "",
	whereMet: "",
	message: "",
	consent: false,
};

type Errors = Partial<Record<ContactFormField, string>>;

/**
 * Everything the form remembers. The dialog calls this outside its popup, so
 * closing it takes away the fields but not the text or a send on its way.
 */
export function useContactForm(props: ContactFormProps) {
	const { blockId, blockTitle, config, action, isPreview, captchaProvider, captchaSiteKey } = props;
	const askWhereMet = shouldAskWhereMet(config);
	// CAPTCHA on means the server rejects token-less submissions (fail closed),
	// so the widget gates submit; a provider without a site key can't be solved.
	const captchaRequired = isCaptchaRequired(captchaProvider);
	const unavailable =
		!isPreview && captchaRequired && !resolveCaptchaProvider(captchaProvider, captchaSiteKey);

	const [values, setValues] = useState(EMPTY_FORM);
	/** "Other" is chosen, so the text field below the select holds the answer. */
	const [other, setOther] = useState(false);
	/** The words typed under "Other", while another answer is chosen. */
	const otherText = useRef("");
	const [errors, setErrors] = useState<Errors>({});
	const [notice, setNotice] = useState("");
	const [pending, setPending] = useState(false);
	const [sendError, setSendError] = useState("");
	/** Raised by each press on Send. It keys the messages, so the same words are read out again. */
	const [attempt, setAttempt] = useState(0);
	const [sent, setSent] = useState(false);
	/** The answer came after the visitor had left the form: the thank-you text leaves focus alone. */
	const [movedOn, setMovedOn] = useState(false);
	const [captchaToken, setCaptchaToken] = useState<string | null>(null);
	// Tokens are single-use: bumping the key remounts a fresh widget.
	const [captchaKey, setCaptchaKey] = useState(0);
	// A form on the page contacts the spam check service only once it is used.
	const [captchaActive, setCaptchaActive] = useState(config.displayMode !== "inline");
	// Honeypot: hidden from people, so only bots fill it. The server then answers
	// success but stores and sends nothing.
	const [honeypot, setHoneypot] = useState("");
	const sending = useRef(false);

	// Two previews can show the same block at once.
	const previewId = useId();
	const key = isPreview ? previewId : blockId;
	const ids: Record<ContactFormField, string> = {
		firstName: `connect-fname-${key}`,
		lastName: `connect-lname-${key}`,
		email: `connect-email-${key}`,
		whereMet: `connect-wheremet-${key}`,
		message: `connect-message-${key}`,
		consent: `connect-consent-${key}`,
		captcha: `connect-captcha-${key}`,
	};

	const check = (next: ContactFormValues, token: string | null): Errors =>
		validateContactForm(next, { askWhereMet, captchaRequired, captchaToken: token });

	/** Only a field that already shows an error is checked while somebody types. */
	const recheck = (field: ContactFormField, message: string | undefined) => {
		if (!errors[field]) return;
		const { [field]: _, ...rest } = errors;
		setErrors(message ? { ...rest, [field]: message } : rest);
	};

	const update = <F extends keyof ContactFormValues>(field: F, value: ContactFormValues[F]) => {
		// The request has its copy: words typed now would be lost.
		if (sending.current) return;
		const next = { ...values, [field]: value };
		setValues(next);
		setNotice("");
		recheck(field, check(next, captchaToken)[field]);
	};

	const chooseWhereMet = (option: string) => {
		if (sending.current) return;
		if (other) otherText.current = values.whereMet;
		setOther(option === "Other");
		if (option !== "Other") return update("whereMet", option);
		// The field comes back with its words, and starts with no error.
		setValues({ ...values, whereMet: otherText.current });
		setNotice("");
		recheck("whereMet", undefined);
	};

	const setToken = (token: string | null) => {
		setCaptchaToken(token);
		if (token) recheck("captcha", undefined);
	};

	const freshCaptcha = () => {
		setCaptchaToken(null);
		setCaptchaKey((k) => k + 1);
	};

	const send = async () => {
		sending.current = true;
		setPending(true);
		setSendError("");
		const giveUp = new AbortController();
		const limit = window.setTimeout(() => giveUp.abort(), SEND_LIMIT_MS);
		try {
			if (!action)
				throw Object.assign(new Error("No contact action"), { data: { code: "FORBIDDEN" } });
			await createContactSubmit(action)(
				{
					firstName: values.firstName.trim(),
					lastName: values.lastName.trim(),
					email: values.email.trim(),
					whereMet: askWhereMet ? values.whereMet.trim() : "",
					message: values.message.trim() || undefined,
					blockId,
					blockTitle: blockTitle || undefined,
					consent: true,
					captchaToken: captchaToken ?? undefined,
					website: honeypot || undefined,
				},
				giveUp.signal,
			);
			setMovedOn(hasMovedOn(document.getElementById(ids.firstName)?.closest("form")));
			setSent(true);
			setValues(EMPTY_FORM);
			setOther(false);
			otherText.current = "";
			setHoneypot("");
		} catch (error) {
			setSendError(contactSubmitErrorMessage(error));
		} finally {
			window.clearTimeout(limit);
			sending.current = false;
			setPending(false);
			freshCaptcha();
		}
	};

	const submit = () => {
		// aria-disabled (not `disabled`) keeps focus on the button while sending.
		if (isPreview || sending.current) return;
		if (unavailable) {
			document.getElementById(ids.captcha)?.focus();
			return;
		}
		setAttempt((n) => n + 1);
		setCaptchaActive(true);
		const found = check(values, captchaToken);
		const fields = (Object.keys(ids) as ContactFormField[]).filter((f) => found[f]);
		setErrors(found);
		const first = fields[0];
		if (!first) {
			setNotice("");
			// Not started, so the solved spam check stays good.
			if (navigator.onLine === false) {
				setSendError(NOT_SENT_OFFLINE);
				return;
			}
			void send();
			return;
		}
		setSendError("");
		setNotice(fields.length === 1 ? "1 field needs fixing" : `${fields.length} fields need fixing`);
		// Focus goes to the first problem. With "Other" chosen, that is the text
		// field under the select.
		(
			(first === "whereMet" && document.getElementById(`${ids.whereMet}-other`)) ||
			document.getElementById(ids[first])
		)?.focus();
	};

	return {
		props,
		ids,
		values,
		update,
		other,
		chooseWhereMet,
		errors,
		attempt,
		status: pending ? "Sending your message…" : notice,
		pending,
		sendError,
		sent,
		movedOn,
		again: () => {
			// Drawn at once, so the field takes focus inside the press: phones open their keyboard only then.
			flushSync(() => setSent(false));
			document.getElementById(ids.firstName)?.focus();
		},
		unavailable,
		submit,
		honeypot,
		setHoneypot,
		askWhereMet,
		captcha: {
			required: captchaRequired,
			key: captchaKey,
			active: captchaActive,
			activate: () => setCaptchaActive(true),
			setToken,
		},
		/** The fields have left the page: a dialog opened again asks for a new spam check and starts at the top. */
		leave: () => {
			setCaptchaToken(null);
			setMovedOn(false);
		},
	};
}

export type ContactFormState = ReturnType<typeof useContactForm>;

// Native outline (not a 20%-alpha ring) so the indicator is 2px and inherits
// the computed `outlineColor`.
const fieldClasses = `peer ${controlClasses} transition-[border-color,background-color,color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid`;

// Floated label (filled/focused fields and the always-filled select): a tight
// 16px line 6px from the top, so its glyphs clear the value text that starts
// below the 1px border + 20px top padding.
const FLOATED_LABEL = "top-1.5 translate-y-0 text-[length:1em] leading-4 font-medium";
const LABEL =
	"pointer-events-none absolute start-4 transition-[top,translate,font-size,line-height] duration-200";

const fieldStyle: React.CSSProperties = {
	borderColor: palette.fieldEdge,
	backgroundColor: palette.fieldFill,
	color: palette.cardFg,
	outlineColor: palette.fieldFocus,
};
const invalidStyle: React.CSSProperties = { borderColor: palette.errorInk };

/** Starts under the words of its field: `inset` follows the page's direction, the English in it does not. */
function FieldError({
	id,
	inset = "ps-4 @max-[11rem]/field:ps-0",
	children,
}: {
	id: string;
	inset?: string;
	children: ReactNode;
}) {
	return (
		<span
			id={id}
			className="@container/field mt-1 block text-sm"
			style={{ color: palette.errorInk }}
		>
			<span className={`block ${inset}`}>
				<span dir="ltr">{children}</span>
			</span>
		</span>
	);
}

/** What ties a control to its error. */
const problem = (id: string, error: string | undefined) => ({
	"aria-describedby": error ? `${id}-error` : undefined,
	"aria-invalid": error ? true : undefined,
});

function FloatingField({
	id,
	label,
	type = "text",
	required = false,
	value,
	onChange,
	error,
	multiline = false,
	autoComplete,
	counterMax,
	readOnly,
}: {
	id: string;
	label: string;
	type?: string;
	required?: boolean;
	value: string;
	onChange: (val: string) => void;
	error?: string;
	multiline?: boolean;
	autoComplete?: string;
	/** From 80% of this many characters the field counts them. */
	counterMax?: number;
	/** While a message is sent. Not `disabled`: that drops focus. */
	readOnly?: boolean;
}) {
	// Filled and empty states are mutually exclusive class sets — mixing `top-1/2`
	// and `top-3` in one string let CSS order (not intent) pick the winner.
	const place = multiline
		? value
			? "top-2 text-[length:1em] leading-4 font-medium"
			: "top-4 text-sm peer-focus:top-2 peer-focus:text-[length:1em] peer-focus:leading-4 peer-focus:font-medium"
		: value
			? FLOATED_LABEL
			: "top-1/2 text-sm -translate-y-1/2 peer-focus:top-1.5 peer-focus:translate-y-0 peer-focus:text-[length:1em] peer-focus:leading-4 peer-focus:font-medium";

	const controlProps = {
		id,
		// Only tells an empty field from a filled one. Hidden with opacity: forced colors repaint a
		// transparent color, and the word then showed under its label.
		placeholder: label,
		required,
		readOnly,
		value,
		...problem(id, error),
	};
	// Trimmed, as it is checked and sent.
	const used = value.trim().length;

	return (
		<div>
			{/* The label is positioned against this box, so the error stays outside it. */}
			<div className={fieldBoxClasses}>
				<div className={fieldRowClasses}>
					{multiline ? (
						<>
							<textarea
								{...controlProps}
								style={
									{
										...fieldStyle,
										borderColor: undefined,
										"--ld-edge": error ? palette.errorInk : palette.fieldEdge,
									} as React.CSSProperties
								}
								rows={3}
								onChange={(e) => onChange(e.target.value)}
								className={`${fieldClasses} ${messageClasses} resize-none placeholder:opacity-0`}
							/>
							{/* The visible outline: the field's own top border is its label strip, unless the label is above. */}
							<div
								aria-hidden="true"
								className="pointer-events-none absolute inset-0 rounded-md border transition-[border-color] duration-200 @max-[11rem]/field:hidden"
								style={{ borderColor: palette.fieldEdge, ...(error && invalidStyle) }}
							/>
						</>
					) : (
						<input
							{...controlProps}
							type={type}
							autoComplete={autoComplete}
							// An address reads left to right on every page.
							dir={type === "email" ? "ltr" : undefined}
							spellCheck={type === "email" ? false : undefined}
							style={{ ...fieldStyle, ...(error && invalidStyle) }}
							onChange={(e) => onChange(e.target.value)}
							className={`${fieldClasses} pt-5 placeholder:opacity-0 @max-[11rem]/field:pt-2`}
						/>
					)}
					<label
						htmlFor={id}
						className={`${LABEL} ${place} ${narrowLabelClasses}`}
						style={{ color: palette.mutedFg }}
					>
						{label}
					</label>
				</div>
			</div>
			{error && <FieldError id={`${id}-error`}>{error}</FieldError>}
			{counterMax !== undefined && used >= counterMax * 0.8 && (
				<span
					className="mt-1 block text-end text-small tabular-nums"
					style={{ color: used > counterMax ? palette.errorInk : palette.mutedFg }}
				>
					<span dir="ltr">
						{used.toLocaleString("en-US")}/{counterMax.toLocaleString("en-US")}
					</span>
				</span>
			)}
		</div>
	);
}

function WhereMetSelect({ form }: { form: ContactFormState }) {
	const { other, values, update, chooseWhereMet } = form;
	const id = form.ids.whereMet;
	// With "Other" chosen the text input below owns the error: the select is valid.
	const selectError = other ? undefined : form.errors.whereMet;
	const otherError = other ? form.errors.whereMet : undefined;
	// The native <option> popup inherits the <select>'s background/color. A
	// translucent bg makes the popup unreadable on dark presets, so use a SOLID
	// surface here (and set each option explicitly for cross-browser safety).
	const solid: React.CSSProperties = { backgroundColor: palette.card, color: palette.cardFg };

	return (
		<div className="space-y-2">
			<div>
				<div className={fieldBoxClasses}>
					<div className={fieldRowClasses}>
						<select
							id={id}
							required
							// A select has no readOnly: chooseWhereMet ignores the change.
							aria-disabled={form.pending || undefined}
							value={other ? "Other" : values.whereMet}
							onChange={(e) => chooseWhereMet(e.target.value)}
							// The longest answer fits; 16px at least, as in controlClasses.
							className={`${fieldClasses} appearance-none pt-5 @max-[11rem]/field:ps-2 @max-[11rem]/field:pe-7 @max-[11rem]/field:pt-2 @max-[11rem]/field:text-[max(16px,0.875rem)] @max-[11rem]/field:leading-6`}
							style={{
								...fieldStyle,
								...solid,
								// The same page tint the text fields carry, over the solid popup surface.
								backgroundImage: `linear-gradient(${palette.fieldFill}, ${palette.fieldFill})`,
								...(selectError && invalidStyle),
							}}
							{...problem(id, selectError)}
						>
							<option value="" style={solid}>
								{/* The mark at the end keeps the dots after the word on a right-to-left page. */}
								{"Choose…\u200E"}
							</option>
							{WHERE_MET_OPTIONS.map((option) => (
								<option key={option} value={whereMetLabel(option)} style={solid}>
									{whereMetLabel(option)}
								</option>
							))}
						</select>
						<label
							htmlFor={id}
							className={`pointer-events-none absolute start-4 ${FLOATED_LABEL} ${narrowLabelClasses}`}
							style={{ color: palette.mutedFg }}
						>
							<span dir="ltr">Where did we meet?</span>
						</label>
						<svg
							className="pointer-events-none absolute end-4 top-1/2 h-4 w-4 -translate-y-1/2 @max-[11rem]/field:end-2 @max-[11rem]/field:top-auto @max-[11rem]/field:bottom-3 @max-[11rem]/field:translate-none"
							style={{ color: palette.mutedFg }}
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
							strokeWidth={2}
							aria-hidden="true"
						>
							<path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
						</svg>
					</div>
				</div>
				{selectError && <FieldError id={`${id}-error`}>{selectError}</FieldError>}
			</div>
			{other && (
				<FloatingField
					id={`${id}-other`}
					label="Where we met"
					required
					readOnly={form.pending}
					value={values.whereMet}
					onChange={(value) => update("whereMet", value)}
					error={otherError && !values.whereMet.trim() ? "Enter where we met." : otherError}
				/>
			)}
		</div>
	);
}

/** Lifts the dialog above the on-screen keyboard. Its own component: the preview must not. */
function KeyboardInset() {
	useKeyboardInset();
	return null;
}

const thankYou = (form: ContactFormState) =>
	ownerWords(form.props.config.successMessage, "Thanks. Your message was sent.");

/** The owner's thank-you text. Focus moves to it, which also reads it out, unless the visitor has gone on. */
function Sent({ form }: { form: ContactFormState }) {
	const ref = useRef<HTMLParagraphElement>(null);
	const takeFocus = useEffectEvent(() => {
		if (!form.movedOn) ref.current?.focus();
	});
	useEffect(() => takeFocus(), []);
	return (
		<div className="py-6 text-center">
			<div
				className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full"
				style={{ backgroundColor: palette.sentFill }}
			>
				<svg
					className="h-7 w-7"
					style={{ color: palette.sentInk }}
					fill="none"
					viewBox="0 0 24 24"
					stroke="currentColor"
					strokeWidth={2.5}
					aria-hidden="true"
				>
					<path
						strokeLinecap="round"
						strokeLinejoin="round"
						d="M5 13l4 4L19 7"
						style={{
							strokeDasharray: 24,
							strokeDashoffset: 0,
							animation: "checkmark-draw 0.4s ease-out",
						}}
					/>
				</svg>
			</div>
			<p
				ref={ref}
				tabIndex={-1}
				className="rounded-md text-lg font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid"
				style={{ outlineColor: palette.fieldFocus }}
			>
				{/* The box around an inline form can be English: the owner's words are not. */}
				<span lang={pageLocale().lang} {...thankYou(form)} />
			</p>
			<button
				type="button"
				lang="en"
				onClick={form.again}
				className="mt-3 min-h-11 rounded-md px-3 text-small underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2"
				style={{ color: palette.primaryInk, outlineColor: palette.fieldFocus }}
			>
				Send another message
			</button>
		</div>
	);
}

/** The spam check, or the space it will take. Never in a preview. */
function SpamCheck({ form }: { form: ContactFormState }) {
	const { captchaProvider, captchaSiteKey, isPreview } = form.props;
	const { required, active, key, setToken } = form.captcha;
	const service = resolveCaptchaProvider(captchaProvider, captchaSiteKey);
	if (!required || isPreview) return null;
	// Provider on but no site key: the server would reject every submit.
	if (!service || !captchaSiteKey)
		return (
			// Send describes itself with this line and moves focus here.
			<p
				id={form.ids.captcha}
				tabIndex={-1}
				className="rounded-md text-center text-sm focus:outline-2 focus:outline-offset-2 focus:outline-solid"
				style={{ color: palette.errorInk, outlineColor: palette.fieldFocus }}
			>
				<span dir="ltr">{FORM_UNAVAILABLE}</span>
			</p>
		);
	if (!active) return <div style={{ height: CAPTCHA_HEIGHTS[service] }} />;
	return (
		<CaptchaWidget
			key={key}
			id={form.ids.captcha}
			provider={service}
			siteKey={captchaSiteKey}
			onToken={setToken}
			error={form.errors.captcha}
		/>
	);
}

/** Focus is on something outside the form. Safari focuses a box around a pressed button or link, not the button or
 *  link: with focus there, the visitor is still here while Send is in view. */
function hasMovedOn(form: Element | null | undefined) {
	const at = document.activeElement;
	if (!form || !at || form.contains(at)) return false;
	if (!at.contains(form)) return true;
	const send = form.querySelector("[type=submit]")?.getBoundingClientRect();
	return !!send && (send.bottom < 0 || send.top > window.innerHeight);
}

/** A failed send is said under the button, often below the window's edge. Not for someone who has gone on elsewhere. */
const bringIntoView = (line: HTMLSpanElement | null) => {
	if (!line || hasMovedOn(line.closest("form"))) return;
	line.scrollIntoView({ block: "nearest" });
};

export function ContactFormFields({ form }: { form: ContactFormState }) {
	// The answer goes with the widget: a dialog opened again asks for a new one.
	const leave = useEffectEvent(form.leave);
	useEffect(() => () => leave(), []);

	return (
		<>
			{form.sent ? <Sent form={form} /> : <Fields form={form} />}
			{/* The form's one status line; a failed send has its own. It outlives the fields: a thank-you
			    that leaves focus alone is read out from here. */}
			<p role="status" lang="en" className="sr-only">
				{form.sent && form.movedOn ? (
					<span lang={pageLocale().lang} {...thankYou(form)} />
				) : (
					<span key={form.attempt}>{form.status}</span>
				)}
			</p>
		</>
	);
}

function Fields({ form }: { form: ContactFormState }) {
	const { ids, values, update, errors, pending, props } = form;
	const { isPreview, privacyNotice } = props;

	return (
		<form
			// Every word in it is LinkDen's. Its sides follow the page.
			lang="en"
			onSubmit={(e) => {
				e.preventDefault();
				form.submit();
			}}
			// Safari does not focus a clicked button, so the pointer counts too.
			onFocusCapture={form.captcha.activate}
			onPointerDownCapture={form.captcha.activate}
			className={formClasses}
			noValidate
		>
			{isPreview ? <PreviewCaption /> : <KeyboardInset />}

			{/* Honeypot: clipped (not display:none, which some bots skip), out of the
			    tab order and hidden from assistive tech. Not moved off the side: that
			    makes a right-to-left page scroll sideways. */}
			<div aria-hidden="true" className="sr-only pointer-events-none">
				<label>
					Website
					<input
						type="text"
						name="website"
						tabIndex={-1}
						autoComplete="off"
						value={form.honeypot}
						onChange={(e) => form.setHoneypot(e.target.value)}
					/>
				</label>
			</div>

			<div className={nameGridClasses(props)}>
				<FloatingField
					id={ids.firstName}
					label="First name"
					required
					autoComplete="given-name"
					value={values.firstName}
					readOnly={pending}
					onChange={(value) => update("firstName", value)}
					error={errors.firstName}
				/>
				<FloatingField
					id={ids.lastName}
					label="Last name"
					required
					autoComplete="family-name"
					value={values.lastName}
					readOnly={pending}
					onChange={(value) => update("lastName", value)}
					error={errors.lastName}
				/>
			</div>

			<FloatingField
				id={ids.email}
				label="Email"
				type="email"
				required
				autoComplete="email"
				value={values.email}
				readOnly={pending}
				onChange={(value) => update("email", value)}
				error={errors.email}
			/>

			{form.askWhereMet && <WhereMetSelect form={form} />}

			<FloatingField
				id={ids.message}
				label="Message (optional)"
				multiline
				counterMax={CONTACT_LIMITS.message}
				value={values.message}
				readOnly={pending}
				onChange={(value) => update("message", value)}
				error={errors.message}
			/>

			<AgreementRow
				box={
					<input
						id={ids.consent}
						type="checkbox"
						required
						aria-disabled={pending || undefined}
						checked={values.consent}
						onChange={(e) => update("consent", e.target.checked)}
						className="mt-1 h-4 w-4 shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-2"
						style={{
							accentColor: palette.primary,
							outlineColor: palette.fieldFocus,
							// Not the outline: that is the focus ring.
							boxShadow: errors.consent ? `0 0 0 1px ${palette.errorInk}` : undefined,
						}}
						{...problem(ids.consent, errors.consent)}
					/>
				}
				error={
					errors.consent && (
						<FieldError id={`${ids.consent}-error`} inset="ms-6">
							{errors.consent}
						</FieldError>
					)
				}
				policy={
					privacyNotice && (
						<PrivacyNoticeLink
							notice={privacyNotice}
							isPreview={isPreview}
							className={policyLinkClasses}
							style={{ color: palette.primaryInk, outlineColor: palette.fieldFocus }}
						>
							Privacy Policy
						</PrivacyNoticeLink>
					)
				}
			/>

			<SpamCheck form={form} />

			<div>
				<button
					type="submit"
					aria-disabled={pending || form.unavailable || undefined}
					aria-busy={pending || undefined}
					aria-describedby={form.unavailable ? ids.captcha : undefined}
					className={`${sendButtonClasses} underline-offset-4 not-aria-disabled:hover:underline ${form.unavailable ? "cursor-not-allowed" : "aria-disabled:cursor-wait"} focus-visible:outline-2 focus-visible:outline-offset-2`}
					style={{
						border: `1px solid ${palette.primaryEdge}`,
						backgroundColor: palette.primary,
						color: palette.onPrimary,
						outlineColor: palette.fieldFocus,
					}}
				>
					{pending ? (
						<span className="inline-flex items-center gap-2">
							<svg
								className="h-4 w-4 animate-spin"
								viewBox="0 0 24 24"
								fill="none"
								aria-hidden="true"
							>
								<circle
									className="opacity-25"
									cx="12"
									cy="12"
									r="10"
									stroke="currentColor"
									strokeWidth="4"
								/>
								<path
									className="opacity-75"
									fill="currentColor"
									d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
								/>
							</svg>
							<span dir="ltr">Sending…</span>
						</span>
					) : (
						SEND_LABEL
					)}
				</button>
				{/* On the page before it is filled, so it is read out. Empty, it takes no room.
				    transition-none: with reduced motion its margin would still grow after bringIntoView. */}
				{!isPreview && (
					<p
						role="alert"
						className="mt-3 text-center text-sm transition-none empty:mt-0"
						style={{ color: palette.errorInk }}
					>
						{form.sendError && !pending && (
							<span key={form.attempt} ref={bringIntoView} className="scroll-mb-3" dir="ltr">
								{form.sendError}
							</span>
						)}
					</p>
				)}
			</div>
		</form>
	);
}

/** The form on the page. */
export default function ContactForm(props: ContactFormProps) {
	return <ContactFormFields form={useContactForm(props)} />;
}
