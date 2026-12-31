"use client";

import { ImageUploadField } from "@/components/admin/image-upload-field";
import { FieldGroup } from "@/components/admin/settings/field-group";
import { CROP_PRESETS } from "@/lib/image-crop-presets";

export type PassImage = "logoUrl" | "iconUrl" | "thumbnailUrl" | "stripUrl";

const SLOTS = {
	logoUrl: {
		label: "Logo",
		hint: "At the top of the pass, wide and low.",
		purpose: "wallet_logo",
		aspectRatio: "logo",
		previewFit: "contain",
	},
	iconUrl: {
		label: "Icon",
		hint: "Square, for the Lock Screen and notifications. It isn't in the preview. Without one, your logo is used.",
		purpose: "wallet_icon",
		aspectRatio: "square",
		previewFit: "contain",
	},
	thumbnailUrl: {
		label: "Thumbnail",
		hint: "Square, beside the main field. Your photo works well.",
		purpose: "wallet_thumbnail",
		aspectRatio: "square",
		previewFit: "cover",
	},
	stripUrl: {
		label: "Strip image",
		hint: "A wide picture behind the main field. Wallet may leave it out, so check a downloaded pass.",
		purpose: "wallet_strip",
		aspectRatio: "banner",
		previewFit: "cover",
	},
} as const;

export function PassImageSlots({
	slots,
	values,
	onChange,
}: {
	slots: readonly PassImage[];
	values: Record<PassImage, string>;
	onChange: (slot: PassImage, url: string) => void;
}) {
	return (
		<FieldGroup columns={slots.length > 1 ? 2 : 1}>
			{slots.map((slot) => (
				<ImageUploadField
					key={slot}
					id={`wallet-${slot}`}
					{...SLOTS[slot]}
					// The size stays on one line.
					hint={`${SLOTS[slot].hint} Saved at ${CROP_PRESETS[SLOTS[slot].purpose].dimensions.replaceAll(" ", "\u00a0")} pixels.`}
					value={values[slot]}
					onUploadComplete={(url) => onChange(slot, url)}
				/>
			))}
		</FieldGroup>
	);
}
