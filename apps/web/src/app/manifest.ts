import type { MetadataRoute } from "next";
import { publicManifest } from "@/lib/public-manifest";
import { getPublicPage } from "@/lib/public-page";

/**
 * Public-page web app manifest (served at /manifest.webmanifest; Next links
 * it from the root layout automatically). Name, colours and icon follow the site's
 * branding settings so "Add to Home Screen" installs *this* page, not LinkDen.
 * The admin panel has its own manifest at /admin/manifest.webmanifest.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
	return publicManifest(await getPublicPage());
}
