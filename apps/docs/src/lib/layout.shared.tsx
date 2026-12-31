import type { DocsLayoutProps } from "fumadocs-ui/layouts/notebook";
import type { ReactNode } from "react";
import { DocsLinks, DocsPhoneTools, DocsSidebarTop } from "../components/docs-menu";
import { gitHubMark, repository } from "../components/github-link";
import { SiteHeader } from "../components/home/site-header";
import { SearchButton } from "../components/search-button";
import { ThemeSwitch } from "../components/theme-switch";
import { basePath } from "./site";

const brand = (
	<>
		<img src={`${basePath}/favicon.svg`} alt="" width={28} height={28} />
		<span>LinkDen</span>
	</>
);

/** Header of the docs pages, and the menu that replaces the page list on phones. */
export function docsOptions(): Omit<DocsLayoutProps, "tree" | "children"> {
	return {
		nav: {
			title: <span className="ld-brand">{brand}</span>,
			url: "/",
			mode: "top",
			transparentMode: "none",
		},
		links: [
			{ type: "custom", on: "nav", children: <DocsLinks /> },
			// Not `githubUrl`: its name does not say that it opens a new tab.
			{
				type: "icon",
				url: repository,
				text: "GitHub",
				label: "GitHub (opens in new tab)",
				icon: gitHubMark,
				external: true,
			},
		],
		themeSwitch: { component: <ThemeSwitch /> },
		searchToggle: {
			components: { lg: <SearchButton look="field" />, sm: <DocsPhoneTools /> },
		},
		sidebar: {
			collapsible: false,
			tabs: false,
			banner: DocsSidebarTop,
			"aria-label": "Docs pages",
		},
		containerProps: { className: "ld-docs" },
	};
}

/** Frame of the landing page and the 404 page. The header stands beside main, so a jump to main skips it. */
export function HomeFrame({ children }: { children: ReactNode }) {
	return (
		<div className="flex flex-1 flex-col">
			<SiteHeader brand={brand} />
			<main className="flex flex-1 flex-col">{children}</main>
		</div>
	);
}
