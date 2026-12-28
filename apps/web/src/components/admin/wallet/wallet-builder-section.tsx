"use client";

import { WALLET_DEFAULTS } from "@linkden/validators/wallet";
import { ColorField } from "@/components/admin/color-field";
import { SectionLabel } from "@/components/admin/section-header";
import { FieldGroup } from "@/components/admin/settings/field-group";
import type { PassZone } from "@/components/admin/wallet-pass-preview";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { BackgroundContrast } from "./background-contrast";
import { ColorPalettePanel } from "./color-palette-panel";
import { PassFieldEditor } from "./pass-field-editor";
import { PassImageSlots } from "./pass-image-slots";
import { PassTabs } from "./pass-tabs";
import { TemplatePresetPicker } from "./template-preset-picker";
import type { LoadedDesign } from "./wallet-design";
import { readRows, ZONES } from "./wallet-form";
import { DESCRIPTION_MAX, ORGANIZATION_MAX, tabOf, type WalletTab } from "./wallet-validation";
import { WhenToShowPanel } from "./when-to-show-panel";

/** The pass design in tabs. Every tab stays mounted, so its fields keep their place in the form. */
export function WalletBuilderSection({
	design,
	onZoneFocus,
	emptyNotes,
}: {
	design: LoadedDesign;
	onZoneFocus?: (zone: PassZone | null) => void;
	/** What the pass shows while a group is empty. */
	emptyNotes?: Partial<Record<PassZone, string>>;
}) {
	const { form, change, errors, touch, tab } = design;
	const invalid = new Set(Object.keys(errors).map(tabOf));
	const images = {
		values: form,
		onChange: (slot: string, url: string) => change({ [slot]: url }),
	};

	return (
		<Tabs value={tab} onValueChange={(next) => design.setTab(next as WalletTab)}>
			<PassTabs active={tab} invalid={invalid} />

			<TabsContent value="details" keepMounted className="mt-6 space-y-8">
				<div className="space-y-4">
					<SectionLabel>Template</SectionLabel>
					<TemplatePresetPicker
						value={form.templatePreset}
						onChange={design.chooseTemplate}
						account={{
							name: design.query.data?.wallet_show_name !== "false",
							email: design.query.data?.wallet_show_email !== "false",
						}}
					/>
				</div>

				<div className="space-y-4">
					<SectionLabel>About the pass</SectionLabel>
					<FieldGroup columns={2}>
						<FormField
							id="organizationName"
							label="Organization"
							hint="The name on the pass and in notifications. Leave it empty for no name on the pass. Notifications then say LinkDen."
							error={errors.organizationName}
							counter={{ value: form.organizationName, max: ORGANIZATION_MAX }}
							onBlur={() => touch("organizationName", "Organization")}
						>
							{(control) => (
								<Input
									{...control}
									dir="auto"
									autoComplete="off"
									value={form.organizationName}
									onChange={(event) => change({ organizationName: event.target.value })}
									placeholder={WALLET_DEFAULTS.organizationName}
								/>
							)}
						</FormField>
						<FormField
							id="passDescription"
							label="Description"
							hint="Screen readers read it. It isn't on the pass."
							error={errors.passDescription}
							counter={{ value: form.passDescription, max: DESCRIPTION_MAX }}
							onBlur={() => touch("passDescription", "Description")}
						>
							{(control) => (
								<Input
									{...control}
									dir="auto"
									autoComplete="off"
									value={form.passDescription}
									onChange={(event) => change({ passDescription: event.target.value })}
									placeholder="Contact card"
								/>
							)}
						</FormField>
					</FieldGroup>
					<FormField
						id="showQrCode"
						label="Show QR code on the pass"
						hint="The QR code opens your page."
						layout="switch"
					>
						{(control) => (
							<Switch
								{...control}
								checked={form.showQrCode}
								onCheckedChange={(showQrCode) => change({ showQrCode })}
							/>
						)}
					</FormField>
				</div>

				<div className="space-y-4">
					<SectionLabel>Pass fields</SectionLabel>
					<p className="text-helper text-muted-foreground">
						Drag a field, or use its menu, to change the order. A field with no text is left off the
						pass.
					</p>
					<div className="divide-y divide-border *:py-6 *:first:pt-0 *:last:pb-0">
						{ZONES.map((zone) => (
							<PassFieldEditor
								key={zone}
								zone={zone}
								rows={readRows(form, zone)}
								onChange={(rows) => design.changeRows(zone, rows)}
								errors={errors}
								touch={touch}
								onZoneFocus={onZoneFocus}
								emptyNote={emptyNotes?.[zone]}
							/>
						))}
					</div>
				</div>
			</TabsContent>

			<TabsContent value="images" keepMounted className="mt-6">
				{/* A new key after Discard: a slot that leaves the page stops its upload. */}
				<PassImageSlots
					key={design.discards}
					slots={["logoUrl", "iconUrl", "thumbnailUrl"]}
					{...images}
				/>
			</TabsContent>

			<TabsContent value="when" keepMounted className="mt-6">
				<WhenToShowPanel
					date={form.relevantDate}
					places={form.places}
					onDateChange={(relevantDate) => change({ relevantDate })}
					onPlacesChange={(places) => change({ places })}
					errors={errors}
					touch={touch}
				/>
			</TabsContent>

			<TabsContent value="colors" keepMounted className="mt-6">
				<ColorPalettePanel
					bg={form.backgroundColor}
					fg={form.foregroundColor}
					label={form.labelColor}
					onPick={({ bg, fg, label }) =>
						change({ backgroundColor: bg, foregroundColor: fg, labelColor: label })
					}
					onFgChange={(foregroundColor) => change({ foregroundColor })}
					onLabelChange={(labelColor) => change({ labelColor })}
					errors={errors}
					touch={touch}
				/>
			</TabsContent>

			<TabsContent value="background" keepMounted className="mt-6 space-y-6">
				<div className="space-y-1.5">
					<ColorField
						id="backgroundColor"
						label="Background color"
						hint="Picking a palette under Colors also changes this."
						value={form.backgroundColor}
						onChange={(backgroundColor) => change({ backgroundColor })}
						presetValue={WALLET_DEFAULTS.backgroundColor}
						presetName="pass default"
						error={errors.backgroundColor}
						onBlur={() => touch("backgroundColor", "Background color")}
					/>
					<BackgroundContrast
						bg={form.backgroundColor}
						fg={form.foregroundColor}
						label={form.labelColor}
						onOpen={(field) => {
							design.setTab("colors");
							// The field takes focus once its tab is on screen.
							requestAnimationFrame(() => document.getElementById(field)?.focus());
						}}
					/>
				</div>
				<PassImageSlots key={design.discards} slots={["stripUrl"]} {...images} />
			</TabsContent>
		</Tabs>
	);
}
