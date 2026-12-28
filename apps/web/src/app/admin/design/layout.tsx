import { DestinationHeader } from "@/components/admin/destination-header";
import { destinationMetadata } from "@/components/admin/nav-list";
import { PageShell } from "@/components/admin/page-shell";

export const metadata = destinationMetadata("/admin/design");

export default function DesignLayout({ children }: { children: React.ReactNode }) {
	return (
		<PageShell>
			<DestinationHeader />
			{children}
		</PageShell>
	);
}
