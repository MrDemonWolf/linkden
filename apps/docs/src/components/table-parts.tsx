// biome-ignore-all lint/a11y/noRedundantRoles: global.css changes the display of these tags, which can drop the role they have by themselves.
// biome-ignore-all lint/a11y/useSemanticElements: these are the semantic elements.
import type { ComponentProps } from "react";

/**
 * The roles are written out: a table whose rows are stacked on phones can lose its own.
 * Not in table-box.tsx: a server page can't spread an object from a "use client" file.
 */
export const tableParts = {
	thead: (props: ComponentProps<"thead">) => <thead {...props} role="rowgroup" />,
	tbody: (props: ComponentProps<"tbody">) => <tbody {...props} role="rowgroup" />,
	tr: (props: ComponentProps<"tr">) => <tr {...props} role="row" />,
	th: (props: ComponentProps<"th">) => <th {...props} role="columnheader" />,
	td: (props: ComponentProps<"td">) => <td {...props} role="cell" />,
};
