import defaultMdxComponents from "fumadocs-ui/mdx";
import type { ComponentProps } from "react";

const Link = defaultMdxComponents.a;

/** A link in an article. One of a few letters, such as D1, gets room at its sides: `data-short` in global.css. */
export function InlineLink(props: ComponentProps<"a">) {
	const short = typeof props.children === "string" && props.children.length <= 5;
	return <Link {...props} data-short={short ? "" : undefined} />;
}
