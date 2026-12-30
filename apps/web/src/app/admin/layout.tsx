import type { Metadata, Viewport } from "next";
import { Montserrat, Roboto } from "next/font/google";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminThemeColor } from "@/components/admin/admin-theme-color";
import Providers from "@/components/providers";

const heading = Montserrat({
	subsets: ["latin"],
	variable: "--font-admin-display",
	display: "swap",
});
const body = Roboto({ subsets: ["latin"], variable: "--font-admin-sans", display: "swap" });

// The admin console installs as its own PWA (scope /admin);
// the public page's manifest lives at app/manifest.ts.
export const metadata: Metadata = {
	// Every admin route gets its own title (destination layouts below set the
	// segment name): WCAG 2.4.2, and Next's route announcer only speaks a client
	// navigation when document.title changes.
	title: { template: "%s · LinkDen", default: "LinkDen" },
	manifest: "/admin/manifest.webmanifest",
	// The system keeps its own bar: nothing here makes room for the clock.
	appleWebApp: { capable: true, title: "LinkDen", statusBarStyle: "default" },
};

// Clears the root layout's public brand color: `AdminThemeColor` renders the
// admin's own tag, which follows the console's theme toggle. With the on-screen
// keyboard open, Android shrinks the page instead of covering it.
export const viewport: Viewport = { themeColor: null, interactiveWidget: "resizes-content" };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
	const fonts = `${heading.variable} ${body.variable}`;
	return (
		<Providers>
			<AdminThemeColor />
			<noscript>
				{/* biome-ignore lint/a11y/useSemanticElements: the hidden editor below holds the page's one main element */}
				<div
					role="main"
					className={`admin-scope ${fonts} flex min-h-dvh flex-col items-center justify-center gap-2 bg-background px-6 text-center text-foreground`}
				>
					<h1 className="font-display text-title font-bold text-balance">
						The editor needs JavaScript
					</h1>
					<p className="text-ui text-muted-foreground">
						Turn it on in your browser, then load this page again.
					</p>
				</div>
			</noscript>
			{/* Hidden without JavaScript by NoScriptStyle in the root layout. */}
			<div data-ld-needs-js="" className="contents">
				<AdminShell fontClassName={fonts}>{children}</AdminShell>
			</div>
		</Providers>
	);
}
