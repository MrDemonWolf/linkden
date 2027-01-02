import { DestinationHeader } from "@/components/admin/destination-header";
import { destinationMetadata } from "@/components/admin/nav-list";
import { PageShell } from "@/components/admin/page-shell";

export const metadata = destinationMetadata("/admin/links");

export default function LinksLayout({ children }: { children: React.ReactNode }) {
	return (
		<PageShell>
			<DestinationHeader />
			{children}
		</PageShell>
	);
}
