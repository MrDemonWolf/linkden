"use client";

import { getContrastRatio } from "@linkden/ui/color-contrast";
import { WALLET_DEFAULTS } from "@linkden/validators/wallet";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { Fragment } from "react";
import { Button } from "@/components/ui/button";
import { normalizeHex } from "@/lib/validate";

const AA = 4.5;
/** Rounded down, so a color that just misses never reads as "4.5:1, needs 4.5:1". */
const ratioText = (ratio: number) => (Math.floor(ratio * 10) / 10).toFixed(1);

/**
 * How the text and label colors read on the background. They are chosen under
 * Colors, so without this a new background could make the pass unreadable with
 * nothing said on its own tab.
 */
export function BackgroundContrast({
	bg,
	fg,
	label,
	onOpen,
}: {
	bg: string;
	fg: string;
	label: string;
	/** Goes to the field of a color that is hard to read. */
	onOpen: (field: "foregroundColor" | "labelColor") => void;
}) {
	const background = normalizeHex(bg) ?? WALLET_DEFAULTS.backgroundColor;
	const checks = [
		{
			field: "foregroundColor",
			what: "Text is",
			color: "Text color",
			hex: normalizeHex(fg) ?? WALLET_DEFAULTS.foregroundColor,
		},
		{
			field: "labelColor",
			what: "Labels are",
			color: "Label color",
			hex: normalizeHex(label) ?? WALLET_DEFAULTS.labelColor,
		},
	] as const;

	return checks.map(({ field, what, color, hex }) => {
		const ratio = getContrastRatio(hex, background);
		const passes = ratio >= AA;
		const Icon = passes ? CircleCheck : TriangleAlert;
		return (
			<Fragment key={field}>
				<p className="flex gap-1.5 text-helper text-muted-foreground">
					<Icon
						className={
							passes
								? "mt-0.5 size-3.5 shrink-0 text-success"
								: "mt-0.5 size-3.5 shrink-0 text-warning"
						}
						aria-hidden="true"
					/>
					<span className="min-w-0">
						{passes
							? `${what} easy to read on this background.`
							: `${what} hard to read on this background (${ratioText(ratio)}:1, needs 4.5:1). Choose another background, or change ${color} under Colors.`}
					</span>
				</p>
				{!passes && (
					<Button variant="outline" size="sm" onClick={() => onOpen(field)}>
						Go to {color}
					</Button>
				)}
			</Fragment>
		);
	});
}
