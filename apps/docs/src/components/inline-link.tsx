import defaultMdxComponents from "fumadocs-ui/mdx";
import type { ComponentProps } from "react";

const Link = defaultMdxComponents.a;

/**
 * A link in an article. One of a few letters, such as D1, gets room at its sides: `data-short` in
 * global.css. Fumadocs opens a full address in a new tab, and the hidden words say so.
 */
export function InlineLink({ children, ...props }: ComponentProps<"a">) {
	const short = typeof children === "string" && children.length <= 5;
	const newTab = /^(\w+:|\/\/)/.test(props.href ?? "");
	return (
		<Link {...props} data-short={short ? "" : undefined}>
			{children}
			{newTab ? <span className="sr-only"> (opens in new tab)</span> : null}
		</Link>
	);
}
