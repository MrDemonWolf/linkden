"use client";

import { LayoutTemplate } from "lucide-react";
import { SectionCard } from "@/components/admin/section-header";
import { ChoiceGroup, ChoiceTile } from "@/components/ui/choice-group";
import { cn } from "@/lib/utils";

const layouts = [
	{
		value: "split",
		label: "Side by side",
		description: "Your profile stays in place while your blocks scroll.",
	},
	{ value: "stacked", label: "Stacked", description: "Profile first, then your content." },
] as const;

export function PageLayoutSection({
	value,
	onChange,
}: {
	value: "split" | "stacked";
	onChange: (value: "split" | "stacked") => void;
}) {
	return (
		<SectionCard
			icon={LayoutTemplate}
			title="Page layout"
			description="For wide screens. Phones always use Stacked."
		>
			<ChoiceGroup id="page-layout" aria-label="Page layout" value={value} onValueChange={onChange}>
				{layouts.map((layout) => (
					<ChoiceTile
						key={layout.value}
						value={layout.value}
						title={layout.label}
						description={layout.description}
						media={
							<span
								className={cn(
									"flex h-27 justify-center gap-2 bg-surface-2 p-3 group-data-checked/tile:bg-card",
									layout.value === "stacked" && "flex-col items-center",
								)}
							>
								<span
									className={cn(
										"flex items-center justify-center rounded-sm border border-input-border bg-card",
										layout.value === "split" ? "w-1/3" : "h-7 w-2/3",
									)}
								>
									<span className="size-3 rounded-full bg-primary" />
								</span>
								<span
									className={cn(
										"flex flex-col gap-1.5",
										layout.value === "split" ? "w-1/2" : "w-2/3",
									)}
								>
									{[0, 1, 2].map((index) => (
										<span
											key={index}
											className="h-3 rounded-sm border border-input-border bg-card"
										/>
									))}
								</span>
							</span>
						}
					/>
				))}
			</ChoiceGroup>
		</SectionCard>
	);
}
