/** @jsxImportSource react */
import { Text } from "@react-email/components";
import { EmailButton, EmailFrame, footerText, paragraph } from "./contact-notification";

export interface ActionEmailProps {
	heading: string;
	body: string;
	actionLabel: string;
	url: string;
	/** What to do if the reader did not ask for this email. */
	note: string;
	/** Puts the note above the button: for a warning the reader needs before they act. */
	noteFirst?: boolean;
}

const FALLBACK = "Button not working? Copy this address into your browser:";

/** An email that asks for one thing: sign-in link, password reset, change of address. */
export function ActionEmail({
	heading,
	body,
	actionLabel,
	url,
	note,
	noteFirst = false,
}: ActionEmailProps) {
	return (
		<EmailFrame preview={body} heading={heading} footer={noteFirst ? undefined : note}>
			<Text className="ld-text" style={paragraph}>
				{body}
			</Text>
			{noteFirst && (
				<Text className="ld-text" style={paragraph}>
					{note}
				</Text>
			)}
			<EmailButton href={url}>{actionLabel}</EmailButton>
			{/* Plain text, not a second link: the button already is one, and this is to copy. */}
			<Text className="ld-muted" style={fallbackText}>
				{FALLBACK}
				<br />
				<span className="ld-url">{url}</span>
			</Text>
		</EmailFrame>
	);
}

export default ActionEmail;

export function actionEmailText(props: ActionEmailProps) {
	const { heading, body, actionLabel, url, note, noteFirst } = props;
	const action = `${actionLabel}:\n${url}`;
	return [heading, body, ...(noteFirst ? [note, action] : [action, note])].join("\n\n");
}

const fallbackText = { ...footerText, margin: "24px 0 0 0" };
