"use client";

import { Inbox, Mail } from "lucide-react";
import { useRef, useState } from "react";
import { LoadError } from "@/components/admin/load-error";
import { SectionCard } from "@/components/admin/section-header";
import { EmailSection } from "@/components/admin/settings/email-section";
import { LoadingRegion, SettingsSkeleton } from "@/components/admin/skeleton-rows";
import { StickySaveBar } from "@/components/admin/sticky-save-bar";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { FormField } from "@/components/ui/form-field";
import { useSettingsForm } from "@/hooks/use-settings-form";
import { DELIVERY_ITEMS, type EmailState, parse, serialize, validate } from "./email-form";

export default function EmailSettingsPage() {
	const root = useRef<HTMLFormElement>(null);
	const form = useSettingsForm<EmailState>({ parse, serialize, validate, root });
	const [isRetrying, setIsRetrying] = useState(false);
	const retry = async () => {
		setIsRetrying(true);
		await form.refetch();
		setIsRetrying(false);
	};

	const { state, setState, touch, visibleErrors: errors } = form;
	if (!state) {
		return form.isError || isRetrying ? (
			<LoadError
				size="page"
				title="Couldn't load your email settings"
				onRetry={() => void retry()}
				isRetrying={isRetrying}
			/>
		) : (
			<LoadingRegion page label="Loading email settings…">
				<SettingsSkeleton />
			</LoadingRegion>
		);
	}

	return (
		<form
			ref={root}
			noValidate
			className="space-y-6"
			onSubmit={(event) => {
				event.preventDefault();
				void form.save();
			}}
		>
			<SectionCard
				icon={Mail}
				title="Sending email"
				description="LinkDen uses Resend to send password resets, sign-in links and message alerts."
			>
				<EmailSection
					state={state}
					saved={form.saved ?? state}
					onChange={(patch) => setState({ ...state, ...patch })}
					errors={errors}
					touch={touch}
				/>
			</SectionCard>
			<SectionCard
				icon={Inbox}
				title="New messages"
				description="Where messages from your contact form go."
			>
				<FormField
					id="contactDelivery"
					label="Send new messages to"
					layout="row"
					group
					hint="Emails go to the address you sign in with. If one can't be sent, the message is kept in your Inbox."
					error={errors.contactDelivery}
					onBlur={() => touch("contactDelivery", "Send new messages to")}
				>
					{(control) => (
						<ChoiceGroup
							{...control}
							columns={1}
							value={state.contactDelivery}
							onValueChange={(contactDelivery) => setState({ ...state, contactDelivery })}
						>
							{DELIVERY_ITEMS.map((item) => (
								<ChoiceTile
									key={item.value}
									value={item.value}
									title={item.label}
									description={item.description}
								/>
							))}
						</ChoiceGroup>
					)}
				</FormField>
			</SectionCard>
			{/* Lets Enter in a field save, as the button in the bar does. */}
			<button type="submit" hidden tabIndex={-1}>
				Save changes
			</button>
			<StickySaveBar
				isDirty={form.isDirty}
				isSaving={form.isSaving}
				errorCount={form.errorCount}
				saveError={form.saveError}
				changedElsewhere={form.changedElsewhere}
				announce={form.blurError}
				onSave={form.save}
				onDiscard={form.discard}
			/>
		</form>
	);
}
