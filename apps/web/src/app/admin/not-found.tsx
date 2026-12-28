import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { buttonVariants } from "@/components/ui/button";

/** An editor address that doesn't exist. The frame around it stays. */
export default function AdminNotFound() {
	return (
		<div className="flex flex-col items-start gap-4">
			<PageHeader title="Page not found">
				<p>This editor page doesn't exist. Go to your blocks, or open Design, Inbox or Settings.</p>
			</PageHeader>
			<Link href="/admin/links" className={buttonVariants()}>
				Go to your blocks
			</Link>
		</div>
	);
}
