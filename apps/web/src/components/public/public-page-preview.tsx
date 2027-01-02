import { missingPart } from "@linkden/validators/block-readiness";
import { useMemo } from "react";
import type { ColorMode } from "./color-mode-script";
import { EditorBlockIcon } from "./editor-block-icon";
import type { PageData, RenderIcon } from "./page-data";
import { PublicPage } from "./public-page";

const renderIcon: RenderIcon = (icon) => <EditorBlockIcon icon={icon} />;

/** Origins the preview's custom CSS may load assets from (this app + the API). */
function previewAssetOrigins(): Set<string> {
	const origins = new Set<string>();
	if (typeof window !== "undefined") origins.add(window.location.origin);
	try {
		if (process.env.NEXT_PUBLIC_SERVER_URL)
			origins.add(new URL(process.env.NEXT_PUBLIC_SERVER_URL).origin);
	} catch {
		// Malformed env — same-origin only.
	}
	return origins;
}

/**
 * The public page inside the editor: the same PublicPage, which opens, sends
 * and starts nothing here. Import it from client files only.
 */
export function PublicPagePreview({ data, mode }: { data: PageData; mode: ColorMode }) {
	const drawn = useMemo(
		() => ({
			...data,
			blocks: data.blocks.map((block) => ({ ...block, missing: missingPart(block) })),
		}),
		[data],
	);
	return (
		<div
			className="contents"
			onClickCapture={(e) => {
				if ((e.target as Element).closest("a")) e.preventDefault();
			}}
			// What the page's inline script does for visitors.
			onErrorCapture={(e) => {
				const picture = e.target as Element;
				if (picture.matches("img[data-ld-img]")) picture.setAttribute("data-ld-failed", "");
			}}
		>
			<PublicPage
				data={drawn}
				previewMode={mode}
				renderIcon={renderIcon}
				assetOrigins={previewAssetOrigins()}
			/>
		</div>
	);
}
