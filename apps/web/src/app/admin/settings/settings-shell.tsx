import { DestinationHeader } from "@/components/admin/destination-header";
import { PageShell } from "@/components/admin/page-shell";

/** Title and section tabs, then the page. Each page owns its form and save bar. */
export function SettingsShell({ children }: { children: React.ReactNode }) {
	return (
		<PageShell>
			<DestinationHeader />
			{children}
		</PageShell>
	);
}
