"use client";

import type { PassTemplatePreset } from "@linkden/validators/wallet";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";

const PRESETS: ReadonlyArray<{ id: PassTemplatePreset; name: string; description: string }> = [
	{
		id: "contact-card",
		name: "Business card",
		description: "Your name and email, with more on the back.",
	},
	{
		id: "member-card",
		name: "Member card",
		description: "A member's name, number and start date.",
	},
	{
		id: "access-pass",
		name: "Access pass",
		description: "The holder, the valid dates and a zone.",
	},
	{
		id: "custom",
		name: "Custom",
		description: "No fields.",
	},
];

/** The account details a pass takes while the main field or the second row has no field. */
export interface AccountDetails {
	name: boolean;
	email: boolean;
}

/** Custom starts empty, so it says what the pass shows until then. */
function customNote({ name, email }: AccountDetails): string {
	const shown = [name && "account name", email && "sign-in email"].filter(Boolean).join(" and ");
	return shown
		? `No fields. Until you add some, the pass shows your ${shown}.`
		: "No fields. Add your own below.";
}

export function TemplatePresetPicker({
	value,
	onChange,
	account,
}: {
	value: PassTemplatePreset;
	onChange: (preset: PassTemplatePreset) => void;
	account: AccountDetails;
}) {
	return (
		<div className="space-y-3">
			<ChoiceGroup
				aria-label="Template"
				className="gap-x-4 @max-[24rem]/choices:grid-cols-1"
				value={value}
				onValueChange={onChange}
			>
				{PRESETS.map(({ id, name, description }) => (
					<ChoiceTile
						key={id}
						value={id}
						title={name}
						description={id === "custom" ? customNote(account) : description}
					/>
				))}
			</ChoiceGroup>
			<p className="text-helper text-muted-foreground">
				Choosing a template replaces the fields below. Undo brings back the fields you had, until
				you edit one or save. To start the selected template again, choose another one, then choose
				it again.
			</p>
		</div>
	);
}
