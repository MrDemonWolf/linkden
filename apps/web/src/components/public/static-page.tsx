import type { PageData } from "./page-data";
import type { PageRuntime } from "./page-runtime";
import { PublicPage } from "./public-page";

export interface StaticPagePayload {
	data: PageData;
	initialColorMode: "light" | "dark";
	contactEndpoint: string | null;
	globalVcardHref: string | null;
	blockVcardHrefs: Record<string, string>;
}

/** The same profile and interactions, supplied only with public snapshot data. */
export function StaticPage({ payload }: { payload: StaticPagePayload }) {
	const { contactEndpoint, globalVcardHref, blockVcardHrefs } = payload;
	const runtime: PageRuntime = {
		contact: contactEndpoint ? { kind: "action", url: contactEndpoint } : null,
		vcardHref: (blockId) =>
			blockId === undefined ? (globalVcardHref ?? undefined) : blockVcardHrefs[blockId],
	};
	return (
		<PublicPage data={payload.data} initialColorMode={payload.initialColorMode} runtime={runtime} />
	);
}
