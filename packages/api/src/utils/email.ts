// The transport rule lives in @linkden/email so the auth emails (packages/auth)
// apply exactly the same one.
export {
	EMAIL_KEY_SETTINGS,
	EMAIL_TRANSPORT_SETTING_KEYS,
	type EmailServiceId,
	type EmailTransport,
	emailServiceOf,
	resolveEmailTransport,
	splitSender,
} from "@linkden/email/transport";
