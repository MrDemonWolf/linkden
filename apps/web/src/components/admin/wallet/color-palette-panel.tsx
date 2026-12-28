"use client";

import { WALLET_DEFAULTS } from "@linkden/validators/wallet";
import { ColorField } from "@/components/admin/color-field";
import { SectionLabel } from "@/components/admin/section-header";
import { FieldGroup } from "@/components/admin/settings/field-group";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { normalizeHex } from "@/lib/validate";

interface WalletPalette {
	name: string;
	bg: string;
	fg: string;
	label: string;
}

// One choice sets the background, text and label color together.
const WALLET_PALETTES: WalletPalette[] = [
	{ name: "Midnight", bg: "#0E1116", fg: "#FFFFFF", label: "#3AD2A6" },
	{ name: "Navy", bg: "#091533", fg: "#FFFFFF", label: "#0FACED" },
	{ name: "Indigo", bg: "#241A52", fg: "#FFFFFF", label: "#C7B6FF" },
	{ name: "Graphite", bg: "#17181A", fg: "#F5F5F5", label: "#C0C0C0" },
	{ name: "Forest", bg: "#10241C", fg: "#F2FBF6", label: "#6FE0B4" },
	{ name: "Ocean", bg: "#04283A", fg: "#EAF6FF", label: "#38C6E8" },
	{ name: "Wine", bg: "#2A0F1B", fg: "#FBE9F0", label: "#E6779F" },
	{ name: "Slate", bg: "#1C2530", fg: "#FFFFFF", label: "#7FB4E8" },
	{ name: "Sand", bg: "#F4EFE6", fg: "#241F1A", label: "#B56A2E" },
	{ name: "Coral", bg: "#FBF3EF", fg: "#3A1E14", label: "#D85A30" },
	{ name: "Paper", bg: "#FAFAF7", fg: "#1A1A1A", label: "#3B6D11" },
	{ name: "Blush", bg: "#FBEAF0", fg: "#3A1526", label: "#B23A5F" },
];

interface ColorPalettePanelProps {
	bg: string;
	fg: string;
	label: string;
	onPick: (palette: WalletPalette) => void;
	onFgChange: (value: string) => void;
	onLabelChange: (value: string) => void;
	errors?: Partial<Record<string, string>>;
	touch?: (name: string, label: string) => void;
}

/** Ready palettes, and the text and label color. The background color has its own tab. */
export function ColorPalettePanel({
	bg,
	fg,
	label,
	onPick,
	onFgChange,
	onLabelChange,
	errors = {},
	touch,
}: ColorPalettePanelProps) {
	const selected = WALLET_PALETTES.find(
		(palette) =>
			normalizeHex(bg) === palette.bg &&
			normalizeHex(fg) === palette.fg &&
			normalizeHex(label) === palette.label,
	);
	const contrastChecks = [
		{ hex: normalizeHex(bg) ?? WALLET_DEFAULTS.backgroundColor, label: "the pass background" },
	];
	return (
		<div className="space-y-6">
			<div className="space-y-4">
				<SectionLabel>Palettes</SectionLabel>
				<ChoiceGroup
					aria-label="Palettes"
					columns={4}
					className="@max-[15rem]/choices:grid-cols-1"
					value={selected?.name ?? null}
					onValueChange={(name) => {
						const palette = WALLET_PALETTES.find((candidate) => candidate.name === name);
						if (palette) onPick(palette);
					}}
				>
					{WALLET_PALETTES.map((palette) => (
						<ChoiceTile
							key={palette.name}
							value={palette.name}
							title={palette.name}
							media={
								<span className="flex h-10 overflow-hidden rounded-sm border border-border">
									{[palette.bg, palette.fg, palette.label].map((color) => (
										<span key={color} className="flex-1" style={{ backgroundColor: color }} />
									))}
								</span>
							}
						/>
					))}
				</ChoiceGroup>
			</div>

			<div className="space-y-4">
				<SectionLabel>Your own colors</SectionLabel>
				<FieldGroup columns={2}>
					<ColorField
						id="foregroundColor"
						label="Text color"
						value={fg}
						onChange={onFgChange}
						presetValue={WALLET_DEFAULTS.foregroundColor}
						presetName="pass default"
						contrastChecks={contrastChecks}
						error={errors.foregroundColor}
						onBlur={() => touch?.("foregroundColor", "Text color")}
					/>
					<ColorField
						id="labelColor"
						label="Label color"
						value={label}
						onChange={onLabelChange}
						presetValue={WALLET_DEFAULTS.labelColor}
						presetName="pass default"
						contrastChecks={contrastChecks}
						error={errors.labelColor}
						onBlur={() => touch?.("labelColor", "Label color")}
					/>
				</FieldGroup>
			</div>
		</div>
	);
}
