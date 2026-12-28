import { render } from "@react-email/components";
import { createElement } from "react";
import { ActionEmail, type ActionEmailProps, actionEmailText } from "./templates/action-email";
import {
	ContactNotification,
	type ContactNotificationProps,
	contactNotificationSubject,
	contactNotificationText,
} from "./templates/contact-notification";

/** The same email twice: styled, and for readers who only take plain text. */
export interface RenderedEmail {
	html: string;
	text: string;
}

/** Render one of the sign-in emails. The caller picks the subject. */
export async function renderActionEmail(props: ActionEmailProps): Promise<RenderedEmail> {
	return { html: await render(createElement(ActionEmail, props)), text: actionEmailText(props) };
}

/** Everything the "someone wrote to you" email needs apart from the address to send it to. */
export async function renderContactEmail(
	props: ContactNotificationProps,
): Promise<RenderedEmail & { subject: string }> {
	return {
		subject: contactNotificationSubject(props),
		html: await renderContactNotification(props),
		text: contactNotificationText(props),
	};
}

/** Render the contact-notification email template to an HTML string. */
export function renderContactNotification(props: ContactNotificationProps): Promise<string> {
	return render(createElement(ContactNotification, props));
}
