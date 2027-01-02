import { HomeFrame } from "@/lib/layout.shared";

export default function Layout({ children }: LayoutProps<"/">) {
	return <HomeFrame>{children}</HomeFrame>;
}
