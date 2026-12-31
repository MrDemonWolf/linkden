"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { activeNavItem, activeSection, type NavSection } from "@/components/admin/nav-list";
import { PageHeader } from "@/components/admin/page-header";
import { SubTabs } from "@/components/admin/sub-tabs";
import { useSaveEffect } from "@/hooks/use-save-effect";
import { cn } from "@/lib/utils";

const DIRECT = {
	blocks:
		"Your page updates as soon as you save, move, hide or delete a block. Drafts stay off your page until you add them.",
	form: "Your page updates as soon as you save.",
} as const;
const CAN_PUBLISH =
	"Saving doesn't change your page yet. Open the publishing status above, then choose Publish.";
const CANNOT_PUBLISH = "Publishing isn't ready. Open the publishing status above to see why.";

/** When visitors see a change made here. Invisible until that is known. */
function SaveLine({
	saves,
	className,
}: {
	saves: NonNullable<NavSection["saves"]>;
	className?: string;
}) {
	const { mode, canPublish } = useSaveEffect();
	let text = "";
	if (mode === "direct") text = DIRECT[saves];
	else if (mode === "static") text = canPublish ? CAN_PUBLISH : CANNOT_PUBLISH;
	return (
		<p
			data-slot="save-line"
			// Until the answer, the usual sentence holds the place at its real height.
			aria-hidden={text ? undefined : true}
			className={cn("text-helper", className, !text && "invisible")}
		>
			{text || DIRECT[saves]}
		</p>
	);
}

/**
 * The title, description and section tabs of one destination, all from
 * `NAV_ITEMS`. The section is the page's h1. `actions` sit right of the title, or
 * under the description on a phone.
 */
export function DestinationHeader({ actions }: { actions?: ReactNode }) {
	const pathname = usePathname();
	const item = activeNavItem(pathname);
	const section = activeSection(pathname);
	if (!item || !section) return null;
	// Where only some sections have the line, it stands under the tabs, so they keep their place.
	const isAboveTabs = item.sections.every((other) => other.saves);
	return (
		<>
			<PageHeader title={section.label} actions={actions}>
				<p>{section.description}</p>
				{section.saves && isAboveTabs && <SaveLine saves={section.saves} className="mt-1" />}
			</PageHeader>
			{item.sections.length > 1 && (
				<SubTabs items={item.sections} ariaLabel={`${item.label} sections`} />
			)}
			{section.saves && !isAboveTabs && (
				<SaveLine
					saves={section.saves}
					className="max-w-[60ch] text-pretty text-muted-foreground"
				/>
			)}
		</>
	);
}
