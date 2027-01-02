"use client";

import { BadgeCheck } from "lucide-react";
import { SectionCard } from "@/components/admin/section-header";
import { SwitchRow } from "@/components/admin/settings/switch-row";

export function VerifiedBadgeSection({
	verifiedBadge,
	onVerifiedBadgeChange,
}: {
	verifiedBadge: boolean;
	onVerifiedBadgeChange: (value: boolean) => void;
}) {
	return (
		<SectionCard icon={BadgeCheck} title="Check mark">
			<SwitchRow
				label="Show a check mark by your name"
				description="Decoration only. LinkDen doesn't check who you are."
				checked={verifiedBadge}
				onCheckedChange={onVerifiedBadgeChange}
			/>
		</SectionCard>
	);
}
