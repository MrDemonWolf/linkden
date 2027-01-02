import { env } from "@linkden/env/web";
import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
	// The separate public host publishes its own sitemap.
	if (process.env.LINKDEN_SERVING_MODE === "split") return [];
	// No lastModified: the real date is not known here, and crawlers stop trusting a made-up one.
	return [{ url: env.NEXT_PUBLIC_SITE_URL }];
}
