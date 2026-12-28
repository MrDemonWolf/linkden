import type { HomeLayoutProps } from "fumadocs-ui/layouts/home";
import type { DocsLayoutProps } from "fumadocs-ui/layouts/notebook";
import { DocsLinks, DocsPhoneTools, DocsSidebarTop } from "../components/docs-menu";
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
		githubUrl: "https://github.com/MrDemonWolf/linkden",
		links: [{ type: "custom", on: "nav", children: <DocsLinks /> }],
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

/** Header of the landing page and the 404 page. */
export function homeOptions(): HomeLayoutProps {
	return { nav: { component: <SiteHeader brand={brand} /> } };
}
