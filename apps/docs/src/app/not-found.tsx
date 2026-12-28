import { DenScene } from "@linkden/ui/den-scene";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import type { Metadata } from "next";
import Link from "next/link";
import { SearchButton } from "../components/search-button";
import { homeOptions } from "../lib/layout.shared";
import "@linkden/ui/den-scene.css";

export const metadata: Metadata = {
	title: "Page not found",
	description: "This address does not match a page on the LinkDen site.",
};

/** Exported as 404.html, which GitHub Pages serves for every missing address. */
export default function NotFound() {
	return (
		<HomeLayout {...homeOptions()}>
			<div id="main-content" tabIndex={-1} className="ld-404">
				<DenScene scene="signpost" />
				<div>
					<h1>
						<span>Page not found (404)</span> <span>No page down this path</span>
					</h1>
					<p>It may have moved, or the address may have a typo. Try searching the docs.</p>
					<div className="ld-actions">
						<SearchButton look="action" />
						<Link href="/docs" className="ld-action" data-home>
							Go to the docs home
						</Link>
					</div>
				</div>
			</div>
		</HomeLayout>
	);
}
