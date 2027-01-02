/** @jsxImportSource react */
import {
	Body,
	Button,
	Container,
	Head,
	Heading,
	Hr,
	Html,
	Link,
	Preview,
	Section,
	Text,
} from "@react-email/components";
import type * as React from "react";
import { singleLine } from "../service";

/**
 * LinkDen's admin palettes. Email clients do not resolve CSS variables reliably, so
 * these are literal values, defined only here and shared with `action-email.tsx`.
 * The light one is inline; the dark one replaces it in mail apps that support
 * `prefers-color-scheme`. `contact-notification-contrast.test.ts` checks every text
 * and background pair both emails draw, in both palettes.
 */
const LIGHT = {
	page: "#EFF7FF",
	header: "#0A1633",
	onHeader: "#FFFFFF",
	card: "#FFFFFF",
	text: "#0A1633",
	mutedText: "#465C78",
	link: "#0D4D8C",
	action: "#0D4D8C",
	onAction: "#FFFFFF",
	inset: "#E1EDF9",
	border: "#C6D9EC",
} as const;

const DARK: Record<keyof typeof LIGHT, string> = {
	page: "#0D1017",
	// A step lighter than the page: the darkest plane had no edge against it.
	header: "#212631",
	onHeader: "#E9EEF5",
	card: "#161A23",
	text: "#E9EEF5",
	mutedText: "#A7B2C4",
	link: "#90DDFC",
	action: "#3AAEE3",
	onAction: "#0A1633",
	inset: "#212631",
	border: "#323A4A",
};

/** `!important` because these have to beat the inline light values. */
const DARK_CSS = `@media (prefers-color-scheme: dark) {
.ld-page { background-color: ${DARK.page} !important; }
.ld-header { background-color: ${DARK.header} !important; }
.ld-logo { color: ${DARK.onHeader} !important; }
.ld-card { background-color: ${DARK.card} !important; border-color: ${DARK.border} !important; }
.ld-text { color: ${DARK.text} !important; }
.ld-muted { color: ${DARK.mutedText} !important; }
.ld-link { color: ${DARK.link} !important; }
.ld-action { background-color: ${DARK.action} !important; color: ${DARK.onAction} !important; }
.ld-inset { background-color: ${DARK.inset} !important; border-color: ${DARK.border} !important; }
.ld-rule { border-color: ${DARK.border} !important; }
}`;

/**
 * Extras an email can do without. Kept out of DARK_CSS because some mail apps drop a
 * whole style element when they meet a rule they don't know. `.ld-url a` is the link
 * a mail app makes by itself from an address, which would otherwise be its own blue.
 */
const EXTRA_CSS = `.ld-action:focus-visible, .ld-link:focus-visible { outline: 2px solid ${LIGHT.link}; outline-offset: 2px; }
.ld-url a { color: inherit !important; }
@media (prefers-color-scheme: dark) {
.ld-action:focus-visible, .ld-link:focus-visible { outline-color: ${DARK.link}; }
}`;

/** Titles use Montserrat and the rest Roboto where installed; no web font is requested. */
const TITLE_FONT = 'Montserrat, "Segoe UI", "Helvetica Neue", Arial, sans-serif';
const BODY_FONT =
	'Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif';

/** The shell of every LinkDen email: header, one heading, content, small print. */
export function EmailFrame({
	preview,
	heading,
	children,
	footer: smallPrint,
}: {
	/** The line an inbox shows after the subject. */
	preview: string;
	heading: string;
	children: React.ReactNode;
	/** Small print. Leave it out when the content already says everything. */
	footer?: React.ReactNode;
}) {
	return (
		<Html>
			<Head>
				<title>{heading}</title>
				<meta name="color-scheme" content="light dark" />
				<meta name="supported-color-schemes" content="light dark" />
				<style>{DARK_CSS}</style>
				<style>{EXTRA_CSS}</style>
			</Head>
			<Preview>{preview}</Preview>
			<Body className="ld-page" style={body}>
				{/* Body also paints an inner cell that no class can reach; this covers it. */}
				<Section className="ld-page" style={page}>
					<Container style={container}>
						<Section className="ld-header" style={header}>
							<Text className="ld-logo" style={logo}>
								LinkDen
							</Text>
						</Section>

						<Section
							className="ld-card"
							style={smallPrint ? content : { ...content, borderRadius: "0 0 12px 12px" }}
						>
							<Heading as="h1" className="ld-text" style={title}>
								{heading}
							</Heading>
							{children}
						</Section>

						{smallPrint && (
							<Section className="ld-card" style={footer}>
								<Text className="ld-muted" style={footerText}>
									{smallPrint}
								</Text>
							</Section>
						)}
					</Container>
				</Section>
			</Body>
		</Html>
	);
}

export function EmailButton({ href, children }: { href: string; children: React.ReactNode }) {
	return (
		<Button href={href} className="ld-action" style={button}>
			{children}
		</Button>
	);
}

export interface ContactNotificationProps {
	name: string;
	email: string;
	message: string;
	/** The visitor's answer to the contact form's "Where did we meet?" select. */
	whereMet?: string | null;
	/** Title of the block the form was submitted from. */
	blockTitle?: string | null;
	/** Address of the page the form is on, named in the small print. */
	siteUrl?: string | null;
}

/** How much of the message an inbox shows beside the subject. */
const PREVIEW_MESSAGE_LENGTH = 80;
/** React Email cuts a preview here by UTF-16 unit, which can leave half an emoji. */
const PREVIEW_MAX_LENGTH = 150;
/** The longest first name the Reply button shows, so it stays on one line on a phone. */
const REPLY_NAME_MAX_LENGTH = 20;

function previewLine(message: string): string {
	const characters = Array.from(singleLine(message));
	const shown = characters.slice(0, PREVIEW_MESSAGE_LENGTH);
	while (shown.join("").length >= PREVIEW_MAX_LENGTH) shown.pop();
	return `${shown.join("").trimEnd()}${shown.length < characters.length ? "…" : ""}`;
}

export function webAddress(value: string | null | undefined): URL | null {
	try {
		const url = new URL(value ?? "");
		return url.protocol === "https:" || url.protocol === "http:" ? url : null;
	} catch {
		return null;
	}
}

/** The words the subject, the HTML and the plain-text part share. */
function contactContent(props: ContactNotificationProps) {
	const { name, email, whereMet, blockTitle, siteUrl } = props;
	const plainName = singleLine(name);
	const sender = plainName || "Someone";
	const firstName = plainName.split(" ")[0] ?? "";
	const site = webAddress(siteUrl);
	// The form lets people leave only their details.
	const written = props.message.trim();
	return {
		heading: written ? `${sender} sent you a message` : `${sender} shared their contact details`,
		message: written || "No message was included.",
		// The subject already names the sender, so the inbox line starts with the message.
		preview: written ? previewLine(written) : `Reply to ${singleLine(email)}`,
		// "Dr." or "J." is not a name to reply to.
		replyLabel:
			firstName && !firstName.endsWith(".") && Array.from(firstName).length <= REPLY_NAME_MAX_LENGTH
				? `Reply to ${firstName}`
				: "Reply by email",
		site,
		siteLabel: site?.host ?? "your page",
		details: [
			{ label: "Where you met", text: singleLine(whereMet ?? "") },
			{ label: "Form", text: singleLine(blockTitle ?? "") },
		].filter(({ text }) => text),
	};
}

const SENT_FROM = "Sent from the contact form on";
const CHANGE_DELIVERY = "Change where messages go under Settings, Email.";

export function contactNotificationSubject(props: ContactNotificationProps): string {
	return contactContent(props).heading;
}

export function contactNotificationText(props: ContactNotificationProps): string {
	const { heading, message, details, siteLabel } = contactContent(props);
	// There is no button here, so the label says what the address is for.
	const facts = [{ label: "Reply to", text: singleLine(props.email) }, ...details];
	return [
		heading,
		message,
		facts.map(({ label, text }) => `${label}: ${text}`).join("\n"),
		`${SENT_FROM} ${siteLabel}. ${CHANGE_DELIVERY}`,
	].join("\n\n");
}

export function ContactNotification(props: ContactNotificationProps) {
	const { email } = props;
	const { heading, message, preview, replyLabel, details, site, siteLabel } = contactContent(props);
	// Everything but "@" is encoded, so "a@b.co?bcc=x@y.co" cannot add a recipient.
	const mailto = `mailto:${encodeURIComponent(email).replace(/%40/g, "@")}`;

	return (
		<EmailFrame
			preview={preview}
			heading={heading}
			footer={
				<>
					{`${SENT_FROM} `}
					{site ? (
						<Link href={site.href} className="ld-link" style={link}>
							{siteLabel}
						</Link>
					) : (
						siteLabel
					)}
					{`. ${CHANGE_DELIVERY}`}
				</>
			}
		>
			<Section className="ld-inset" style={messageBox}>
				<Text className="ld-text" style={messageText}>
					{message}
				</Text>
			</Section>

			<Hr className="ld-rule" style={divider} />

			<Text className="ld-muted" style={addressLabel}>
				Email
			</Text>
			<Text className="ld-text" style={addressValue}>
				<Link href={mailto} className="ld-link" style={addressLink}>
					{email}
				</Link>
			</Text>

			{details.map((detail) => (
				<Section key={detail.label}>
					<Text className="ld-muted" style={label}>
						{detail.label}
					</Text>
					<Text className="ld-text" style={value}>
						{detail.text}
					</Text>
				</Section>
			))}

			<EmailButton href={mailto}>{replyLabel}</EmailButton>
		</EmailFrame>
	);
}

export default ContactNotification;

/** Long names, addresses and links wrap instead of widening the email on a phone. */
const wrapAnywhere: React.CSSProperties = {
	overflowWrap: "anywhere",
	wordBreak: "break-word",
};

const body: React.CSSProperties = {
	backgroundColor: LIGHT.page,
	margin: "0",
	padding: "0",
};

const page: React.CSSProperties = {
	backgroundColor: LIGHT.page,
	color: LIGHT.text,
	fontFamily: BODY_FONT,
};

const container: React.CSSProperties = {
	maxWidth: "600px",
	margin: "0 auto",
	padding: "20px 0",
};

const header: React.CSSProperties = {
	backgroundColor: LIGHT.header,
	borderRadius: "12px 12px 0 0",
	padding: "20px 24px",
};

const logo: React.CSSProperties = {
	color: LIGHT.onHeader,
	fontFamily: TITLE_FONT,
	fontSize: "20px",
	fontWeight: "700",
	lineHeight: "28px",
	margin: "0",
};

const content: React.CSSProperties = {
	backgroundColor: LIGHT.card,
	padding: "32px 24px",
};

const title: React.CSSProperties = {
	...wrapAnywhere,
	color: LIGHT.text,
	fontFamily: TITLE_FONT,
	fontSize: "24px",
	fontWeight: "700",
	lineHeight: "32px",
	margin: "0 0 16px 0",
};

export const paragraph: React.CSSProperties = {
	...wrapAnywhere,
	color: LIGHT.text,
	fontSize: "16px",
	lineHeight: "24px",
	margin: "0 0 24px 0",
};

const button: React.CSSProperties = {
	...wrapAnywhere,
	backgroundColor: LIGHT.action,
	borderRadius: "8px",
	color: LIGHT.onAction,
	fontSize: "16px",
	fontWeight: "600",
	padding: "13px 24px",
};

const divider: React.CSSProperties = {
	borderTop: `1px solid ${LIGHT.border}`,
	margin: "24px 0",
};

const label: React.CSSProperties = {
	color: LIGHT.mutedText,
	fontSize: "14px",
	fontWeight: "600",
	lineHeight: "20px",
	margin: "0 0 4px 0",
};

const value: React.CSSProperties = {
	...wrapAnywhere,
	color: LIGHT.text,
	fontSize: "16px",
	lineHeight: "24px",
	margin: "0 0 16px 0",
};

/** The address is a link on its own line: 44px tall, with its row's gaps cut to match. */
const addressLabel: React.CSSProperties = { ...label, margin: "0" };
const addressValue: React.CSSProperties = { ...value, margin: "0 0 6px 0" };

const link: React.CSSProperties = {
	color: LIGHT.link,
	textDecoration: "underline",
};

const addressLink: React.CSSProperties = {
	...link,
	display: "inline-block",
	lineHeight: "24px",
	padding: "10px 0",
};

const messageBox: React.CSSProperties = {
	backgroundColor: LIGHT.inset,
	borderRadius: "8px",
	border: `1px solid ${LIGHT.border}`,
	padding: "16px 20px",
};

const messageText: React.CSSProperties = {
	...wrapAnywhere,
	color: LIGHT.text,
	fontSize: "16px",
	lineHeight: "24px",
	margin: "0",
	whiteSpace: "pre-wrap",
};

const footer: React.CSSProperties = {
	backgroundColor: LIGHT.card,
	borderRadius: "0 0 12px 12px",
	borderTop: `1px solid ${LIGHT.border}`,
	padding: "20px 24px",
};

export const footerText: React.CSSProperties = {
	...wrapAnywhere,
	color: LIGHT.mutedText,
	fontSize: "14px",
	lineHeight: "20px",
	margin: "0",
};
