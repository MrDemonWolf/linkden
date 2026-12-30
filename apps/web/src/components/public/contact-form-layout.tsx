import type { ContactAction } from "@/lib/public-contact";
import { palette } from "./page-colors";
import type { PrivacyNotice } from "./privacy-notice";

// The rows of the contact form. The form and the empty boxes that stand in for
// it while it loads are built from the same pieces, so nothing below them moves
// when one becomes the other.

export interface ContactFormProps {
	blockId: string;
	blockTitle: string | null;
	config: Record<string, unknown>;
	/** Where it sends; null when nothing takes messages. */
	action: ContactAction | null;
	isPreview?: boolean;
	/** Where the privacy policy lives, linked under the agreement. */
	privacyNotice?: PrivacyNotice | null;
	/** `captcha_provider` setting ("none" | "turnstile" | "recaptcha" | "hcaptcha"). */
	captchaProvider?: string;
	/** Public site key for the provider widget (never the secret). */
	captchaSiteKey?: string | null;
}

/** The height each service draws its check at. */
export const CAPTCHA_HEIGHTS = { turnstile: 65, recaptcha: 78, hcaptcha: 78 } as const;

export const SEND_LABEL = "Send message";

// 16px text on touch screens: iOS Safari zooms the page into smaller inputs.
export const controlClasses =
	"w-full rounded-md border px-4 pb-2 text-base md:pointer-fine:text-sm";

// Scrolled text is clipped at the padding edge, so the message field's label
// strip is a transparent top border, not padding: text can never slide under the
// label, and the field's translucent tint still fills the strip on any preset.
// It is the outline's 1px and the label's 1.5rem, so it grows with the text.
export const messageClasses =
	"block border-transparent border-t-[calc(1.5rem+1px)] forced-colors:border-[Field] @max-[11rem]/field:border-t @max-[11rem]/field:border-(--ld-edge) @max-[11rem]/field:pt-2 @max-[11rem]/field:forced-colors:border-[FieldText]";

/**
 * Around one control. Its text size is the floated label's: inside a container
 * `text-micro` would measure the field, not the page.
 */
export const fieldBoxClasses = "@container/field text-micro";
/** A field too narrow for a floating label (a phone with large text) has it above the box. */
export const fieldRowClasses =
	"relative @max-[11rem]/field:flex @max-[11rem]/field:flex-col-reverse @max-[11rem]/field:gap-1";
export const narrowLabelClasses =
	"@max-[11rem]/field:static! @max-[11rem]/field:translate-none! @max-[11rem]/field:text-sm! @max-[11rem]/field:leading-5! @max-[11rem]/field:pointer-events-auto";

/** The size of the page's other full-width buttons (actionButtonProps). */
export const sendButtonClasses =
	"min-h-13 w-full rounded-md px-6 py-3 text-body font-medium forced-colors:border";

export const formClasses = "space-y-3";

/** First and last name, side by side. The dialog stands outside the page's own container. */
export const nameGridClasses = ({ config, isPreview }: ContactFormProps) =>
	`grid gap-3 ${isPreview || config.displayMode === "inline" ? "@min-[640px]:grid-cols-2" : "sm:grid-cols-2"}`;

export const policyLinkClasses =
	"ms-6 inline-flex min-h-6 items-center rounded-sm text-small leading-relaxed underline underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 pointer-coarse:min-h-11";

/**
 * The agreement, word for word, with its checkbox. The policy link stands after
 * the label: inside it, it would be read out as part of the checkbox's name.
 */
export function AgreementRow({
	box,
	error,
	policy,
}: {
	box: React.ReactNode;
	error?: React.ReactNode;
	policy?: React.ReactNode;
}) {
	return (
		<div className="flex flex-col items-start">
			{/* biome-ignore lint/a11y/noLabelWithoutControl: `box` is the checkbox */}
			<label className="flex min-h-6 cursor-pointer items-start gap-2 pointer-coarse:min-h-11">
				{box}
				<span className="text-small leading-relaxed" style={{ color: palette.mutedFg }}>
					<span dir="ltr">
						I agree to the processing of my personal data to respond to my inquiry.
					</span>
				</span>
			</label>
			{/* Full width: the error measures its own box, which would shrink to nothing here. */}
			{error && <div className="self-stretch">{error}</div>}
			{policy}
		</div>
	);
}

/** Over the form in the editor. */
export function PreviewCaption() {
	return (
		<p
			className="mb-3 text-center text-micro uppercase tracking-widest"
			style={{ color: palette.mutedFg }}
		>
			Preview
		</p>
	);
}
