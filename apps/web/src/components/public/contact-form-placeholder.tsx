import {
	FORM_UNAVAILABLE,
	isCaptchaRequired,
	resolveCaptchaProvider,
	shouldAskWhereMet,
} from "@/lib/contact-form";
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
	PreviewCaption,
	policyLinkClasses,
	SEND_LABEL,
	sendButtonClasses,
} from "./contact-form-layout";
import { palette } from "./page-colors";

const LINE = "\u00A0";

/** The outer div and the label's line stand where the form has them. */
function Box({ label, children }: { label: string; children?: React.ReactNode }) {
	return (
		<div>
			<div className={fieldBoxClasses}>
				<div className={fieldRowClasses}>
					{children ?? (
						<div
							className={`${controlClasses} pt-5 @max-[11rem]/field:pt-2`}
							style={{ borderColor: palette.fieldEdge, backgroundColor: palette.fieldFill }}
						>
							{LINE}
						</div>
					)}
					<div className="invisible hidden text-sm font-medium leading-5 @max-[11rem]/field:block">
						{label}
					</div>
				</div>
			</div>
		</div>
	);
}

/**
 * Empty boxes in the shape of the contact form, until the form has loaded. No
 * field shows before it works, so nobody can type into a form that then loses
 * the text, or press a Send button that reloads the page.
 */
export function ContactFormPlaceholder(props: ContactFormProps) {
	const { config, isPreview, privacyNotice, captchaProvider, captchaSiteKey } = props;
	const service = resolveCaptchaProvider(captchaProvider, captchaSiteKey);
	return (
		<div aria-hidden="true" data-ld-needs-js="" data-ld-print="hide" className={formClasses}>
			{isPreview && <PreviewCaption />}
			<div className={nameGridClasses(props)}>
				<Box label="First name" />
				<Box label="Last name" />
			</div>
			<Box label="Email" />
			{shouldAskWhereMet(config) && <Box label="Where did we meet?" />}
			<Box label="Message (optional)">
				<div
					className={`${controlClasses} ${messageClasses}`}
					style={
						{
							backgroundColor: palette.fieldFill,
							"--ld-edge": palette.fieldEdge,
						} as React.CSSProperties
					}
				>
					{LINE}
					<br />
					{LINE}
					<br />
					{LINE}
				</div>
				<div
					className="absolute inset-0 rounded-md border @max-[11rem]/field:hidden"
					style={{ borderColor: palette.fieldEdge }}
				/>
			</Box>
			<div className="invisible">
				<AgreementRow
					box={<span className="mt-1 h-4 w-4 shrink-0" />}
					policy={privacyNotice && <span className={policyLinkClasses}>Privacy Policy</span>}
				/>
			</div>
			{isCaptchaRequired(captchaProvider) &&
				!isPreview &&
				(service ? (
					<div style={{ height: CAPTCHA_HEIGHTS[service] }} />
				) : (
					<p className="invisible text-center text-sm">{FORM_UNAVAILABLE}</p>
				))}
			<div
				className={`${sendButtonClasses} text-center opacity-50`}
				style={{
					border: `1px solid ${palette.primaryEdge}`,
					backgroundColor: palette.primary,
				}}
			>
				<span className="invisible">{SEND_LABEL}</span>
			</div>
		</div>
	);
}
