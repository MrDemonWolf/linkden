"use client";

import type { EmailServiceId } from "@linkden/api/utils/email";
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
import {
	chooseService,
	DELIVERY_ITEMS,
	type Drafts,
	type EmailState,
	hiddenFields,
	parse,
	serialize,
	serviceOf,
	validate,
} from "./email-form";
import { EMAIL_SERVICES } from "./email-services";
import { TestEmail } from "./test-email";

export default function EmailSettingsPage() {
	const root = useRef<HTMLFormElement>(null);
	const form = useSettingsForm<EmailState>({
		parse,
		serialize,
		validate,
		heldBack: hiddenFields,
		root,
	});
	const [isRetrying, setIsRetrying] = useState(false);
	// Out of the form, so what was typed for a service that is not chosen is never sent.
	const [drafts, setDrafts] = useState<Drafts>({});
	const [saves, setSaves] = useState(0);
	/** The service before the first change on this visit. It outlives the save. */
	const [firstService, setFirstService] = useState<EmailServiceId | "old" | null>(null);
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

	const saved = form.saved ?? state;
	const service = serviceOf(state);
	const choose = (next: EmailServiceId) => {
		const chosen = chooseService(state, saved, drafts, next);
		setState(chosen.state);
		setDrafts(chosen.drafts);
		setFirstService((first) => first ?? serviceOf(saved) ?? "old");
	};
	const save = async () => {
		// Enter can submit with nothing unsaved, and so can Try again once the old value is typed back.
		// A running save always counts as unsaved. The press that started it clears the drafts.
		const hasEdits = form.isDirty && !form.isSaving;
		const isRetry = form.saveError !== null;
		if (!(await form.save())) return;
		if (hasEdits) setDrafts({});
		if (hasEdits || isRetry) setSaves((count) => count + 1);
	};
	const discard = () => {
		form.discard(() => setDrafts(drafts));
		setDrafts({});
	};
	const isNewService = firstService !== null && service !== null && firstService !== service;

	return (
		<form
			ref={root}
			noValidate
			className="space-y-6"
			onSubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			<SectionCard
				icon={Mail}
				title="Sending email"
				description="LinkDen uses an email service to send password resets, sign-in links and message alerts."
			>
				<EmailSection
					state={state}
					saved={saved}
					onChange={(patch) => setState({ ...state, ...patch })}
					errors={errors}
					touch={touch}
					onChoose={choose}
					isSaving={form.isSaving}
					policyService={
						!isNewService || !saved.hasPolicyText
							? null
							: firstService === "old"
								? "your old email service"
								: EMAIL_SERVICES[firstService].name
					}
					test={<TestEmail key={saves} isDirty={form.isDirty} />}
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
				onSave={save}
				onDiscard={discard}
			/>
		</form>
	);
}
