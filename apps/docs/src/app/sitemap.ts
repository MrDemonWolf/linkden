import type { MetadataRoute } from "next";
import { sitemapEntries } from "@/components/seo/metadata";
import { source } from "@/lib/source";

export const dynamic = "force-static";

/**
 * Exported to /linkden/sitemap.xml. There is no robots file beside it on purpose: crawlers read
 * robots.txt only from the root of the host (mrdemonwolf.github.io/robots.txt), which this repo
 * does not publish. Submit the sitemap address in the search engines' own tools instead.
 */
export default function sitemap(): MetadataRoute.Sitemap {
	return sitemapEntries(source.getPages());
}
