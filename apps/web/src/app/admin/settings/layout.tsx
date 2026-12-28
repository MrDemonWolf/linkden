import { destinationMetadata } from "@/components/admin/nav-list";
import { SettingsShell } from "./settings-shell";

export const metadata = destinationMetadata("/admin/settings");

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
	return <SettingsShell>{children}</SettingsShell>;
}
