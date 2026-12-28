"use client";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { RootProvider } from "fumadocs-ui/provider/next";
import { lazy, type ReactNode, Suspense } from "react";
import { SearchBoundary, SearchLoading } from "./search-unavailable";

const LazySearch = lazy(() => import("./search"));

function SearchDialog(props: SharedProps) {
	return (
		<SearchBoundary {...props}>
			<Suspense fallback={<SearchLoading {...props} />}>
				<LazySearch {...props} />
			</Suspense>
		</SearchBoundary>
	);
}

export function Provider({ children }: { children: ReactNode }) {
	return (
		<RootProvider
			// With `preload` on, Fumadocs mounts the closed dialog on every page and downloads it.
			search={{ SearchDialog, preload: false }}
			i18n={{
				locale: "en",
				translations: {
					search: "Search the docs",
					nextPage: "Next page",
					previousPage: "Previous page",
				},
			}}
		>
			{children}
		</RootProvider>
	);
}
