"use client";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { RootProvider } from "fumadocs-ui/provider/next";
import Link from "next/link";
import { type ComponentProps, lazy, type ReactNode, Suspense, useRef } from "react";
import { SearchBoundary, SearchLoading, type Typed } from "./search-unavailable";

const LazySearch = lazy(() => import("./search"));

function SearchDialog(props: SharedProps) {
	const typed = useRef<Typed>({ text: "", start: 0, end: 0 });
	return (
		<SearchBoundary {...props}>
			<Suspense fallback={<SearchLoading {...props} typed={typed} />}>
				<LazySearch {...props} typed={typed} />
			</Suspense>
		</SearchBoundary>
	);
}

/** Fumadocs marks the open page in the page list for the eye only. */
export function PageLink({
	href = "#",
	...props
}: ComponentProps<"a"> & { prefetch?: boolean; "data-active"?: boolean }) {
	return <Link href={href} aria-current={props["data-active"] ? "page" : undefined} {...props} />;
}

export function Provider({ children }: { children: ReactNode }) {
	return (
		<RootProvider
			components={{ Link: PageLink }}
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
