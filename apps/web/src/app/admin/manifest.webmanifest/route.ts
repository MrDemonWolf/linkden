/**
 * The editor's web app manifest. It lives beside the public one (app/manifest.ts)
 * because a manifest's `scope` must contain its `start_url`: installing from
 * /admin gives the editor, not the visitors' page.
 */
export function GET() {
	return Response.json(
		{
			id: "/admin",
			name: "LinkDen",
			short_name: "LinkDen",
			description: "Edit your LinkDen page and read your messages.",
			start_url: "/admin",
			scope: "/admin",
			display: "standalone",
			background_color: "#0A1633",
			theme_color: "#0A1633",
			icons: [
				{ src: "/favicon/web-app-manifest-192x192.png", sizes: "192x192", type: "image/png" },
				{ src: "/favicon/web-app-manifest-512x512.png", sizes: "512x512", type: "image/png" },
				{
					src: "/favicon/web-app-manifest-maskable-512x512.png",
					sizes: "512x512",
					type: "image/png",
					purpose: "maskable",
				},
				{
					src: "/favicon/web-app-manifest-monochrome-512x512.png",
					sizes: "512x512",
					type: "image/png",
					purpose: "monochrome",
				},
			],
		},
		{
			headers: {
				"Content-Type": "application/manifest+json",
				"Cache-Control": "public, max-age=3600",
			},
		},
	);
}
