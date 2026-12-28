import { sectionMetadata } from "@/components/admin/nav-list";

export const metadata = sectionMetadata("/admin/settings/data");

export default function Layout({ children }: { children: React.ReactNode }) {
	return children;
}
