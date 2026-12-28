import { destinationMetadata } from "@/components/admin/nav-list";

export const metadata = destinationMetadata("/admin/inbox");

export default function Layout({ children }: { children: React.ReactNode }) {
	return children;
}
