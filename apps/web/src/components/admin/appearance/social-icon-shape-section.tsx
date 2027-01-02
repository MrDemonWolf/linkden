"use client";

import { Shapes } from "lucide-react";
import { SectionCard } from "@/components/admin/section-header";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { cn } from "@/lib/utils";

export type SocialIconShape = "circle" | "rounded-square";

const OPTIONS: Array<{ value: SocialIconShape; label: string; radius: string }> = [
	{ value: "circle", label: "Circle", radius: "rounded-full" },
	{ value: "rounded-square", label: "Rounded square", radius: "rounded-md" },
];

export function SocialIconShapeSection({
	shape,
	onShapeChange,
}: {
	shape: SocialIconShape;
	onShapeChange: (value: SocialIconShape) => void;
}) {
	return (
		<SectionCard
			icon={Shapes}
			title="Social icon shape"
			description="The shape around the icons under your bio."
		>
			<ChoiceGroup
				id="social-icon-shape"
				aria-label="Social icon shape"
				value={shape}
				onValueChange={onShapeChange}
			>
				{OPTIONS.map(({ value, label, radius }) => (
					<ChoiceTile
						key={value}
						value={value}
						title={label}
						media={
							<span className="flex h-16 items-center justify-center gap-2 bg-surface-2 group-data-checked/tile:bg-card">
								{[0, 1, 2].map((index) => (
									<span
										key={index}
										className={cn("size-7 border border-input-border bg-card", radius)}
									/>
								))}
							</span>
						}
					/>
				))}
			</ChoiceGroup>
		</SectionCard>
	);
}
