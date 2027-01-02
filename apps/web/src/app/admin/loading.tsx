"use client";

import { usePathname } from "next/navigation";
import { DestinationHeader } from "@/components/admin/destination-header";
import { activeSection } from "@/components/admin/nav-list";
import { PageShell } from "@/components/admin/page-shell";
import { LoadingRegion, SettingsSkeleton } from "@/components/admin/skeleton-rows";
import { Skeleton } from "@/components/ui/skeleton";

/** Stands in for a page while its code loads. The address already gives the title and the tabs. */
export default function AdminLoading() {
	const hasTitle = !!activeSection(usePathname());
	return (
		<PageShell>
			<DestinationHeader />
			<LoadingRegion page label="Loading…">
				{!hasTitle && (
					<>
						<Skeleton className="mb-2 h-8 w-40 max-w-full" />
						<Skeleton className="mb-6 h-5 w-64 max-w-full" />
					</>
				)}
				<SettingsSkeleton />
			</LoadingRegion>
		</PageShell>
	);
}
