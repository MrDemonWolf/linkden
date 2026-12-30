import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import { NamedCodeBlock } from "@/components/code-block";
import {
	ControlScale,
	PresetPalette,
	PresetVars,
	RadiusScale,
	SharedDarkSurfaces,
	TokenTable,
	TypeScale,
} from "@/components/design-tokens";
import { EmailPreview } from "@/components/email-preview";
import { InlineCode } from "@/components/inline-code";
import { Screenshot, ScreenshotGrid } from "@/components/screenshot";
import { TableBox } from "@/components/table-box";
import { tableParts } from "@/components/table-parts";

export function getMDXComponents(components?: MDXComponents): MDXComponents {
	return {
		...defaultMdxComponents,
		pre: NamedCodeBlock,
		table: TableBox,
		...tableParts,
		code: InlineCode,
		EmailPreview,
		Screenshot,
		ScreenshotGrid,
		// Build-time token tables read from apps/web/src/index.css and packages/ui/src/themes.ts.
		TokenTable,
		RadiusScale,
		TypeScale,
		ControlScale,
		PresetPalette,
		PresetVars,
		SharedDarkSurfaces,
		...components,
	};
}
