import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Montserrat, Roboto } from "next/font/google";
import { Footer } from "@/components/footer";
import { Provider } from "@/components/provider";
import { ThemeColor } from "@/components/theme-color";
import { basePath, shareImage, siteDescription, siteTitle, siteUrl } from "@/lib/site";
import "./global.css";

const montserrat = Montserrat({
	subsets: ["latin"],
	variable: "--font-montserrat",
	display: "swap",
});
const roboto = Roboto({ subsets: ["latin"], variable: "--font-roboto", display: "swap" });
// The variable keeps its old name; global.css maps it to --font-mono.
// Not preloaded: the landing page uses it for one small line.
const mono = JetBrains_Mono({
	subsets: ["latin"],
	variable: "--font-geist-mono",
	display: "swap",
	preload: false,
	// Its stand-in is drawn from Arial, so code in a sentence changed width when the font came.
	// Without it the next font in `--font-mono` shows first: Menlo, nearly as wide.
	adjustFontFallback: false,
});

export const metadata: Metadata = {
	title: {
		default: siteTitle,
		template: "%s | LinkDen",
	},
	description: siteDescription,
	keywords: [
		"link in bio",
		"self-hosted link in bio",
		"open source link in bio",
		"link in bio page builder",
		"profile page builder",
		"personal landing page",
		"digital business card",
		"vCard",
		"Apple Wallet pass",
		"Cloudflare Workers",
		"self-hosted",
		"LinkDen",
	],
	authors: [{ name: "MrDemonWolf, Inc." }],
	creator: "MrDemonWolf, Inc.",
	openGraph: {
		type: "website",
		locale: "en_US",
		siteName: "LinkDen",
		title: siteTitle,
		description: siteDescription,
		images: [shareImage],
	},
	twitter: {
		card: "summary_large_image",
		title: siteTitle,
		description: siteDescription,
		images: [shareImage],
	},
	metadataBase: new URL(siteUrl),
	icons: {
		icon: [
			{ url: `${basePath}/favicon.ico`, sizes: "48x48" },
			{ url: `${basePath}/favicon.svg`, type: "image/svg+xml" },
		],
		apple: `${basePath}/apple-touch-icon.png`,
	},
};

/** The light and dark grounds, by the device setting. Once the page runs, `ThemeColor` sends the one of the site's theme. */
export const viewport: Viewport = {
	themeColor: [
		{ media: "(prefers-color-scheme: light)", color: "#EFF7FF" },
		{ media: "(prefers-color-scheme: dark)", color: "#0D1017" },
	],
};

export default function Layout({ children }: LayoutProps<"/">) {
	return (
		<html
			lang="en"
			className={`${montserrat.variable} ${roboto.variable} ${mono.variable}`}
			suppressHydrationWarning
		>
			<head>
				<noscript>
					{/* The "On this page" bar, and the page list with folders that can't open: a plain list
					    of every page stands in its place (DocsSidebarTop). */}
					<style>
						{
							"[data-ld-needs-js],[data-toc-popover],#nd-sidebar>:not(noscript){display:none!important}"
						}
					</style>
				</noscript>
			</head>
			<body className="flex flex-col min-h-screen">
				{/* Each page puts id="main-content" and tabIndex={-1} on its content. */}
				<a href="#main-content" className="ld-skip">
					Skip to main content
				</a>
				<Provider>{children}</Provider>
				<ThemeColor />
				<Footer />
			</body>
		</html>
	);
}
