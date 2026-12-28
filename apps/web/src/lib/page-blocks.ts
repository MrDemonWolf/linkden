import { missingPart } from "@linkden/validators/block-readiness";
import type { PageData } from "@/components/public/page-data";
import { withResolvedIcons } from "./block-icons";

/**
 * Works out, before the page is drawn, what its components must not: each
 * block's icon drawing and what the block still needs. `missingPart` brings the
 * validation library, which would otherwise reach every visitor.
 * SERVER ONLY, like block-icons.ts.
 */
export async function preparePageBlocks(blocks: PageData["blocks"]): Promise<PageData["blocks"]> {
	return (await withResolvedIcons(blocks)).map((block) => ({
		...block,
		missing: missingPart(block),
	}));
}
