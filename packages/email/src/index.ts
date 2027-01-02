export type { RenderedEmail } from "./render";
export { renderActionEmail, renderContactEmail } from "./render";
export type { EmailService } from "./service";

export { createEmailService, EmailSendError, singleLine } from "./service";
export type { ActionEmailProps } from "./templates/action-email";
export { ActionEmail } from "./templates/action-email";
export type { ContactNotificationProps } from "./templates/contact-notification";
export { ContactNotification } from "./templates/contact-notification";
export type { EmailServiceId, EmailTransport } from "./transport";
export {
	EMAIL_KEY_SETTINGS,
	EMAIL_TRANSPORT_SETTING_KEYS,
	emailServiceOf,
	resolveEmailTransport,
	splitSender,
} from "./transport";
