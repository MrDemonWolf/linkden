"use client";

import type { EmailServiceId } from "@linkden/api/utils/email";
import { SECRET_MASK } from "@linkden/validators/settings-registry";
import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import {
	type EmailState,
	hasUnknownKey,
	isEmailSetUp,
	KEY_FIELDS,
	readAccountId,
	serviceOf,
} from "@/app/admin/settings/email/email-form";
import { EMAIL_SERVICE_IDS, EMAIL_SERVICES } from "@/app/admin/settings/email/email-services";
import { GUIDE_LINK } from "@/components/admin/wallet/guide";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { FormField, SettingList } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { SecretInput, secretHint } from "./secret-input";

/** What a test message needs. These pages don't know whether a form is on the page. */
export const TEST_NEEDS =
	"This works only while Accept messages is on in the Inbox and your page has a contact form.";

const EMAIL_GUIDE = "https://mrdemonwolf.github.io/linkden/docs/guide/contact-form";

const serviceName = (service: EmailServiceId | null) =>
	service ? EMAIL_SERVICES[service].name : "another service";

function NewTabLink({ href, children }: { href: string; children: string }) {
	return (
		<a href={href} target="_blank" rel="noopener" className={GUIDE_LINK}>
			{children}
			<span className="sr-only"> (opens in new tab)</span>
		</a>
	);
}

function Steps({ service }: { service: EmailServiceId }) {
	const { name, steps, approval } = EMAIL_SERVICES[service];
	const guide = `${EMAIL_GUIDE}#set-up-${service}`;
	return (
		<div className="space-y-3">
			<p id="email-steps" className="text-ui font-medium">
				Connect {name}
			</p>
			{service === "cloudflare" && (
				<Alert variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertDescription>
						<p>
							If you already send email from this domain, read{" "}
							<NewTabLink href={guide}>the LinkDen guide</NewTabLink> first. Cloudflare can add a
							rule that makes other mail from it bounce.
						</p>
					</AlertDescription>
				</Alert>
			)}
			<ol aria-labelledby="email-steps" className="list-decimal space-y-3 ps-6 text-ui">
				{steps.map(({ before, link, href, after }) => (
					<li key={href}>
						{before}
						<NewTabLink href={href}>{link}</NewTabLink>
						{after}
					</li>
				))}
			</ol>
			{approval && <p className="text-ui">{approval}</p>}
			{service !== "cloudflare" && (
				<p className="text-helper text-muted-foreground">
					<NewTabLink href={guide}>{`How to set up ${name}`}</NewTabLink>
				</p>
			)}
		</div>
	);
}

interface EmailSectionProps {
	state: EmailState;
	/** The values on the server. The status line is about these, not about what is typed. */
	saved: EmailState;
	onChange: (patch: Partial<EmailState>) => void;
	onChoose: (service: EmailServiceId) => void;
	/** Locks the service tiles. */
	isSaving: boolean;
	/** The errors to show now. */
	errors: Record<string, string>;
	touch: (name: string, label: string) => void;
	/** The service the privacy policy may still name, once another one was chosen. */
	policyService: string | null;
	/** The test button, shown once the saved service is complete. */
	test: React.ReactNode;
}

export function EmailSection({
	state,
	saved,
	onChange,
	onChoose,
	isSaving,
	errors,
	touch,
	policyService,
	test,
}: EmailSectionProps) {
	const service = serviceOf(state);
	const savedService = serviceOf(saved);
	const isSwitch = service !== savedService;
	const isReady = isEmailSetUp(saved);
	return (
		<div className="space-y-4">
			{savedService ? (
				<p className="text-ui">
					{!isReady
						? "Email isn't set up. LinkDen can't send password resets, sign-in links or message alerts."
						: isSwitch
							? `Email still goes through ${serviceName(savedService)} until you save.`
							: `Your ${savedService === "cloudflare" ? "token, account ID" : "key"} and from address are saved. Send a test email to check them.`}
				</p>
			) : (
				<Alert variant="warning">
					<TriangleAlert aria-hidden="true" />
					<AlertDescription>
						<p>
							LinkDen can't send with the email service saved here.{" "}
							{service
								? `Save your changes to switch to ${serviceName(service)}.`
								: "Choose one below."}
						</p>
					</AlertDescription>
				</Alert>
			)}
			{isReady && test}
			<SettingList>
				<FormField
					id="emailProvider"
					label="Email service"
					layout="row"
					group
					hint="Each service keeps its own key here. The from address is shared, so check it when you switch."
				>
					{(control) => (
						<ChoiceGroup
							{...control}
							columns={3}
							// One column until three fit: a tile here holds two sentences.
							className="@max-lg/choices:grid-cols-1"
							value={service}
							onValueChange={onChoose}
							// The fields of the running save must stay on screen to take their saved values.
							disabled={isSaving}
						>
							{EMAIL_SERVICE_IDS.map((id) => (
								<ChoiceTile
									key={id}
									value={id}
									title={EMAIL_SERVICES[id].name}
									description={EMAIL_SERVICES[id].description}
								/>
							))}
						</ChoiceGroup>
					)}
				</FormField>
				{service && (isSwitch || !isReady || policyService || EMAIL_SERVICES[service].limit) && (
					<div className="space-y-4">
						{(isSwitch || !isReady) && <Steps service={service} />}
						{EMAIL_SERVICES[service].limit && (
							<p className="text-ui">{EMAIL_SERVICES[service].limit}</p>
						)}
						{policyService && (
							<p className="text-ui">
								Your privacy policy may still name {policyService}. Update it in{" "}
								<Link href="/admin/design/branding#privacy-policy-and-terms" className={GUIDE_LINK}>
									Design, Branding
								</Link>
								.
							</p>
						)}
					</div>
				)}
				{service && (
					<KeyField
						key={service}
						service={service}
						state={state}
						saved={saved}
						onChange={onChange}
						errors={errors}
						touch={touch}
					/>
				)}
				{service === "cloudflare" && (
					<FormField
						id="cloudflareAccountId"
						label="Cloudflare account ID"
						layout="row"
						hint="Open dash.cloudflare.com. Your account ID is the 32 letters and numbers after dash.cloudflare.com/ in the address bar. You can paste the whole address."
						error={errors.cloudflareAccountId}
						onBlur={() => touch("cloudflareAccountId", "Cloudflare account ID")}
					>
						{(control) => (
							<Input
								{...control}
								name="cloudflareAccountId"
								// Tight, so all 32 characters show at once on a phone 390px wide.
								className="font-mono tracking-tight"
								autoComplete="off"
								autoCapitalize="none"
								spellCheck={false}
								value={state.cloudflareAccountId}
								onChange={(event) =>
									onChange({ cloudflareAccountId: readAccountId(event.target.value) })
								}
							/>
						)}
					</FormField>
				)}
				<FormField
					id="emailFrom"
					label="From address"
					layout="row"
					hint={
						<>
							{service && `${EMAIL_SERVICES[service].fromHint} `}
							{"To add a name: Rowan <hi@example.com>"}
							{service && isSwitch && state.emailFrom && state.emailFrom === saved.emailFrom && (
								<span className="mt-2 block text-foreground">
									This address was set up for {serviceName(savedService)}. Check that{" "}
									{serviceName(service)} can send from it too.
								</span>
							)}
						</>
					}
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

type KeyFieldProps = Pick<
	EmailSectionProps,
	"state" | "saved" | "onChange" | "errors" | "touch"
> & {
	service: EmailServiceId;
};

/** The key of the chosen service, and what happens to one that is saved. */
function KeyField({ service, state, saved, onChange, errors, touch }: KeyFieldProps) {
	const { keyLabel, keyHint } = EMAIL_SERVICES[service];
	const name = KEY_FIELDS[service];
	const value = state[name];
	const isSaved = service === serviceOf(saved);
	const word = service === "cloudflare" ? "token" : "key";
	let hint = secretHint(value, keyHint);
	if (value === SECRET_MASK && service === "cloudflare") {
		hint = "Saved. Paste a new token to replace it.";
	} else if (value === SECRET_MASK && service === "resend" && !isSaved) {
		hint = "This key was saved earlier. Check that it is from Resend, or paste a new one.";
	} else if (!value && service === "resend" && hasUnknownKey(saved)) {
		hint = `The key saved earlier may be from another service, so LinkDen won't use it. Paste a key from Resend. ${keyHint}`;
	} else if (!value && saved[name] && isSaved) {
		hint = `Saving now removes the ${word}. Password resets, sign-in links and message alerts then stop.`;
	}
	return (
		<FormField
			id={name}
			label={keyLabel}
			layout="row"
			hint={hint}
			error={errors[name]}
			onBlur={() => touch(name, keyLabel)}
		>
			{(control) => (
				<SecretInput
					{...control}
					name={name}
					type="password"
					value={value}
					onValueChange={(next) => onChange({ [name]: next })}
				/>
			)}
		</FormField>
	);
}
