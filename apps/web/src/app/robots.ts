import { env } from "@linkden/env/web";
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
	// The editor stays crawlable on purpose: a crawler that may not fetch a page never
	// reads its noindex header (next.config.ts) and can still list the address.
	if (process.env.LINKDEN_SERVING_MODE === "split")
		return { rules: [{ userAgent: "*", allow: "/" }] };
	return {
		rules: [
			{
				userAgent: "*",
				// The longest match wins, so uploaded share images stay reachable. The contact card
				// stays blocked until the API answers it with a noindex header of its own.
				allow: ["/", "/api/images/"],
				disallow: ["/api/", "/trpc/"],
			},
		],
		sitemap: new URL("/sitemap.xml", env.NEXT_PUBLIC_SITE_URL).toString(),
	};
}
