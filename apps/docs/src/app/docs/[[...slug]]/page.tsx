import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/notebook/page";
import { createRelativeLink } from "fumadocs-ui/mdx";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocsToc, DocsTocAside } from "@/components/docs-toc";
import { InlineLink } from "@/components/inline-link";
import { BreadcrumbJsonLd } from "@/components/seo/json-ld";
import { docsMetadata } from "@/components/seo/metadata";
import { source } from "@/lib/source";
import { getMDXComponents } from "@/mdx-components";

export default async function Page(props: PageProps<"/docs/[[...slug]]">) {
	const params = await props.params;
	const page = source.getPage(params.slug);
	if (!page) notFound();
	const MDX = page.data.body;
	// The docs index, then any parent folder that has its own page, then this page.
	const trail = Array.from({ length: page.slugs.length + 1 }, (_, depth) =>
		source.getPage(page.slugs.slice(0, depth)),
	).flatMap((entry) => (entry ? [{ slugs: entry.slugs, title: entry.data.title }] : []));
	return (
		<DocsPage
			toc={page.data.toc}
			full={page.data.full}
			breadcrumb={{ role: "navigation", "aria-label": "Breadcrumb" }}
			tableOfContent={{ component: <DocsTocAside /> }}
			tableOfContentPopover={{ component: <DocsToc /> }}
			footer={{ role: "navigation", "aria-label": "Previous and next page" }}
		>
			<BreadcrumbJsonLd trail={trail} />
			<main id="main-content" tabIndex={-1} className="flex min-w-0 flex-col gap-4">
				<DocsTitle>{page.data.title}</DocsTitle>
				<DocsDescription>{page.data.description}</DocsDescription>
				<DocsBody data-page={page.slugs.join("/")}>
					<MDX components={getMDXComponents({ a: createRelativeLink(source, page, InlineLink) })} />
				</DocsBody>
			</main>
		</DocsPage>
	);
}

export async function generateStaticParams() {
	return source.generateParams();
}

export async function generateMetadata(props: PageProps<"/docs/[[...slug]]">): Promise<Metadata> {
	const params = await props.params;
	const page = source.getPage(params.slug);
	if (!page) notFound();
	return docsMetadata({
		slugs: page.slugs,
		title: page.data.title,
		description: page.data.description,
	});
}
