import { env } from "@linkden/env/web";
import { resolvePageMetadata } from "@linkden/validators/public-settings";
import type { Metadata, Viewport } from "next";
import { JetBrains_Mono } from "next/font/google";
import "../index.css";
import { PublicRouteModeScript } from "@/components/public/color-mode-script";
import { NoScriptStyle } from "@/components/public/page-head";
import { SwRegister } from "@/components/sw-register";

// Static on purpose: the profile-driven title, SEO, OG card, favicon and theme
// colour are app/page.tsx's (only "/" needs them). Fetching the public page here
// made every admin render, 404 and /offline wait on — and pay for — that API
// call, and forced all of them dynamic.
export const viewport: Viewport = {
	width: "device-width",
	initialScale: 1,
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#EFF7FF" },
		{ media: "(prefers-color-scheme: dark)", color: "#0D1017" },
	],
};

const jetBrainsMono = JetBrains_Mono({
	subsets: ["latin"],
	variable: "--font-mono",
	weight: ["400", "500"],
	display: "swap",
	preload: false,
});

export const metadata: Metadata = {
	// Makes relative icon/OG URLs absolute — crawlers need absolute OG images.
	metadataBase: new URL(env.NEXT_PUBLIC_SITE_URL),
	...resolvePageMetadata(null, null),
	icons: {
		icon: [
			// Named here, not kept in app/: Next would put that file before the owner's icon too.
			{ url: "/favicon.ico", sizes: "48x48" },
			{ url: "/logo.svg", type: "image/svg+xml" },
			{ url: "/favicon/favicon-96x96.png", sizes: "96x96", type: "image/png" },
		],
		apple: "/favicon/apple-touch-icon.png",
	},
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<NoScriptStyle />
			</head>
			<body className={`${jetBrainsMono.variable} antialiased`}>
				{/* No providers here: visitors would download the editor's libraries.
				    They are in admin/layout.tsx. */}
				<PublicRouteModeScript />
				{children}
				<SwRegister />
			</body>
		</html>
	);
}
