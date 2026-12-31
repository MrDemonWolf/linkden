"use client";

import { SECRET_MASK, SETTING_REGISTRY } from "@linkden/validators/settings-registry";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FormField, SettingList } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { isValidEmail } from "@/lib/contact-form";
import { SecretInput, secretHint } from "./secret-input";

const API_KEY_MAX = SETTING_REGISTRY.email_api_key?.maxLength ?? 512;

/** Field → message for invalid email settings. Blank values are "cleared". */
export function emailErrors(v: { emailApiKey: string; emailFrom: string }): Record<string, string> {
	const errors: Record<string, string> = {};
	if (v.emailApiKey.length > API_KEY_MAX) {
		errors.emailApiKey = `Shorten this to ${API_KEY_MAX} characters or fewer.`;
	} else if (v.emailApiKey && v.emailApiKey !== SECRET_MASK && !/^re_\S+$/.test(v.emailApiKey)) {
		errors.emailApiKey = "Paste the whole key from Resend. It starts with re_.";
	}
	const from = v.emailFrom.trim();
	if (!from) {
		// A key alone would save, and then send from an address no service accepts.
		if (v.emailApiKey) {
			errors.emailFrom = "Enter a from address. Email can't be sent without one.";
		}
	} else if (!isValidEmail((from.match(/<([^>]*)>$/)?.[1] ?? from).trim())) {
		errors.emailFrom = "Enter an email address, like hi@example.com";
	}
	return errors;
}

interface EmailFields {
	emailProvider: string;
	emailApiKey: string;
	emailFrom: string;
}

const isResend = (service: string) => service === "" || service === "resend";

/** Saved settings LinkDen can send with. The rule of `resolveEmailTransport` in packages/email. */
export const isEmailSetUp = (v: EmailFields) =>
	isResend(v.emailProvider) && !!v.emailApiKey && !!v.emailFrom;

/** What a test message needs. These pages don't know whether a form is on the page. */
export const TEST_NEEDS =
	"This needs Accept messages on in the Inbox and a contact form on your page.";

interface EmailSectionProps {
	state: EmailFields;
	/** The values on the server. The status line is about these, not about what is typed. */
	saved: EmailFields & { contactDelivery: string };
	onChange: (patch: Partial<EmailFields>) => void;
	/** The errors to show now. */
	errors: Record<string, string>;
	touch: (name: string, label: string) => void;
}

export function EmailSection({ state, saved, onChange, errors, touch }: EmailSectionProps) {
	/** Resend is picked here, and not saved yet. */
	const isSwitching = isResend(state.emailProvider);
	return (
		<div className="space-y-4">
			{isResend(saved.emailProvider) ? (
				<p className="text-ui">
					{isEmailSetUp(saved)
						? `Your key and from address are saved. LinkDen hasn't tested them. To check them, ${
								saved.contactDelivery === "database"
									? "choose Inbox and email below, save, then send"
									: "send"
							} a message from your page. ${TEST_NEEDS}`
						: "Email isn't set up. LinkDen can't send password resets, sign-in links or message alerts."}
				</p>
			) : (
				<Alert variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertDescription className="space-y-2">
						<p id="email-service-warning">
							LinkDen can't send with the email service saved here.{" "}
							{isSwitching ? "Save your changes to switch to Resend." : "Switch to Resend."}
						</p>
						{/* It stays after the press, so the focus does too. */}
						<Button
							variant="outline"
							size="sm"
							disabled={isSwitching}
							focusableWhenDisabled={isSwitching}
							aria-describedby="email-service-warning"
							onClick={() => onChange({ emailProvider: "resend" })}
						>
							Use Resend
						</Button>
					</AlertDescription>
				</Alert>
			)}
			{!isEmailSetUp(saved) && (
				<p className="text-helper text-muted-foreground">
					To connect it, verify your domain in{" "}
					<a
						href="https://resend.com/domains"
						target="_blank"
						rel="noopener"
						className="rounded-sm py-1.25 text-accent-foreground underline underline-offset-4 focus-ring hover:decoration-2 pointer-coarse:px-px pointer-coarse:py-3.75"
					>
						Resend<span className="sr-only"> (opens in new tab)</span>
					</a>
					, make an API key there, then paste the key here.
				</p>
			)}
			<SettingList>
				<FormField
					id="emailApiKey"
					label="Resend API key"
					layout="row"
					hint={secretHint(
						state.emailApiKey,
						saved.emailApiKey && !state.emailApiKey
							? "Saving now removes the key. Password resets, sign-in links and message alerts then stop."
							: "It has re_ at the start.",
					)}
					error={errors.emailApiKey}
					onBlur={() => touch("emailApiKey", "Resend API key")}
				>
					{(control) => (
						<SecretInput
							{...control}
							name="emailApiKey"
							type="password"
							value={state.emailApiKey}
							onValueChange={(emailApiKey) => onChange({ emailApiKey })}
						/>
					)}
				</FormField>
				<FormField
					id="emailFrom"
					label="From address"
					layout="row"
					hint="Use a domain you verified in Resend. To add a name: Rowan <hi@example.com>"
					error={errors.emailFrom}
					onBlur={() => touch("emailFrom", "From address")}
				>
					{(control) => (
						<Input
							{...control}
							name="emailFrom"
							inputMode="email"
							autoComplete="off"
							autoCapitalize="none"
							spellCheck={false}
							placeholder="hi@example.com"
							value={state.emailFrom}
							onChange={(event) => onChange({ emailFrom: event.target.value })}
						/>
					)}
				</FormField>
			</SettingList>
		</div>
	);
}
