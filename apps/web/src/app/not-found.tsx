import { env } from "@linkden/env/web";
import type { Metadata } from "next";
import { BrandPage } from "@/components/brand-page";
import { buttonVariants } from "@/components/ui/button";

// The scene is for people; tabs, history and search results get the plain fact.
export const metadata: Metadata = { title: "Page not found" };

/** With the page on its own address, "/" here is the owner's sign-in, not the visitor's home page. */
const homeHref = process.env.LINKDEN_SERVING_MODE === "split" ? env.NEXT_PUBLIC_SITE_URL : "/";

// Public 404 page. Server component: no client state needed.
export default function NotFound() {
	return (
		<BrandPage
			scene="trail"
			label="Page not found (404)"
			title="The trail ends here"
			actions={
				// A full page load on purpose: the public page's inline script runs only then.
				homeHref ? (
					<a href={homeHref} data-home className={buttonVariants({ size: "lg" })}>
						Go to the home page
					</a>
				) : null
			}
		>
			<p>There's no page at this address. The link may be old, or the address may have a typo.</p>
		</BrandPage>
	);
}
